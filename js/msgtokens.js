// SPDX-License-Identifier: GPL-3.0-or-later
// Vue tokens du message utilisateur : découpage (/tokenize with_pieces), puces activables,
// regroupement par token ou par mot, reconstruction du message à partir des puces actives.
"use strict";

(function (Soup) {
  const { $, visible, tokenLabel, tokBytes, joinTokens } = Soup.util;
  const I = Soup.i18n;
  const TOKENIZE_DELAY_MS = 400;   // anti-rebond pendant la frappe

  // Découpage courant : n'a de sens que tant que le champ contient encore `source`
  let source = null;     // texte qui a été découpé
  let toks = [];         // { id, tok, bytes } — même forme que les tokens d'un run (tokBytes, joinTokens)
  let off = [];          // off[i] = token i retiré du message
  let spacePrefix = false;   // le tokenizer ajoute une espace en tête (SentencePiece) : on la retire au recollage
  let seq = 0;           // ignore les réponses de /tokenize arrivées dans le désordre

  const fresh = () => source != null && source === $("usr").value;
  const isSpaceByte = (b) => b === 0x20 || b === 0x0a || b === 0x09 || b === 0x0d;

  // Unités selon le regroupement : un token, ou un mot = tokens jusqu'au prochain blanc.
  // Un mot s'ouvre sur un token qui commence par un blanc, ou après un token qui finit par un blanc.
  // Un token fait uniquement de blancs reste collé au mot qui le suit (comme l'espace initiale en BPE).
  function computeUnits() {
    const byWord = $("msg-group").value === "word";
    const units = [];
    const allSpace = (b) => b.length > 0 && b.every(isSpaceByte);
    toks.forEach((t, i) => {
      const b = tokBytes(t), prev = i > 0 ? tokBytes(toks[i - 1]) : null;
      const afterBlank = prev && isSpaceByte(prev[prev.length - 1]) && !allSpace(prev);
      const opens = !byWord || i === 0 || (isSpaceByte(b[0]) && !(prev && allSpace(prev))) || afterBlank;
      if (opens) units.push({ tokens: [i] }); else units[units.length - 1].tokens.push(i);
    });
    for (const u of units) {
      const parts = u.tokens.map((i) => toks[i]);
      const text = joinTokens(parts);
      u.text = text;
      // Libellé : texte visible, ou octets en hex quand une puce coupe un caractère
      u.label = /�/.test(text) ? parts.map((t) => tokenLabel(t.tok, t.bytes)).join("") : visible(text);
      u.ids = parts.map((t) => t.id);
    }
    return units;
  }

  // Recolle les tokens actifs (ou tous sauf ceux de `skip`) en passant par les octets
  function rebuild(isOff) {
    let text = joinTokens(toks.filter((_, i) => !isOff(i)));
    if (spacePrefix) text = text.replace(/^ /, "");
    return text;
  }

  /* ---------- API ---------- */
  const masked = () => fresh() && off.some(Boolean);
  // Message effectivement envoyé : le champ tel quel tant que rien n'est retiré
  const message = () => masked() ? rebuild((i) => off[i]) : $("usr").value;
  // Unités du regroupement courant, ou null si le découpage n'est pas à jour
  const units = () => fresh() && toks.length ? computeUnits() : null;
  // Message complet privé d'une unité (null = référence, toutes les puces) ; ignore les retraits manuels
  function textWithout(unit) {
    const skip = new Set(unit ? unit.tokens : []);
    return rebuild((i) => skip.has(i));
  }

  /* ---------- Rendu ---------- */
  function render() {
    const box = $("msg-chips"), info = $("msg-info");
    box.textContent = "";
    if (!fresh()) { info.textContent = source == null ? "" : I.t("msg.tokenizing"); Soup.ablation?.updateEstimate(); return; }
    const us = computeUnits();
    for (let k = 0; k < us.length; k++) {
      const u = us[k], n = u.tokens.filter((i) => off[i]).length;
      const c = document.createElement("span");
      c.className = "mchip" + (n === u.tokens.length ? " off" : n ? " part" : "");
      c.dataset.u = k;
      c.textContent = u.label;
      c.title = I.t(u.ids.length > 1 ? "msg.ids" : "msg.id", { ids: u.ids.join(", ") });
      box.appendChild(c);
    }
    const nOff = off.filter(Boolean).length;
    let txt = I.t("msg.count", { n: toks.length }) + (us.length !== toks.length ? I.t("msg.words", { n: us.length }) : "") + (nOff ? I.t("msg.off", { n: nOff }) : "");
    // Le recollage doit redonner le message : sinon l'ablation compare des textes légèrement différents
    if (rebuild(() => false) !== $("usr").value) txt += I.t("msg.mismatch");
    info.textContent = txt;
    Soup.ablation?.updateEstimate();
  }

  async function tokenizeNow() {
    const text = $("usr").value, mine = ++seq;
    if (!text) { source = text; toks = []; off = []; render(); return; }
    try {
      const j = await Soup.api.tokenize({ content: text, add_special: false, parse_special: true, with_pieces: true });
      if (mine !== seq) return;
      if (j.tokens.some((t) => typeof t === "number")) throw I.error("msg.noPieces");
      // Même texte qu'avant (ex. reconnexion) : on garde les retraits
      const keep = source === text && toks.length === j.tokens.length;
      toks = j.tokens.map((t) => Array.isArray(t.piece) ? { id: t.id, tok: "", bytes: t.piece } : { id: t.id, tok: t.piece, bytes: null });
      if (!keep) off = toks.map(() => false);
      source = text;
      const all = joinTokens(toks);
      spacePrefix = all !== text && all.startsWith(" ") && all.slice(1) === text;
      I.set("msg-err", null);
    } catch (e) {
      if (mine !== seq) return;
      source = null; toks = []; off = [];
      I.set("msg-err", "err.tokenize", { msg: I.errVar(e) });
    }
    render();
  }
  let timer = null;
  function refresh() { clearTimeout(timer); render(); timer = setTimeout(tokenizeNow, TOKENIZE_DELAY_MS); }

  // Retrait / remise : le template suit (règle du rendu automatique : un prompt brut retouché n'est pas écrasé)
  function changed() { render(); Soup.prompt.scheduleAutoRender(); }
  function toggleUnit(k) {
    const u = computeUnits()[k]; if (!u) return;
    const anyOn = u.tokens.some((i) => !off[i]);
    for (const i of u.tokens) off[i] = anyOn;
    changed();
  }
  function enableAll() { if (!off.some(Boolean)) return; off = off.map(() => false); changed(); }
  function invert() { if (!toks.length) return; off = off.map((x) => !x); changed(); }

  function init() {
    $("msg-chips").addEventListener("click", (e) => {
      const c = e.target.closest(".mchip"); if (c && fresh()) toggleUnit(Number(c.dataset.u));
    });
    $("msg-group").addEventListener("change", render);
    $("msg-all").onclick = enableAll;
    $("msg-invert").onclick = invert;
  }

  Soup.msgtokens = { init, refresh, render, message, masked, units, textWithout };
})(window.Soup);
