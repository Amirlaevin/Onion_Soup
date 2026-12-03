// SPDX-License-Identifier: GPL-3.0-or-later
// Point d'entrée : initialisation et branchement des événements. Chargé en dernier.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const S = Soup.state;
  const R = Soup.render;

  const I = Soup.i18n;

  /* ---------- Initialisation ---------- */
  // La langue d'abord : les modules suivants construisent des textes
  I.init();
  if (!$("usr").value) $("usr").value = I.t("prompt.usrDefault");
  Soup.help.init();
  Soup.params.build();
  Soup.msgtokens.init();
  Soup.prompt.loadKwargs();
  Soup.dialog.init();
  Soup.history.load(); Soup.history.render();
  Soup.notebook.init();   // avant renderState : la ligne d'état compte aussi les notes stockées
  Soup.history.renderState(); R.all();

  /* ---------- Langue ---------- */
  document.querySelectorAll("[data-lang]").forEach((b) => b.onclick = () => I.setLang(b.dataset.lang));

  /* ---------- Connexion et prompt ---------- */
  $("btn-connect").onclick = Soup.prompt.connect;
  $("srv").addEventListener("keydown", (e) => { if (e.key === "Enter") Soup.prompt.connect(); });
  $("tab-chat").onclick = () => Soup.prompt.setMode("chat");
  $("tab-raw").onclick = () => Soup.prompt.setMode("raw");
  $("btn-template").onclick = () => Soup.prompt.renderTemplate();   // sans argument : rendu manuel, qui écrase
  $("btn-notemplate").onclick = Soup.prompt.copyWithoutTemplate;
  $("raw").addEventListener("input", Soup.prompt.onRawInput);
  // Mode Chat : le template suit le système, le message et les kwargs
  $("sys").addEventListener("input", Soup.prompt.scheduleAutoRender);
  $("usr").addEventListener("input", () => { Soup.msgtokens.refresh(); Soup.prompt.scheduleAutoRender(); });
  $("kwargs").addEventListener("input", Soup.prompt.onKwargsInput);
  document.querySelectorAll("[data-kwargs]").forEach((b) => b.onclick = () => Soup.prompt.fillKwargs(b.dataset.kwargs));

  /* ---------- Échantillonnage et génération ---------- */
  $("btn-dice").onclick = () => { $("seed").value = Soup.generate.newSeed(); };
  document.querySelectorAll("[data-preset]").forEach((b) => b.onclick = () => Soup.params.applyPreset(b.dataset.preset));
  $("btn-gen").onclick = () => Soup.generate.run(false);
  $("btn-replay").onclick = () => Soup.generate.run(true);
  $("btn-stop").onclick = Soup.generate.stop;
  $("show-ws").onchange = R.all;
  $("show-prompt").onchange = R.all;
  $("peak-bits").addEventListener("input", R.redrawChart);
  $("btn-inject-sel").onclick = Soup.inject.range;
  $("btn-inject-peaks").onclick = Soup.inject.peaks;

  // Ctrl+Entrée : générer. Échap : stopper la génération, sinon tout désélectionner
  // (sauf dans un champ de saisie, où Échap appartient à l'édition).
  const TEXT_ENTRY = "textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button])";
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); Soup.generate.run(false); }
    // Ctrl+S : exporter la note courante du carnet (au lieu d'enregistrer la page)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); Soup.notebook.exportCurrent(); }
    if (e.key === "Escape") {
      if (S.controller) S.controller.abort();
      else if (!e.target.closest?.(TEXT_ENTRY)) { S.pinned = S.rangeA = S.rangeB = null; R.all(); }
    }
  });

  // La molette ne modifie jamais une valeur : un champ numérique ou un curseur qui a le focus
  // le perd avant l'action par défaut, et la page défile normalement.
  document.addEventListener("wheel", (e) => {
    const el = e.target.closest?.("input[type=number], input[type=range]");
    if (el && el === document.activeElement) el.blur();
  }, { capture: true, passive: true });

  const showRangeInfo = () => {
    if (S.rangeA != null) I.set("inject-info", "inj.rangeShown", { a: Math.min(S.rangeA, S.rangeB), b: Math.max(S.rangeA, S.rangeB) });
    else I.set("inject-info", null);
  };

  /* ---------- Texte : survol = inspecteur, clic = épingler, Maj+clic = plage ---------- */
  $("out").addEventListener("mouseover", (e) => {
    const sp = e.target.closest(".tk"); if (!sp) return;
    S.hovered = Number(sp.dataset.i); R.redrawChart(); R.inspect(S.hovered);
  });
  $("out").addEventListener("mouseleave", () => { S.hovered = null; R.redrawChart(); R.inspect(S.pinned); });
  $("out").addEventListener("click", (e) => {
    const sp = e.target.closest(".tk"); if (!sp) return;
    const i = Number(sp.dataset.i);
    // Maj+clic étend depuis l'épingle (ou la plage existante) ; sans point de départ, c'est un clic simple
    if (e.shiftKey && (S.pinned != null || S.rangeA != null)) {
      if (S.rangeA == null) S.rangeA = S.pinned;
      S.rangeB = i;
    } else {
      S.pinned = S.pinned === i ? null : i;
      S.rangeA = S.rangeB = null;
    }
    showRangeInfo();
    R.all();
  });

  /* ---------- Graphe : crosshair + infobulle, liés au texte ---------- */
  $("chart").addEventListener("mousemove", (e) => {
    const i = R.chartIndexAt(e); if (i == null) return;
    S.hovered = i;
    R.chartTip(e, i);
    R.redrawChart(); R.inspect(i);
    R.highlightFromChart(i);
  });
  $("chart").addEventListener("mouseleave", () => {
    S.hovered = null; R.hideChartTip();
    R.clearChartHighlight();
    R.redrawChart(); R.inspect(S.pinned);
  });
  // Glisser = plage de sélection (comme Maj+clic) + zoom dessus. Sous CLICK_SLOP_PX, c'est un clic (épingle).
  const CLICK_SLOP_PX = 4;
  let drag = null, swallowClick = false, beforeClick = null;
  $("chart").addEventListener("mousedown", (e) => {
    swallowClick = false;
    // Un double-clic commence par un clic simple : on garde de quoi l'annuler
    if (e.detail <= 1) beforeClick = { pinned: S.pinned, rangeA: S.rangeA, rangeB: S.rangeB, info: I.get("inject-info") };
    if (e.button !== 0 || R.chartIndexAt(e) == null) return;
    e.preventDefault();   // pas de sélection de texte pendant le glissement
    drag = { x: e.clientX, i: R.chartIndexAt(e), moved: false };
  });
  // Écouté sur window : le glissement peut sortir du graphe
  window.addEventListener("mousemove", (e) => {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) < CLICK_SLOP_PX) return;
    drag.moved = true;
    S.rangeA = drag.i; S.rangeB = R.chartIndexAt(e);
    R.redrawChart();
  });
  window.addEventListener("mouseup", (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved) return;   // le « click » qui suit épinglera
    swallowClick = true;
    S.rangeA = d.i; S.rangeB = R.chartIndexAt(e);
    R.setView(Math.min(S.rangeA, S.rangeB), Math.max(S.rangeA, S.rangeB));
    showRangeInfo();
    R.all();
  });
  // Molette = zoom ; sans run, on laisse la page défiler
  $("chart").addEventListener("wheel", (e) => {
    if (!S.current?.tokens.length) return;
    e.preventDefault(); R.zoomAt(e); R.redrawChart();
  }, { passive: false });
  // Double-clic = vue complète, sans toucher à l'épingle ni à la plage (le premier clic est annulé)
  $("chart").addEventListener("dblclick", () => {
    if (beforeClick) { S.pinned = beforeClick.pinned; S.rangeA = beforeClick.rangeA; S.rangeB = beforeClick.rangeB; I.restore($("inject-info"), beforeClick.info); }
    R.resetView(); R.all();
  });
  $("btn-unzoom").onclick = () => { R.resetView(); R.redrawChart(); };
  $("chart").addEventListener("click", (e) => {
    if (swallowClick) { swallowClick = false; return; }   // fin d'un glissement, pas un clic
    if (e.detail > 1) return;                              // second clic d'un double-clic
    const i = R.chartIndexAt(e); if (i == null) return;
    S.pinned = S.pinned === i ? null : i; S.rangeA = S.rangeB = null; R.all();
    document.querySelector(`#out .tk[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  });
  window.addEventListener("resize", R.redrawChart);

  /* ---------- Ablation ---------- */
  $("btn-ablation").onclick = Soup.ablation.start;
  $("btn-ablation-stop").onclick = Soup.ablation.stop;
  $("btn-abl-export").onclick = Soup.ablation.exportJson;
  // L'estimation de durée dépend de n_predict
  for (const id of ["p-n_predict", "r-n_predict"]) $(id).addEventListener("input", Soup.ablation.updateEstimate);

  /* ---------- Historique et outils ---------- */
  $("btn-export-cur").onclick = Soup.history.exportCurrent;
  $("btn-export-all").onclick = Soup.history.exportAll;
  $("btn-clear").onclick = Soup.history.clear;
  $("btn-import").onclick = () => $("import-file").click();
  $("import-file").addEventListener("change", (e) => { Soup.history.importFile(e.target.files[0]); e.target.value = ""; });
  $("persist").addEventListener("change", (e) => Soup.history.setPersist(e.target.checked));
  $("btn-stored-load").onclick = Soup.history.loadLeftover;
  $("btn-stored-erase").onclick = Soup.history.eraseLeftover;
  $("btn-tokenize").onclick = Soup.tokenizer.tokenize;
  $("btn-detok").onclick = Soup.tokenizer.detokenize;
  $("btn-hex").onclick = Soup.tokenizer.hexToText;
  $("hex-in").addEventListener("keydown", (e) => { if (e.key === "Enter") Soup.tokenizer.hexToText(); });

  Soup.prompt.connect();
})(window.Soup);
