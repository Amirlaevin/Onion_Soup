// SPDX-License-Identifier: GPL-3.0-or-later
// Lance tests/markdown.html dans le navigateur et reprend son verdict
import { launch, fileUrl, checker, sleep } from "./lib.mjs";

export default async function () {
  const { results, check } = checker("markdown");
  const b = await launch();
  try {
    await b.nav(fileUrl("tests/markdown.html"));
    await sleep(1500);
    const r = await b.ev(`async () => window.__mdTests`);
    check("la page de tests s'exécute", r, "pas de résultats (erreur dans la page ?)");
    if (r) {
      check(`tous les tests passent (${r.summary})`, r.failed.length === 0, r.failed.map((f) => `${f.group} | ${f.name} : ${f.detail}`).join("\n"));
    }
    check("aucune erreur JavaScript", b.jsErrors().length === 0, b.jsErrors());
  } finally { await b.close(); }
  return results;
}
