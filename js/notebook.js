// SPDX-License-Identifier: GPL-3.0-or-later
// Carnet de recherche : notes markdown (édition / aperçu / côte à côte), insertions depuis l'outil
// (modèle d'expérience, run affiché, sélection, tableau d'ablation), export / import .md,
// persistance sur consentement. Le rendu de l'aperçu est fait par markdown.js (tout est échappé).
"use strict";

(function (Soup) {
  const { $, joinTokens } = Soup.util;
  const S = Soup.state, ST = Soup.storage, I = Soup.i18n, MD = Soup.markdown;
  const PREVIEW_DELAY_MS = 120;   // anti-rebond de l'aperçu pendant la frappe
  const SAVE_DELAY_MS = 600;      // anti-rebond de la sauvegarde locale
  const INDENT = "  ";            // Tab dans l'éditeur (deux espaces : imbrication des listes)
  const ABL_EXCERPT_CHARS = 60;   // extrait de sortie par ligne du tableau d'ablation inséré
  const NAME_MAX = 60;            // longueur max du titre dans un nom de fichier automatique

  // Une note : { id, created (AAAA-MM-JJ), name, auto, text, dirty, generated }
  // auto = le nom suit le premier titre écrit par l'utilisateur (tant qu'on ne l'a pas renommée)
  // generated = titres écrits par les insertions (modèle, run, sélection, ablation) : ignorés pour le nom
  // dirty = modifiée depuis le dernier export / import (ce qui serait perdu sans fichier)
  let notes = [];
  let currentId = null;
  let mode = "split";
  let saveOk = true;          // dernière sauvegarde locale réussie (quand elle est consentie)
  let storedLoaded = false;   // notes stockées déjà reprises en mémoire dans cette session
  let tabTrap = true;         // Tab indente ; Échap le rend à la navigation jusqu'au prochain retour dans l'éditeur
  let seq = 0;

  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hms = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const current = () => notes.find((n) => n.id === currentId) || null;
  const msg = (key, vars) => I.set("nb-msg", key, vars);

  function makeNote(text = "", name = null) {
    return { id: `n${Date.now().toString(36)}${(seq++).toString(36)}`, created: ymd(new Date()),
             name: name || "", auto: !name, text, dirty: false, generated: [] };
  }

  const HEADING = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/gm;
  // Nom de fichier : AAAA-MM-JJ-titre.md, titre = premier titre écrit par l'utilisateur, sinon « note ».
  // Un titre inséré puis retouché à la main ne correspond plus à generated : il compte alors comme le sien.
  function fileName(note) {
    if (!note.auto) return note.name;
    const own = [...note.text.matchAll(HEADING)].find((m) => !note.generated.includes(m[0].trim()));
    const title = own ? MD.slug(own[1]).slice(0, NAME_MAX).replace(/-+$/, "") : "";
    return `${note.created}-${title || I.t("nb.defaultSlug")}.md`;
  }
  // Nom saisi : caractères interdits remplacés, extension .md ajoutée si absente
  function cleanName(s) {
    const base = String(s).trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^\.+/, "");
    if (!base) return null;
    return /\.(md|markdown|txt)$/i.test(base) ? base : base + ".md";
  }

  /* ---------- Rendu ---------- */
  function renderList() {
    const box = $("nb-list");
    box.textContent = "";
    for (const n of notes) {
      const b = document.createElement("button");
      b.className = "nb-item" + (n.id === currentId ? " active" : "") + (n.dirty ? " dirty" : "");
      b.textContent = fileName(n);
      b.title = fileName(n);
      b.onclick = () => select(n.id);
      box.appendChild(b);
    }
  }

  let previewTimer = null;
  function renderPreview() {
    clearTimeout(previewTimer);
    const note = current(), box = $("nb-preview");
    if (!note || !note.text.trim()) { box.innerHTML = ""; box.dataset.empty = I.t("nb.empty"); return; }
    delete box.dataset.empty;
    box.innerHTML = MD.render(note.text);   // markdown.js échappe tout : seules ses propres balises sortent
  }
  const schedulePreview = () => { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, PREVIEW_DELAY_MS); };

  // Indicateur : ce qui serait perdu en fermant l'onglet
  function renderState() {
    const el = $("nb-state");
    let key, warn = false;
    if (ST.enabled()) { key = saveOk ? "nb.savedLocal" : "nb.quota"; warn = !saveOk; }
    else if (notes.some((n) => n.dirty)) { key = "nb.unsaved"; warn = true; }
    else key = "nb.memoryClean";
    I.set(el, key);
    el.className = "small " + (warn ? "warn" : "muted");
  }

  function setMode(m) {
    mode = m;
    $("nb-panes").className = "nb-panes mode-" + m;
    for (const b of document.querySelectorAll("[data-nb-mode]")) {
      b.classList.toggle("active", b.dataset.nbMode === m);
      b.setAttribute("aria-pressed", String(b.dataset.nbMode === m));
    }
    if (m !== "edit") renderPreview();
  }

  // « Insérer le tableau d'ablation » n'a de sens que si un tableau est affiché
  function refreshTools() { $("nb-ins-abl").disabled = !Soup.ablation.current(); }

  function render() { renderList(); renderPreview(); renderState(); refreshTools(); }

  /* ---------- Notes ---------- */
  function select(id) {
    const note = notes.find((n) => n.id === id); if (!note) return;
    currentId = id;
    $("nb-text").value = note.text;
    renderList(); renderPreview();
    scheduleSave();
  }

  function onInput() {
    const note = current(); if (!note) return;
    note.text = $("nb-text").value;
    note.dirty = true;
    tabTrap = true;
    schedulePreview();
    renderList(); renderState();
    scheduleSave();
  }

  function create() {
    const note = makeNote();
    notes.push(note);
    select(note.id);
    renderState();
    if (mode === "preview") setMode("split");
    $("nb-text").focus();
  }

  async function rename() {
    const note = current(); if (!note) return;
    const v = await Soup.dialog.prompt(I.t("nb.renamePrompt"), fileName(note), { okKey: "dialog.rename" });
    const name = v == null ? null : cleanName(v);
    if (!name) return;
    note.name = name; note.auto = false;
    renderList(); scheduleSave();
  }

  async function remove() {
    const note = current(); if (!note) return;
    const ok = await Soup.dialog.confirm(I.t("nb.confirmDelete", { name: fileName(note) }), { okKey: "dialog.delete", danger: true });
    if (!ok) return;
    notes = notes.filter((n) => n.id !== note.id);
    if (!notes.length) notes.push(makeNote());
    select(notes[Math.max(0, notes.length - 1)].id);
    renderState(); scheduleSave();
  }

  /* ---------- Export / import ---------- */
  function exportCurrent() {
    const note = current(); if (!note) return;
    const name = fileName(note);
    const blob = new Blob([note.text], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    note.dirty = false;
    msg("nb.exported", { name });
    renderList(); renderState(); scheduleSave();
  }

  async function importFiles(files) {
    let last = null, n = 0;
    for (const f of files) {
      try {
        const note = makeNote((await f.text()).replace(/\r\n?/g, "\n"), cleanName(f.name) || f.name);
        notes.push(note); last = note; n++;
      } catch { msg("nb.importFailed", { file: f.name }); }
    }
    if (last) { select(last.id); msg("nb.imported", { n }); }
    renderState(); scheduleSave();
  }

  /* ---------- Édition ---------- */
  // Remplace [a, b) par text en gardant l'annulation (Ctrl+Z) quand le navigateur le permet
  function replaceRange(a, b, text, selectInserted = false) {
    const ta = $("nb-text");
    if (mode === "preview") setMode("split");   // l'éditeur doit être visible pour recevoir le texte
    ta.focus();
    ta.setSelectionRange(a, b);
    // insertText passe par l'historique d'annulation et déclenche « input » ; sinon repli sans annulation
    if (!document.execCommand?.("insertText", false, text)) { ta.setRangeText(text, a, b, "end"); onInput(); }
    if (selectInserted) ta.setSelectionRange(a, a + text.length);
  }

  // Tab / Maj+Tab : indentation de la ligne courante ou de toutes les lignes sélectionnées
  function indent(outdent) {
    const ta = $("nb-text"), v = ta.value;
    const a = ta.selectionStart, b = ta.selectionEnd;
    if (!outdent && a === b) { replaceRange(a, b, INDENT); return; }
    const start = v.lastIndexOf("\n", a - 1) + 1;
    const end = b > a && v[b - 1] === "\n" ? b - 1 : b;
    const lineEnd = v.indexOf("\n", end) < 0 ? v.length : v.indexOf("\n", end);
    const block = v.slice(start, lineEnd);
    const out = block.split("\n").map((l) => outdent ? l.replace(/^( {1,2}|\t)/, "") : INDENT + l).join("\n");
    if (out !== block) replaceRange(start, lineEnd, out, true);
  }

  function onKeydown(e) {
    if (e.key === "Escape") { tabTrap = false; return; }   // Tab redevient la navigation entre champs
    if (e.key === "Tab" && tabTrap && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); indent(e.shiftKey); }
  }

  // Insère un bloc à la position du curseur, séparé du texte voisin par une ligne vide
  function insertBlock(text) {
    const ta = $("nb-text"), v = ta.value;
    const a = ta.selectionStart, b = ta.selectionEnd;
    const before = v.slice(0, a), after = v.slice(b);
    const pre = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const post = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : after ? "\n\n" : "\n";
    const note = current();
    if (note) for (const m of text.matchAll(HEADING)) if (!note.generated.includes(m[0].trim())) note.generated.push(m[0].trim());
    replaceRange(a, b, pre + text + post);
    msg("nb.inserted");
  }

  /* ---------- Blocs insérés ---------- */
  const fmt = (x, digits) => x == null || !isFinite(x) ? "—" : x.toFixed(digits);

  function templateBlock() {
    const sections = ["nb.tpl.hyp", "nb.tpl.setup", "nb.tpl.obs", "nb.tpl.interp", "nb.tpl.next"];
    return [`## ${I.t("nb.tpl.title", { date: ymd(new Date()) })}`, "", ...sections.flatMap((k) => [`### ${I.t(k)}`, "", ""])].join("\n").trimEnd();
  }

  // Extrait en caractères (points de code : pas de surrogate coupé), « … » si tronqué
  function excerpt(text, n) {
    const chars = Array.from(text);
    return chars.length > n ? { text: chars.slice(0, n).join("") + "…", cut: true, total: chars.length } : { text, cut: false, total: chars.length };
  }

  function statsTable(run) {
    const a = Soup.sampling.analyse(run);
    const head = ["stat.tokens", "stat.mean", "stat.outTop", "stat.flip", "stat.end"].map((k) => MD.cell(I.t(k)));
    const vals = [a.n, a.mean != null ? fmt(a.mean, 2) + " b" : "—", a.outPct != null ? fmt(a.outPct * 100, 1) + " %" : "—",
                  a.flip != null ? "#" + a.flip : I.t("stat.noFlip"), Soup.render.endLabel(run)].map((v) => MD.cell(v));
    return [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, `| ${vals.join(" | ")} |`].join("\n");
  }

  function runBlock(run) {
    const P = { ...Soup.params.DEFAULTS, ...run.params };
    const date = new Date(typeof run.id === "number" ? run.id : Date.now());
    const L = [];
    L.push(`### ${I.t("nb.run.title", { stamp: `${ymd(date)} ${run.time ?? hms(date)}`, id: run.id ?? "?" })}`, "");
    L.push(`- ${I.t("nb.run.model", { v: MD.inlineCode(run.model || "?") })}`);
    L.push(`- ${I.t("nb.run.version", { v: Soup.VERSION })}`);
    L.push(`- ${I.t("nb.run.seed", { v: MD.inlineCode(run.seed ?? "?") })}`);
    const kw = run.chat_template_kwargs;
    L.push(`- ${I.t("nb.run.kwargs", { v: kw ? MD.inlineCode(JSON.stringify(kw)) : I.t("nb.run.none") })}`);
    const opts = Object.entries(run.opts || {}).filter(([, v]) => v).map(([k]) => k);
    if (opts.length) L.push(`- ${I.t("nb.run.opts", { v: opts.map((o) => MD.inlineCode(o)).join(", ") })}`);
    const label = Soup.ablation.displayLabel(run);
    if (label) L.push(`- ${I.t("nb.run.label", { v: MD.inlineCode(label) })}`);
    // Réglages : tous les paramètres de base, et seulement les samplers avancés qui s'écartent de leur valeur par défaut
    const names = [...Soup.params.NAMES.base, ...Soup.params.NAMES.adv.filter((k) => P[k] !== Soup.params.DEFAULTS[k])];
    L.push("", `| ${I.t("nb.run.param")} | ${I.t("nb.run.value")} |`, "|---|---|", ...names.map((k) => `| ${MD.cellCode(k)} | ${MD.cell(P[k])} |`));
    L.push("", `**${I.t("nb.run.prompt")}**`, "", MD.codeBlock(run.prompt ?? "", "text"));
    if (run.prefill) L.push("", `**${I.t("nb.run.prefill")}**`, "", MD.codeBlock(run.prefill, "text"));
    const n = Math.max(0, Math.floor(Number($("nb-excerpt").value) || 0));
    const ex = excerpt(run.text ?? joinTokens(run.tokens || []), n);
    L.push("", `**${I.t(ex.cut ? "nb.run.outputCut" : "nb.run.output", { shown: n, total: ex.total })}**`, "", MD.codeBlock(ex.text, "text"));
    L.push("", statsTable(run));
    return L.join("\n");
  }

  function selectionBlock(run, a, b) {
    const toks = run.tokens.slice(a, b + 1);
    const s = toks.map((t) => t.surprisal).filter((x) => x != null);
    const mean = s.length ? s.reduce((x, y) => x + y, 0) / s.length : null;
    return [`**${I.t("nb.sel.title", { a, b })}** — ${I.t("nb.sel.info", { id: run.id ?? "?", n: toks.length, mean: fmt(mean, 2) })}`,
            "", MD.codeBlock(joinTokens(toks), "text")].join("\n");
  }

  function ablationBlock(abl) {
    const m = abl.meta;
    const rows = abl.rows.filter((r) => r.run);
    const unit = I.t(m.grouping === "word" ? "abl.unitWord" : "abl.unitToken");
    const L = [`### ${I.t("nb.abl.title", { date: m.date ? ymd(new Date(m.date)) + " " + hms(new Date(m.date)) : "?" })}`, "",
               I.t("nb.abl.info", { unit, seed: m.seed, n: rows.length }), ""];
    const head = [I.t("abl.thRemoved"), I.t("nb.abl.excerpt"), I.t("abl.thMean"), I.t("abl.thEnd"), I.t("nb.abl.run")];
    L.push(`| ${head.map(MD.cell).join(" | ")} |`, `|${head.map(() => "---").join("|")}|`);
    for (const r of rows) {
      const a = Soup.sampling.analyse(r.run);
      const removed = r.index == null ? MD.cell(I.t("abl.ref")) : MD.cellCode(r.removedText ?? r.removed ?? "");
      const out = MD.cellCode(excerpt((r.run.text || "").replace(/\s+/g, " "), ABL_EXCERPT_CHARS).text);
      L.push(`| ${removed} | ${out} | ${MD.cell(a.mean != null ? fmt(a.mean, 2) + " b" : "—")} | ${MD.cell(Soup.render.endLabel(r.run))} | ${MD.cell(r.run.id ?? "")} |`);
    }
    return L.join("\n");
  }

  function insertTemplate() { insertBlock(templateBlock()); }
  function insertRun() { if (!S.current) return msg("nb.noRun"); insertBlock(runBlock(S.current)); }
  function insertSelection() {
    const run = S.current;
    let a = S.rangeA, b = S.rangeB;
    if (a == null || b == null) { if (S.pinned == null) return msg("nb.noSel"); a = b = S.pinned; }
    if (!run) return msg("nb.noRun");
    insertBlock(selectionBlock(run, Math.min(a, b), Math.max(a, b)));
  }
  function insertAblation() { const abl = Soup.ablation.current(); if (!abl) return msg("nb.noAbl"); insertBlock(ablationBlock(abl)); }

  /* ---------- Persistance (seulement si consentie) ---------- */
  let saveTimer = null;
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(save, SAVE_DELAY_MS); }
  function save() {
    clearTimeout(saveTimer);
    if (ST.enabled()) saveOk = ST.write(ST.KEYS.notes, JSON.stringify({ current: currentId, notes }));
    renderState();
  }
  // Notes stockées reprises en mémoire (consentement donné, ou « Charger ») ; les notes déjà là sont gardées
  function mergeStored() {
    const d = ST.storedNotes();
    const known = new Set(notes.map((n) => n.id));
    const added = d.notes.filter((n) => n && typeof n.text === "string" && !known.has(n.id))
      .map((n) => ({ id: String(n.id ?? makeNote().id), created: n.created || ymd(new Date()), name: n.name || "", auto: n.auto ?? !n.name, text: n.text, dirty: !!n.dirty,
                     generated: Array.isArray(n.generated) ? n.generated.filter((h) => typeof h === "string") : [] }));
    // Une note vide, jamais touchée, laisse la place aux notes retrouvées
    if (added.length && notes.length === 1 && !notes[0].text && !notes[0].dirty) notes = [];
    notes.push(...added);
    storedLoaded = true;
    if (added.length) select(added.some((n) => n.id === d.current) ? d.current : added[0].id);
    render();
    return added.length;
  }
  const storedCount = () => ST.storedNotes().notes.length;
  const loaded = () => storedLoaded;

  // Modifications qui seraient perdues en fermant l'onglet
  const unsafe = () => notes.some((n) => n.dirty) && !(ST.enabled() && saveOk);

  function init() {
    notes = [makeNote()];
    currentId = notes[0].id;
    if (ST.enabled()) mergeStored();
    $("nb-text").value = current().text;
    $("nb-text").addEventListener("input", onInput);
    $("nb-text").addEventListener("keydown", onKeydown);
    $("nb-text").addEventListener("focus", () => { tabTrap = true; });
    document.querySelectorAll("[data-nb-mode]").forEach((b) => b.onclick = () => setMode(b.dataset.nbMode));
    $("nb-new").onclick = create;
    $("nb-rename").onclick = rename;
    $("nb-delete").onclick = remove;
    $("nb-export").onclick = exportCurrent;
    $("nb-import").onclick = () => $("nb-import-file").click();
    $("nb-import-file").addEventListener("change", (e) => { importFiles([...e.target.files]); e.target.value = ""; });
    $("nb-ins-tpl").onclick = insertTemplate;
    $("nb-ins-run").onclick = insertRun;
    $("nb-ins-sel").onclick = insertSelection;
    $("nb-ins-abl").onclick = insertAblation;
    // Fermeture de l'onglet avec des notes non exportées et non mémorisées : le navigateur demande confirmation
    window.addEventListener("beforeunload", (e) => { if (unsafe()) { e.preventDefault(); e.returnValue = ""; } });
    setMode(mode);
    render();
  }

  Soup.notebook = { init, render, renderState, refreshTools, save, mergeStored, storedCount, loaded, unsafe, exportCurrent };
})(window.Soup);
