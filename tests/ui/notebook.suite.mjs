// SPDX-License-Identifier: GPL-3.0-or-later
// Carnet : aperçu sûr, modes, nom automatique, clavier réel, insertions, dialogue intégré, export / import,
// fermeture de l'onglet, persistance sur consentement, stockage plein, langue.
import { launch, fileUrl, checker, SRV, KEY, show } from "./lib.mjs";

const URL = fileUrl("index.html");
const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
// Intercepte les téléchargements (export) : nom et contenu
const CAPTURE = `window.__dl = []; const ou = URL.createObjectURL; let lb; URL.createObjectURL = (x) => { lb = x; return ou(x); };
  const oc = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push({ name: this.download, blob: lb }); else oc.call(this); };`;
const ACTIVE = `document.querySelector(".nb-item.active")`;

export default async function () {
  const { results, check } = checker("carnet");
  const D = today();
  const b = await launch();
  try {
    await b.nav(URL);
    let r = await b.step("load", `async () => ({ name: document.querySelector(".nb-item")?.textContent, state: $("nb-state").textContent, mode: $("nb-panes").className, abl: $("nb-ins-abl").disabled, empty: getComputedStyle($("nb-preview"), "::before").content })`);
    check("note par défaut AAAA-MM-JJ-note.md", r.name === `${D}-note.md`, r.name);
    check("mode côte à côte par défaut", r.mode === "nb-panes mode-split", r.mode);
    check("indicateur : en mémoire, rien à perdre", r.state === "en mémoire seulement · tout est exporté", r.state);
    check("« Insérer le tableau d'ablation » inactif sans ablation", r.abl === true);
    check("aperçu vide signalé", r.empty === '"(note vide)"', r.empty);

    r = await b.step("hostile", `async () => { setVal($("nb-text"), "# Mon expérience\\n\\nTexte **gras** <script>window.__pwn=1</script> [x](javascript:alert(1)) <img src=x onerror=window.__pwn=2>\\n\\n| a | b |\\n|---|---|\\n| 1 | 2 |"); await sleep(300);
      const p = $("nb-preview"); return { name: ${ACTIVE}.textContent, dirty: ${ACTIVE}.classList.contains("dirty"), state: $("nb-state").textContent, h1: p.querySelector("h1")?.textContent,
        danger: p.querySelectorAll("script,img,iframe,svg").length, links: p.querySelectorAll("a").length, pwn: window.__pwn ?? null, cells: p.querySelectorAll("td").length, textShown: p.textContent.includes("<script>") }; }`);
    check("aperçu : titre et tableau rendus", r.h1 === "Mon expérience" && r.cells === 2, show(r));
    check("aperçu : aucun élément actif injecté, rien d'exécuté", r.danger === 0 && r.links === 0 && r.pwn === null, show(r));
    check("aperçu : le HTML reste visible comme texte", r.textShown);
    check("nom automatique depuis le titre écrit", r.name === `${D}-mon-experience.md`, r.name);
    check("note modifiée : marquée et « non sauvegardé »", r.dirty && r.state.startsWith("● non sauvegardé"), show(r));

    r = await b.step("modes", `async () => { const o = {}; for (const m of ["edit", "preview", "split"]) { document.querySelector('[data-nb-mode="' + m + '"]').click(); o[m] = [!!$("nb-text").offsetParent, !!$("nb-preview").offsetParent]; } return o; }`);
    check("modes édition / aperçu / côte à côte", show(r) === show({ edit: [true, false], preview: [false, true], split: [true, true] }), show(r));

    // Nom automatique : les titres insérés ne comptent pas
    r = await b.step("naming", `async () => { $("srv").value = "${SRV}"; $("btn-connect").click(); await waitFor(() => $("dot").className === "dot ok");
      document.querySelector('[data-preset="soup"]').click(); setVal($("p-n_predict"), 40); $("btn-gen").click(); await sleep(30); await genDone();
      $("nb-new").click(); $("nb-ins-tpl").click(); await sleep(50); $("nb-ins-run").click(); await sleep(50); $("nb-ins-sel").click(); await sleep(50);
      const onlyInserted = ${ACTIVE}.textContent;
      $("nb-text").setSelectionRange($("nb-text").value.length, $("nb-text").value.length); document.execCommand("insertText", false, "\\n\\n## Mes notes à moi\\n"); await sleep(50);
      const userTitle = ${ACTIVE}.textContent;
      const v = $("nb-text").value; setVal($("nb-text"), v.replace(/^## (Expérience — .*)$/m, "## $1 sur la soupe")); const edited = ${ACTIVE}.textContent;
      $("nb-new").click(); $("nb-ins-run").click(); await sleep(50); const runOnly = ${ACTIVE}.textContent;
      document.querySelector(".nb-item").click();   // la suite travaille sur la première note
      return { onlyInserted, userTitle, edited, runOnly }; }`);
    check("note faite d'insertions : nom AAAA-MM-JJ-note.md", r.onlyInserted === `${D}-note.md`, r.onlyInserted);
    check("premier titre écrit par l'utilisateur pris pour le nom", r.userTitle === `${D}-mes-notes-a-moi.md`, r.userTitle);
    check("titre inséré puis retouché : compte comme écrit", r.edited.startsWith(`${D}-experience-`) && r.edited.endsWith("-sur-la-soupe.md"), r.edited);
    check("note avec seulement un run inséré : AAAA-MM-JJ-note.md", r.runOnly === `${D}-note.md`, r.runOnly);

    // Clavier réel dans l'éditeur
    await b.ev(`async () => { setVal($("nb-text"), "ligne un\\nligne deux"); $("nb-text").focus(); $("nb-text").setSelectionRange(0, 0); }`);
    await b.press(KEY.Tab); const afterTab = await b.ev(`async () => $("nb-text").value`);
    await b.ev(`async () => $("nb-text").setSelectionRange(0, $("nb-text").value.length)`);
    await b.press(KEY.Tab); const blockTab = await b.ev(`async () => $("nb-text").value`);
    await b.press(KEY.Shift, KEY.Tab); const shiftTab = await b.ev(`async () => $("nb-text").value`);
    await b.press(KEY.Ctrl, "z"); const undo = await b.ev(`async () => $("nb-text").value`);
    await b.press(KEY.Esc); await b.press(KEY.Tab); const focus = await b.ev(`async () => document.activeElement.id`);
    check("Tab indente", afterTab === "  ligne un\nligne deux", afterTab);
    check("Tab sur une sélection indente chaque ligne", blockTab === "    ligne un\n  ligne deux", blockTab);
    check("Maj+Tab désindente", shiftTab === "  ligne un\nligne deux", shiftTab);
    check("Ctrl+Z annule l'indentation", undo === blockTab, undo);
    check("Échap puis Tab quitte l'éditeur", focus !== "nb-text", focus);

    // Insertions et contenu hostile venu d'un run
    r = await b.step("insert", `async () => { document.querySelector('#out .tk[data-i="5"]').click(); fire(document.querySelector('#out .tk[data-i="12"]'), "click", { shiftKey: true });
      setVal($("nb-text"), "avant\\napres"); $("nb-text").setSelectionRange(5, 5); setVal($("nb-excerpt"), 50); setVal($("p-top_n_sigma"), 2);
      $("btn-gen").click(); await sleep(30); await genDone(); document.querySelector('#out .tk[data-i="5"]').click(); fire(document.querySelector('#out .tk[data-i="12"]'), "click", { shiftKey: true });
      $("nb-text").setSelectionRange(5, 5); $("nb-ins-run").click(); await sleep(50); $("nb-ins-sel").click(); await sleep(300);
      const v = $("nb-text").value; return { startsAvant: v.startsWith("avant\\n\\n### Run "), endsApres: v.trimEnd().endsWith("apres"), version: v.includes("Onion_Soup : v" + Soup.VERSION), id: v.includes("id " + Soup.state.current.id),
        sigma: v.includes("| \`top_n_sigma\` | 2 |"), noXtc: !v.includes("xtc_probability"), cut: /Sortie \\(50 premiers caractères sur \\d+\\)/.test(v) && /…\\n\`\`\`/.test(v),
        sel: /\\*\\*Sélection #5–#12\\*\\* — run id \\d+ · 8 token\\(s\\) · surprise moyenne/.test(v), tables: $("nb-preview").querySelectorAll("table").length }; }`);
    check("insertion au curseur, séparée par des lignes vides", r.startsAvant && r.endsApres, show(r));
    check("bloc du run : version, id, sampler avancé actif seulement", r.version && r.id && r.sigma && r.noXtc, show(r));
    check("extrait de sortie tronqué à la longueur réglée, avec « … »", r.cut, show(r));
    check("bloc de sélection : plage, nombre de tokens, surprise moyenne", r.sel, show(r));
    r = await b.step("hostile-run", `async () => { $("tab-raw").click(); $("raw").value = "\`\`\`\\n<script>window.__pwn=3</script>\\n\`\`\`\`\\n<|im_end|> [x](javascript:alert(1))"; setVal($("p-n_predict"), 20);
      $("btn-gen").click(); await sleep(30); await genDone(); setVal($("nb-text"), ""); $("nb-ins-run").click(); await sleep(300); $("tab-chat").click();
      const pre = $("nb-preview").querySelector("pre code"); return { intact: pre?.textContent === Soup.state.current.prompt, danger: $("nb-preview").querySelectorAll("script,img,a").length, pwn: window.__pwn ?? null, fence: /^\`{5}text$/m.test($("nb-text").value) }; }`);
    check("prompt piégé : fence plus longue, contenu intact, rien d'actif", r.intact && r.fence && r.danger === 0 && r.pwn === null, show(r));
    r = await b.step("ablation", `async () => { setVal($("usr"), "la soupe rouge"); await waitFor(() => !$("btn-ablation").disabled, 5000).catch(() => {});
      setVal($("p-n_predict"), 8); const diag = { disabled: $("btn-ablation").disabled, est: $("abl-est").textContent, info: $("msg-info").textContent, chips: document.querySelectorAll("#msg-chips .mchip").length, ctrl: !!Soup.state.controller, abl: !!Soup.state.ablation };
      $("btn-ablation").click(); try { await waitFor(() => !$("dialog").hidden, 3000); } catch { return { diag }; } $("dialog-ok").click();
      await waitFor(() => $("btn-ablation-stop").hidden && $("abl-status").textContent, 30000); const enabled = !$("nb-ins-abl").disabled; setVal($("nb-text"), ""); $("nb-ins-abl").click(); await sleep(300);
      return { enabled, title: /^### Ablation — /m.test($("nb-text").value), ref: $("nb-text").value.includes("| (référence) |"), table: $("nb-preview").querySelectorAll("table").length }; }`);
    check("tableau d'ablation : bouton actif puis inséré et rendu", r.enabled && r.title && r.ref && r.table === 1, show(r));

    // Dialogue intégré : renommer, supprimer ; Échap dans le dialogue ne touche pas à la sélection
    r = await b.step("rename", `async () => { const pin = Soup.state.pinned; $("nb-rename").click(); await waitFor(() => !$("dialog").hidden); const before = $("dialog-input").value;
      $("dialog-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); const closed = $("dialog").hidden, pinKept = Soup.state.pinned === pin;
      $("nb-rename").click(); await waitFor(() => !$("dialog").hidden); $("dialog-input").value = "essai: <x>"; $("dialog-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await sleep(50);
      return { before, closed, pinKept, after: ${ACTIVE}.textContent }; }`);
    check("renommer : Échap annule sans toucher à la sélection", r.closed && r.pinKept, show(r));
    check("renommer : caractères interdits remplacés, .md ajouté", r.after === "essai- -x-.md", r.after);
    r = await b.step("delete", `async () => { $("nb-new").click(); const n1 = document.querySelectorAll(".nb-item").length; $("nb-delete").click(); await waitFor(() => !$("dialog").hidden);
      const danger = $("dialog-ok").classList.contains("danger"); $("dialog-cancel").click(); const n2 = document.querySelectorAll(".nb-item").length;
      $("nb-delete").click(); await waitFor(() => !$("dialog").hidden); $("dialog-ok").click(); await sleep(50); return { n1, n2, n3: document.querySelectorAll(".nb-item").length, danger }; }`);
    check("supprimer : confirmation intégrée, annulable", r.danger && r.n2 === r.n1 && r.n3 === r.n1 - 1, show(r));

    // Export (bouton et Ctrl+S réel), import multiple, fermeture de l'onglet
    await b.ev(`async () => { ${CAPTURE} $("nb-export").click(); $("nb-text").focus(); }`);
    await b.press(KEY.Ctrl, "s");
    r = await b.step("export", `async () => { await sleep(100); const out = []; for (const d of window.__dl) out.push({ name: d.name, type: d.blob.type });
      return { out, dirty: ${ACTIVE}.classList.contains("dirty"), others: document.querySelectorAll(".nb-item.dirty").length, state: $("nb-state").textContent }; }`);
    check("export par le bouton et par Ctrl+S", r.out.length === 2 && r.out.every((o) => o.name.endsWith(".md") && o.type.startsWith("text/markdown")), show(r));
    check("après export : la note exportée n'est plus marquée", !r.dirty, show(r));
    check("indicateur global : « non sauvegardé » tant qu'une autre note ne l'est pas", r.others > 0 ? r.state.startsWith("● non sauvegardé") : r.state === "en mémoire seulement · tout est exporté", show(r));
    r = await b.step("import", `async () => { const dt = new DataTransfer(); dt.items.add(new File(["# A\\n<b>x</b>"], "2026-01-01-a.md")); dt.items.add(new File(["# B\\r\\nligne"], "b.md"));
      $("nb-import-file").files = dt.files; $("nb-import-file").dispatchEvent(new Event("change")); await sleep(200);
      return { names: Array.from(document.querySelectorAll(".nb-item")).map((e) => e.textContent), text: $("nb-text").value, msg: $("nb-msg").textContent }; }`);
    check("import de plusieurs .md (noms gardés, fins de ligne normalisées)", r.names.includes("2026-01-01-a.md") && r.names.includes("b.md") && r.text === "# B\nligne", show(r));
    r = await b.step("beforeunload", `async () => { const fire = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
      // Tout exporter d'abord : plus rien à perdre
      ${CAPTURE} for (const item of [...document.querySelectorAll(".nb-item")]) { item.click(); $("nb-export").click(); }
      const clean = fire(); setVal($("nb-text"), $("nb-text").value + " modif"); return { clean, dirty: fire() }; }`);
    check("fermeture : pas d'avertissement quand tout est exporté, avertissement après une modification", r.clean === false && r.dirty === true, show(r));

    // Persistance sur consentement
    r = await b.step("persist-on", `async () => { $("persist").click(); await sleep(800); const d = JSON.parse(localStorage.getItem("banc-soupe-notes-v1") || "null"); return { n: d?.notes.length, state: $("nb-state").textContent, unsafe: Soup.notebook.unsafe() }; }`);
    check("consentement : notes sauvées, plus d'avertissement", r.n >= 3 && r.state === "mémorisé dans ce navigateur" && !r.unsafe, show(r));
    await b.nav(URL);
    r = await b.step("reload", `async () => ({ names: Array.from(document.querySelectorAll(".nb-item")).map((e) => e.textContent), text: $("nb-text").value })`);
    check("rechargement : notes et note courante retrouvées", r.names.includes("b.md") && r.text === "# B\nligne modif", show(r));
    check("rechargement : la règle du nom automatique est conservée", r.names.includes(`${D}-note.md`) && r.names.some((n) => n.endsWith("-sur-la-soupe.md")), show(r.names));
    r = await b.step("keep", `async () => { $("persist").click(); await waitFor(() => !$("dialog").hidden); $("dialog-cancel").click(); await sleep(100); return { keys: Object.keys(localStorage).sort(), state: $("nb-state").textContent }; }`);
    check("décocher en gardant : données laissées, rien de nouveau écrit", r.keys.includes("banc-soupe-notes-v1") && !r.keys.includes("banc-soupe-persist-v1"), show(r));
    await b.nav(URL);
    r = await b.step("leftover", `async () => { const before = { n: document.querySelectorAll(".nb-item").length, left: $("stored-left-text").textContent }; $("btn-stored-load").click(); await sleep(100); return { before, after: document.querySelectorAll(".nb-item").length }; }`);
    check("notes laissées : non lues au chargement, comptées, puis « Charger »", r.before.n === 1 && /\d+ note\(s\)/.test(r.before.left) && r.after > 1, show(r));
    r = await b.step("quota", `async () => { $("btn-stored-erase").click(); $("persist").click(); await sleep(100); const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === "banc-soupe-notes-v1") throw new DOMException("quota", "QuotaExceededError"); return orig.call(this, k, v); };
      setVal($("nb-text"), "x"); await sleep(900); const o = { state: $("nb-state").textContent, unsafe: Soup.notebook.unsafe() }; Storage.prototype.setItem = orig;
      $("persist").click(); await waitFor(() => !$("dialog").hidden); $("dialog-ok").click(); await sleep(100); o.keys = Object.keys(localStorage); return o; }`);
    check("stockage plein : signalé, avertissement de fermeture actif", r.state.startsWith("⚠") && r.unsafe, show(r));
    check("décocher en effaçant : plus rien dans le navigateur", r.keys.length === 0, show(r.keys));

    // Langue
    r = await b.step("lang", `async () => { document.querySelector('[data-lang="en"]').click(); await sleep(100); $("nb-delete").click(); await waitFor(() => !$("dialog").hidden);
      const dlg = [$("dialog-ok").textContent, $("dialog-cancel").textContent]; $("dialog-cancel").click(); setVal($("nb-text"), ""); $("nb-ins-tpl").click(); await sleep(200);
      const o = { modes: Array.from(document.querySelectorAll("[data-nb-mode]")).map((x) => x.textContent), dlg, tpl: $("nb-text").value.split("\\n").filter((l) => l.startsWith("### ")) }; document.querySelector('[data-lang="fr"]').click(); return o; }`);
    check("anglais : carnet, dialogue et modèle d'expérience traduits", show(r.modes) === show(["Edit", "Side by side", "Preview"]) && show(r.dlg) === show(["Delete", "Cancel"]) && r.tpl[0] === "### Hypothesis", show(r));

    check("aucune boîte native ouverte", b.nativePrompts() === 0, b.nativePrompts());
    check("aucune erreur JavaScript", b.jsErrors().length === 0, b.jsErrors());
    for (const [k, v] of Object.entries(b.snaps)) if (v && v.ERROR) check(`étape ${k} sans erreur`, false, v.ERROR);
  } finally { await b.close(); }
  return results;
}
