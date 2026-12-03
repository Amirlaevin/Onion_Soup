// SPDX-License-Identifier: GPL-3.0-or-later
// Langue : interface anglaise sans reste de français, changement à chaud sans perte d'état,
// langue mémorisée seulement avec le consentement.
import { launch, fileUrl, checker, SRV, show } from "./lib.mjs";

const URL = fileUrl("index.html");
// Mots qui trahissent du français dans l'interface anglaise (texte visible, titres, placeholders, aria)
const FR_SCAN = `(() => { const words = ["Générer","Rejouer","Échantillonnage","Historique","Inspecteur","Mémoriser","Utilisateur","Système","Prompt brut","Survole","bascule","surprise moyenne","hors top","Vider","Importer","Tokeniser","octets","Rendre le template","Sans template","espaces visibles","aléatoire","Tirage","seuil","Plage","Pics","Vue complète","Soupe","créatif","calme","entropie","Charger","Effacer","non connecté","échec","tout activer","inverser","par mot","Début de réponse","Carnet","Nouvelle","Renommer","Supprimer","Exporter","Insérer","Édition","Aperçu","Côte à côte","non sauvegardé","en mémoire","note vide","Annuler"];
  const texts = [document.body.innerText, document.title, ...Array.from(document.querySelectorAll("[title],[placeholder],[aria-label]")).map((e) => [e.title, e.placeholder, e.getAttribute("aria-label")].join(" ")), getComputedStyle($("nb-preview"), "::before").content].join("\\n");
  return words.filter((w) => texts.includes(w)); })()`;

export default async function () {
  const { results, check } = checker("langue");
  const b = await launch({ lang: "en-US, en" });
  try {
    await b.nav(URL);
    let r = await b.step("en", `async () => { $("nb-rename").click(); await waitFor(() => !$("dialog").hidden); const left = ${FR_SCAN}; $("dialog-cancel").click();
      return { lang: document.documentElement.lang, gen: $("btn-gen").textContent, usrIsDefault: $("usr").value === Soup.i18n.t("prompt.usrDefault"), left }; }`);
    check("navigateur en anglais : interface en anglais", r.lang === "en" && r.gen === "Generate" && r.usrIsDefault, show(r));
    check("aucun reste de français (dialogue ouvert compris)", r.left.length === 0, r.left);

    // Aller-retour EN → FR → EN avec un run affiché, une épingle, une plage, une puce retirée et une erreur en place
    r = await b.step("switch", `async () => {
      $("srv").value = "${SRV}"; $("btn-connect").click(); await waitFor(() => $("dot").className === "dot ok"); await waitFor(() => document.querySelectorAll("#msg-chips .mchip").length, 3000);
      setVal($("usr"), "my own message"); await sleep(900); document.querySelector('[data-preset="soup"]').click(); setVal($("p-n_predict"), 40); $("btn-gen").click(); await sleep(30); await genDone();
      document.querySelector('#out .tk[data-i="5"]').click(); fire(document.querySelector('#out .tk[data-i="12"]'), "click", { shiftKey: true });
      setVal($("kwargs"), "[1]"); document.querySelector("#msg-chips .mchip").click(); setVal($("nb-text"), "# Notes"); await sleep(50);
      const snap = async () => ({ out: await hash($("out").innerHTML.replace(/ title="[^"]*"/g, "")), cur: Soup.state.current.id, pin: Soup.state.pinned, range: [Soup.state.rangeA, Soup.state.rangeB], usr: $("usr").value,
        raw: await hash($("raw").value), seed: $("seed").value, temp: $("p-temperature").value, chipsOff: document.querySelectorAll("#msg-chips .mchip.off").length, nHist: Soup.state.history.length, note: $("nb-text").value });
      const before = await snap(); const errEn = $("kwargs-err").textContent;
      document.querySelector('[data-lang="fr"]').click(); await sleep(100); const mid = await snap();
      const fr = { info: $("inject-info").textContent, err: $("kwargs-err").textContent, gen: $("btn-gen").textContent, nb: $("nb-state").textContent };
      document.querySelector('[data-lang="en"]').click(); await sleep(100); const after = await snap();
      return { keptFr: JSON.stringify(before) === JSON.stringify(mid), keptBack: JSON.stringify(before) === JSON.stringify(after), errEn, fr, errBack: $("kwargs-err").textContent }; }`);
    check("changement à chaud : état intact (run, épingle, plage, puces, champs, note)", r.keptFr && r.keptBack, show(r));
    check("messages en place retraduits", r.fr.info === "plage #5–#12" && r.fr.err.startsWith("chat_template_kwargs : il faut") && r.errBack.startsWith("chat_template_kwargs: a JSON object") && r.fr.gen === "Générer", show(r));

    // Persistance de la langue : seulement avec consentement
    r = await b.step("persist-off", `async () => { document.querySelector('[data-lang="fr"]').click(); return { ls: localStorage.getItem("banc-soupe-lang-v1") }; }`);
    check("sans consentement : langue non écrite", r.ls === null, show(r));
    await b.nav(URL);
    r = await b.step("reload-off", `async () => ({ lang: document.documentElement.lang })`);
    check("sans consentement : retour à la langue du navigateur", r.lang === "en", show(r));
    r = await b.step("persist-on", `async () => { document.querySelector('[data-lang="fr"]').click(); $("persist").click(); return { ls: localStorage.getItem("banc-soupe-lang-v1") }; }`);
    check("avec consentement : langue mémorisée", r.ls === "fr", show(r));
    await b.nav(URL);
    r = await b.step("reload-on", `async () => { const o = { lang: document.documentElement.lang }; $("persist").click(); await waitFor(() => !$("dialog").hidden); $("dialog-ok").click(); await sleep(100); o.keys = Object.keys(localStorage); return o; }`);
    check("avec consentement : langue retrouvée au rechargement, puis effacée avec le reste", r.lang === "fr" && r.keys.length === 0, show(r));

    check("aucune erreur JavaScript", b.jsErrors().length === 0, b.jsErrors());
    for (const [k, v] of Object.entries(b.snaps)) if (v && v.ERROR) check(`étape ${k} sans erreur`, false, v.ERROR);
  } finally { await b.close(); }
  return results;
}
