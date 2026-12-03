// SPDX-License-Identifier: GPL-3.0-or-later
// Ablation : une génération de référence (toutes les puces), puis une par puce retirée,
// à réglages figés (seed, paramètres, prefill, kwargs, système). Tableau comparatif et export JSON.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const S = Soup.state;
  const I = Soup.i18n;
  const OUT_PREVIEW_CHARS = 80;    // sortie tronquée dans le tableau (le reste est dépliable)
  const LABEL_MAX_CHARS = 40;      // étiquette « ablation : −… » dans l'historique

  // Dernière ablation : { meta, rows[{ removed, removedText, index, state, run, error }] }
  // state : code traduit au rendu (pending, running, error, skipped) ; error : variable de message
  let result = null;

  /* ---------- Garde-fou : nombre de runs et durée ---------- */
  const fmtDuration = (s) => s < 90 ? `~${Math.max(1, Math.round(s))} s` : `~${Math.round(s / 60)} min`;
  // Durée d'un run d'après la dernière vitesse mesurée ; n_predict est un maximum, donc une borne haute
  function perRunSeconds() {
    const last = S.history.find((r) => r.timings?.predicted_per_second > 0);
    if (!last) return null;
    const n = Soup.params.get().n_predict;
    return (n > 0 ? n : last.tokens.length) / last.timings.predicted_per_second;
  }
  // [clé, variables] du résumé « N runs × durée »
  function summary(nRuns) {
    const s = perRunSeconds();
    return s == null ? ["abl.unknown", { n: nRuns }]
                     : ["abl.estimate", { n: nRuns, each: fmtDuration(s), total: fmtDuration(nRuns * s) }];
  }
  function updateEstimate() {
    if (S.ablation) return;   // pendant l'ablation, la ligne affiche la progression
    const us = Soup.msgtokens.units();
    if (us && us.length) I.set("abl-est", ...summary(us.length + 1)); else I.set("abl-est", null);
    $("btn-ablation").disabled = !us || !us.length;
  }

  /* ---------- Déroulé ---------- */
  const status = (key, vars) => I.set("abl-status", key, vars);
  function shortLabel(unit) {
    const t = /�/.test(unit.text) || !unit.text.trim() ? unit.label : unit.text.trim();
    return t.length > LABEL_MAX_CHARS ? t.slice(0, LABEL_MAX_CHARS - 1) + "…" : t;
  }

  async function start() {
    if (S.controller || S.ablation) return;
    const us = Soup.msgtokens.units();
    if (!us || !us.length) return;
    let kwargs;
    try { kwargs = Soup.prompt.templateBody("").chat_template_kwargs ?? null; }
    catch (e) { I.set("abl-est", "err.kwargs", { msg: I.errVar(e) }); return; }
    const grouping = $("msg-group").value === "word" ? "word" : "token";
    const n = us.length + 1;
    const [sk, sv] = summary(n);
    if (!await Soup.dialog.confirm(I.t("abl.confirm", { summary: I.t(sk, sv), unit: I.t(grouping === "word" ? "abl.unitWord" : "abl.unitToken") }), { okKey: "dialog.start" })) return;
    if (S.controller || S.ablation) return;   // une génération a pu démarrer pendant la confirmation

    // Réglages figés pour toute la série (une seule seed, même si « aléatoire à chaque run » est coché)
    const settings = Soup.generate.readForm();
    const system = $("sys").value;
    result = {
      meta: { date: new Date().toISOString(), model: $("model").textContent, grouping, system, message: $("usr").value,
              chat_template_kwargs: kwargs, seed: settings.seed, params: settings.params, prefill: settings.prefill, opts: settings.opts },
      rows: [null, ...us].map((u, k) => ({ removed: u ? shortLabel(u) : null, removedText: u ? u.text : null,
                                          index: u ? k - 1 : null, unit: u, state: "pending", run: null, error: null })),
    };
    S.ablation = { stop: false };
    status(null);
    Soup.generate.setBusy(false);
    $("btn-ablation").hidden = true; $("btn-ablation-stop").hidden = false;
    renderTable();

    let done = 0;
    try {
      for (const row of result.rows) {
        if (S.ablation.stop) break;
        row.state = "running";
        I.set("abl-est", "abl.progress", { i: done + 1, n });
        renderTable();
        let prompt;
        try {
          const body = Soup.prompt.templateBody(Soup.msgtokens.textWithout(row.unit), kwargs, system);
          prompt = (await Soup.api.applyTemplate(body)).prompt ?? "";
        } catch (e) { row.error = { $t: "err.applyTemplate", vars: { msg: e.message } }; row.state = "error"; break; }
        // L'étiquette stockée documente l'export ; l'affichage la recalcule dans la langue courante
        const ablation = { removed: row.removedText, short: row.removed, index: row.index, grouping };
        const { run, error } = await Soup.generate.execute({ prompt, ...settings, chat_template_kwargs: kwargs },
          { label: labelText(ablation), ablation });
        row.run = run; row.error = error;
        row.state = error ? "error" : "done";
        done++;
        renderTable();
        if (error || run.aborted) break;
      }
    } finally {
      for (const row of result.rows) if (row.state === "pending") row.state = "skipped";
      const stopped = done < n;
      S.ablation = null;
      Soup.generate.setBusy(false);
      $("btn-ablation").hidden = false; $("btn-ablation-stop").hidden = true;
      if (stopped) status("abl.stopped", { done, n }); else status("abl.done", { n });
      renderTable(); updateEstimate();
    }
  }

  // Étiquette d'un run d'ablation dans la langue courante (null pour un run ordinaire)
  const labelText = (ab) => ab.index == null ? I.t("abl.labelRef") : I.t("abl.labelRemoved", { x: ab.short ?? ab.removed });
  const displayLabel = (run) => run.ablation ? labelText(run.ablation) : (run.label ?? null);

  // Stop arrête le run en cours et la série (le Stop principal et Échap aussi, via run.aborted)
  function stop() { if (!S.ablation) return; S.ablation.stop = true; S.controller?.abort(); }

  /* ---------- Tableau ---------- */
  function cell(tr, text, cls) {
    const td = document.createElement("td"); if (cls) td.className = cls; td.textContent = text; tr.appendChild(td); return td;
  }
  function renderTable() {
    $("abl-card").hidden = !result;
    Soup.notebook?.refreshTools();   // « Insérer le tableau d'ablation » suit la présence d'un tableau
    if (!result) return;
    const tb = $("abl-rows");
    tb.textContent = "";
    for (const row of result.rows) {
      const tr = document.createElement("tr");
      if (row.index == null) tr.className = "ref";
      if (row.run && row.run === S.current) tr.classList.add("chosen");
      cell(tr, row.removed == null ? I.t("abl.ref") : "−" + row.removed, "abl-rem");
      const out = cell(tr, "", "abl-out");
      if (row.run) {
        const text = row.run.text;
        if (text.length > OUT_PREVIEW_CHARS) {
          const d = document.createElement("details"), s = document.createElement("summary"), full = document.createElement("div");
          s.textContent = text.slice(0, OUT_PREVIEW_CHARS) + "…"; full.textContent = text;
          d.append(s, full); out.appendChild(d);
        } else out.textContent = text || I.t("abl.empty");
      } else out.textContent = row.error ? I.t("err.raw", { msg: row.error }) : I.t("abl.state." + row.state);
      const a = row.run ? Soup.sampling.analyse(row.run) : null;
      cell(tr, a && a.mean != null ? a.mean.toFixed(2) + " b" : "—");
      cell(tr, row.run ? Soup.render.endLabel(row.run) : I.t("abl.state." + row.state));
      // Clic sur la ligne = afficher le run (sauf pour déplier la sortie)
      if (row.run) tr.onclick = (e) => { if (!e.target.closest("details")) { Soup.history.select(row.run); renderTable(); } };
      tb.appendChild(tr);
    }
  }

  function exportJson() {
    if (!result) return;
    const rows = result.rows.filter((r) => r.run).map((r) => {
      const a = Soup.sampling.analyse(r.run);
      return { removed: r.removedText, index: r.index, run_id: r.run.id, output: r.run.text, tokens: a.n,
               mean_surprise: a.mean, out_of_top: a.outPct, flip: a.flip, end: Soup.render.endLabel(r.run),
               stop: r.run.stop, aborted: r.run.aborted, error: r.error ? I.t("err.raw", { msg: r.error }) : null };
    });
    Soup.history.download(`ablation-${Date.now()}.json`, { type: "ablation", ...result.meta, rows });
  }

  // Dernière ablation affichée (lecture seule, pour le carnet) : réglages figés et lignes avec leur run
  const current = () => result && { meta: result.meta, rows: result.rows.map(({ removed, removedText, index, state, run, error }) => ({ removed, removedText, index, state, run, error })) };

  Soup.ablation = { start, stop, updateEstimate, renderTable, exportJson, displayLabel, current };
})(window.Soup);
