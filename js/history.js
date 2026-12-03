// SPDX-License-Identifier: GPL-3.0-or-later
// Historique des runs : liste cliquable, persistance sur consentement, export et import JSON.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const S = Soup.state;
  const ST = Soup.storage;
  const I = Soup.i18n;
  const MAX_SAVED = 30;   // runs conservés dans localStorage (la liste en mémoire n'est pas bornée)

  const warn = (key) => I.set("hist-warn", key);
  function message(key, vars, isError = false) {
    I.set("hist-msg", key, vars); $("hist-msg").className = "note" + (isError ? " warn" : "");
  }

  /* ---------- Persistance (seulement si consentie) ---------- */
  let leftoverLoaded = false;   // runs stockés déjà repris en mémoire dans cette session
  // Les listes de candidats font l'essentiel du volume : on les sacrifie en premier
  const withoutTop = (run) => ({ ...run, tokens: run.tokens.map((t) => ({ ...t, top: [] })) });
  const trySave = (runs) => ST.write(ST.KEYS.history, JSON.stringify(runs));

  // Échec (quota) : avertissement visible, puis seconde tentative sans les candidats
  function save() {
    if (!ST.enabled()) return warn(null);
    const runs = S.history.slice(0, MAX_SAVED);
    if (trySave(runs)) return warn(null);
    if (trySave(runs.map(withoutTop))) return warn("hist.quotaStripped");
    warn("hist.quotaNone");
  }

  // Au démarrage : on ne lit l'historique stocké que si la mémorisation est consentie
  function load() { if (ST.enabled()) { S.history.push(...ST.storedRuns()); leftoverLoaded = true; } }

  // Ajoute des runs (import, données stockées) sans doublon, puis retrie du plus récent au plus ancien
  function merge(runs) {
    const known = new Set(S.history.map((r) => r.id).filter((id) => id != null));
    const added = runs.filter((r) => r.id == null || !known.has(r.id));
    S.history.push(...added);
    S.history.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
    return { added, skipped: runs.length - added.length };
  }

  async function setPersist(on) {
    if (on) {
      ST.setEnabled(true);
      // Ce qui est déjà stocké est repris avant la première écriture, pour ne pas l'écraser
      if (ST.enabled() && !leftoverLoaded) { merge(ST.storedRuns()); leftoverLoaded = true; }
      if (ST.enabled() && !Soup.notebook.loaded()) Soup.notebook.mergeStored();
      save(); Soup.prompt.saveKwargs(); I.save(); Soup.notebook.save();
      render();
    } else {
      ST.setEnabled(false); warn(null);
      renderState(); Soup.notebook.renderState();
      if (ST.hasData() && await Soup.dialog.confirm(I.t("hist.confirmForget"), { okKey: "dialog.erase", danger: true })) ST.erase();
    }
    renderState(); Soup.notebook.renderState();
  }

  // Ligne d'état sous la liste ; signale les données stockées sans consentement actif
  function renderState() {
    const on = ST.enabled();
    $("persist").checked = on;
    I.set("hist-state", on ? "hist.stateOn" : "hist.stateOff");
    const leftover = !on && ST.hasData();
    $("stored-left").hidden = !leftover;
    if (leftover) {
      const n = ST.storedRuns().length, notes = Soup.notebook.storedCount();
      I.set("stored-left-text", "hist.leftover", { n, notes });
      $("btn-stored-load").hidden = (leftoverLoaded || n === 0) && (Soup.notebook.loaded() || notes === 0);
    }
  }
  function loadLeftover() {
    const { added } = leftoverLoaded ? { added: [] } : merge(ST.storedRuns());
    leftoverLoaded = true;
    if (!Soup.notebook.loaded()) Soup.notebook.mergeStored();
    message("hist.loaded", { n: added.length });
    render(); renderState();
  }
  function eraseLeftover() {
    ST.erase();
    message("hist.erased");
    renderState(); Soup.notebook.renderState();
  }

  /* ---------- Liste ---------- */
  // Affiche un run de l'historique et remet ses réglages dans le formulaire
  function select(run) {
    S.current = run; S.pinned = S.hovered = S.rangeA = S.rangeB = S.view = null;
    Soup.params.setAll(run.params);
    $("seed").value = run.seed; $("raw").value = run.prompt; $("prefill").value = run.prefill || "";
    if ("chat_template_kwargs" in run) Soup.prompt.setKwargs(run.chat_template_kwargs);
    Soup.render.all(); render();
  }

  // Résumé en une ligne des samplers avancés actifs
  function extras(run) {
    const p = run.params, extra = [];
    if (p.top_n_sigma >= 0) extra.push("nσ " + p.top_n_sigma);
    if (p.mirostat > 0) extra.push(`miro${p.mirostat} τ${p.mirostat_tau}`);
    if (p.xtc_probability > 0) extra.push("xtc " + p.xtc_probability);
    if (p.dry_multiplier > 0) extra.push("dry " + p.dry_multiplier);
    if (run.prefill) extra.push("prefill");
    return extra;
  }

  function render() {
    const box = $("history");
    box.textContent = "";
    if (!S.history.length) { box.className = "small muted"; box.textContent = I.t("hist.empty"); return; }
    box.className = "";
    for (const run of S.history) {
      const a = Soup.sampling.analyse(run), p = run.params, extra = extras(run);
      const d = document.createElement("div");
      d.className = "hist" + (run === S.current ? " active" : "");
      d.innerHTML = `<div><b></b> <span class="muted"></span></div><div class="p"></div>`;
      d.querySelector("b").textContent = run.time;
      d.querySelector(".muted").textContent = I.t("hist.line", { n: a.n, mean: a.mean != null ? a.mean.toFixed(1) : "—", pct: a.outPct != null ? (a.outPct * 100).toFixed(0) : "—" })
        + (a.flip != null ? ` · ⟂#${a.flip}` : "") + (run.aborted ? I.t("hist.aborted") : "");
      d.querySelector(".p").textContent = `T ${p.temperature} · k ${p.top_k} · p ${p.top_p} · min_p ${p.min_p} · rep ${p.repeat_penalty} · seed ${run.seed}` +
        (run.opts?.post_sampling_probs ? " · post" : "") + (extra.length ? " · " + extra.join(" · ") : "");
      const label = Soup.ablation.displayLabel(run);
      if (label) { const lb = document.createElement("div"); lb.className = "lbl"; lb.textContent = label; d.prepend(lb); }
      d.onclick = () => select(run);
      box.appendChild(d);
    }
  }

  /* ---------- Export / import ---------- */
  function download(name, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const exportCurrent = () => S.current && download(`run-${S.current.id}.json`, S.current);
  const exportAll = () => S.history.length && download(`runs-${Date.now()}.json`, S.history);
  function clear() { S.history.length = 0; save(); render(); }

  // Complète un run importé pour que le rendu ne bute sur aucun champ manquant ; null si ce n'est pas un run
  function normalizeRun(r) {
    if (!r || typeof r !== "object" || !Array.isArray(r.tokens)) return null;
    return {
      ...r,
      time: r.time ?? I.t("hist.importedTime"), prompt: r.prompt ?? "",
      params: r.params && typeof r.params === "object" ? r.params : {}, opts: r.opts ?? {},
      tokens: r.tokens.map((t) => ({ ...t, tok: t?.tok ?? "", top: Array.isArray(t?.top) ? t.top : [] })),
    };
  }

  // Accepte un export « run seul » (objet) ou « tout » (tableau)
  async function importFile(file) {
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); }
    catch (e) { return message("hist.importBadJson", { file: file.name }, true); }
    const list = Array.isArray(data) ? data : [data];
    const runs = list.map(normalizeRun).filter(Boolean);
    if (!runs.length) return message("hist.importNoRun", { file: file.name }, true);
    const { added, skipped } = merge(runs);
    const ignored = list.length - runs.length;
    message("hist.imported", { n: added.length,
      skipped: skipped ? { $t: "hist.importSkipped", vars: { n: skipped } } : "",
      ignored: ignored ? { $t: "hist.importIgnored", vars: { n: ignored } } : "" });
    if (added.length) { save(); select(added.reduce((a, b) => ((b.id ?? 0) > (a.id ?? 0) ? b : a))); }
    else render();
  }

  Soup.history = { save, load, render, renderState, setPersist, loadLeftover, eraseLeftover,
                   select, download, exportCurrent, exportAll, clear, importFile };
})(window.Soup);
