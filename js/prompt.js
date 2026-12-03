// SPDX-License-Identifier: GPL-3.0-or-later
// Connexion au serveur et préparation du prompt : onglets, template (manuel et automatique),
// chat_template_kwargs, comptage des tokens.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const S = Soup.state;
  const RAW_COUNT_DELAY_MS = 400;     // anti-rebond du comptage pendant la frappe
  const AUTO_RENDER_DELAY_MS = 500;   // anti-rebond du re-rendu automatique du template
  const KWARGS_PRESETS = {
    olala: '{"reasoning_effort":"disabled"}',
    qwen: '{"enable_thinking":false}',
  };
  const I = Soup.i18n;

  async function connect() {
    $("dot").className = "dot";
    I.set("model", "model.connecting");
    try {
      const info = await Soup.api.props();
      const path = info.model_path || info.model_alias || "";
      const name = path.split("/").pop() || { $t: "model.unknown" };
      const nctx = info.default_generation_settings?.n_ctx ?? info.n_ctx ?? "?";
      I.set("model", "model.ok", { name, nctx });
      $("dot").className = "dot ok";
      Soup.msgtokens.refresh();   // le découpage dépend du modèle
    } catch (e) {
      $("dot").className = "dot err";
      I.set("model", "model.fail", { msg: e.message });
    }
  }

  function setMode(m) {
    S.mode = m;
    $("tab-chat").classList.toggle("active", m === "chat");
    $("tab-raw").classList.toggle("active", m === "raw");
    $("chat-zone").style.display = m === "chat" ? "" : "none";
    if (m !== "chat") showRawWarning(false);
  }

  /* ---------- chat_template_kwargs ---------- */
  // null = rien à envoyer ; lève une erreur lisible si ce n'est pas un objet JSON
  function parseKwargs() {
    const txt = $("kwargs").value.trim();
    if (!txt) return null;
    let v;
    try { v = JSON.parse(txt); } catch (e) { throw I.error("err.kwargsJson", { msg: e.message }); }
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw I.error("err.kwargsObject");
    return v;
  }
  // Valide le champ et affiche l'erreur dessous ; renvoie l'objet, null (vide) ou undefined (invalide)
  function readKwargs() {
    try { const v = parseKwargs(); I.set("kwargs-err", null); return v; }
    catch (e) { I.set("kwargs-err", "err.kwargs", { msg: I.errVar(e) }); return undefined; }
  }
  // Valeur à enregistrer dans un run : l'objet, ou null si le champ est vide ou invalide
  function currentKwargs() { try { return parseKwargs(); } catch { return null; } }
  // Mémorise la valeur si elle est valide (écriture ignorée sans consentement)
  function saveKwargs() {
    if (readKwargs() !== undefined) Soup.storage.write(Soup.storage.KEYS.kwargs, $("kwargs").value.trim());
  }
  function onKwargsInput() {
    if (readKwargs() === undefined) return;
    saveKwargs();
    scheduleAutoRender();
  }
  function fillKwargs(key) {
    $("kwargs").value = KWARGS_PRESETS[key];
    saveKwargs();
    scheduleAutoRender();
  }
  // Remet les kwargs d'un run (rejouer, historique) ; pas de re-rendu : le prompt brut vient du run
  function setKwargs(obj) {
    $("kwargs").value = obj ? JSON.stringify(obj) : "";
    saveKwargs();
  }
  // Au démarrage, seulement si la mémorisation est consentie
  function loadKwargs() {
    if (!Soup.storage.enabled()) return;
    const v = Soup.storage.get(Soup.storage.KEYS.kwargs);
    if (v != null) { $("kwargs").value = v; readKwargs(); }
  }

  /* ---------- Template ---------- */
  // Prompt brut produit par le dernier rendu : s'il diffère du champ, l'utilisateur l'a retouché
  // (à la main, par « Sans template », ou en rechargeant un run) et le rendu auto ne l'écrase pas.
  let lastRendered = "";
  let autoTimer = null;
  const rawEdited = () => $("raw").value !== lastRendered;
  const showRawWarning = (on) => I.set("raw-warn", on ? "raw.edited" : null);

  // auto = déclenché par la frappe : n'écrase jamais un prompt brut retouché
  async function renderTemplate(auto = false) {
    clearTimeout(autoTimer);
    if (auto && rawEdited()) { showRawWarning(true); return; }
    if (!auto) I.set("gen-err", null);
    const kwargs = readKwargs();
    if (kwargs === undefined) {
      if (!auto) I.restore($("gen-err"), I.get("kwargs-err"));
      return;
    }
    const body = templateBody(Soup.msgtokens.message(), kwargs);
    const before = $("raw").value;
    try {
      const j = await Soup.api.applyTemplate(body);
      // Retouché pendant la requête : même règle qu'avant l'envoi
      if (auto && $("raw").value !== before) { showRawWarning(true); return; }
      $("raw").value = lastRendered = j.prompt ?? "";
      showRawWarning(false);
      updateRawInfo();
    } catch (e) { I.set("gen-err", "err.applyTemplate", { msg: e.message }); }
  }

  // Corps de /apply-template pour un message utilisateur donné (l'ablation en construit un par variante).
  // Sans `kwargs`, lit le champ et lève une erreur s'il est invalide ; sans `system`, lit le champ Système.
  function templateBody(userText, kwargs = parseKwargs(), system = $("sys").value) {
    const messages = [];
    if (system.trim()) messages.push({ role: "system", content: system });
    messages.push({ role: "user", content: userText });
    const body = { messages };
    if (kwargs) body.chat_template_kwargs = kwargs;
    return body;
  }

  function scheduleAutoRender() {
    if (S.mode !== "chat") return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => { if (S.mode === "chat") renderTemplate(true); }, AUTO_RENDER_DELAY_MS);
  }

  // Le serveur reçoit le texte tel quel : on compte avec parse_special pour voir les tokens du template
  let rawTimer = null;
  function updateRawInfo() {
    clearTimeout(rawTimer);
    rawTimer = setTimeout(async () => {
      const txt = $("raw").value;
      if (!txt) { I.set("raw-info", null); return; }
      try {
        const j = await Soup.api.tokenize({ content: txt, add_special: false, parse_special: true });
        I.set("raw-info", "raw.count", { n: j.tokens.length });
      } catch { I.set("raw-info", null); }
    }, RAW_COUNT_DELAY_MS);
  }

  // Frappe dans le prompt brut : l'avertissement disparaît si on revient au texte rendu
  function onRawInput() {
    updateRawInfo();
    if (!rawEdited()) showRawWarning(false);
  }

  // « Sans template » : le message utilisateur tel quel (puces retirées comprises), sans prompt système
  function copyWithoutTemplate() {
    $("raw").value = Soup.msgtokens.message();
    updateRawInfo();
  }

  Soup.prompt = { connect, setMode, renderTemplate, templateBody, scheduleAutoRender, updateRawInfo, onRawInput,
                  copyWithoutTemplate, onKwargsInput, fillKwargs, currentKwargs, saveKwargs, setKwargs, loadKwargs };
})(window.Soup);
