// SPDX-License-Identifier: GPL-3.0-or-later
// Lance les tests d'interface : démarre le faux serveur si besoin, exécute les suites, résume, code de sortie.
// Usage : node tests/ui/run.mjs [suite…]     (suites : version markdown regression notebook layout i18n)
import { spawn, execFileSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, MOCK_PORT, SRV, sleep } from "./lib.mjs";

const SUITES = ["version", "markdown", "regression", "notebook", "layout", "i18n"];
const wanted = process.argv.slice(2);
const unknown = wanted.filter((s) => !SUITES.includes(s));
if (unknown.length) { console.error(`Suite inconnue : ${unknown.join(", ")} (disponibles : ${SUITES.join(", ")})`); process.exit(2); }
const run = wanted.length ? wanted : SUITES;

// Faux serveur : réutilisé s'il tourne déjà sur le port, sinon démarré pour la durée des tests
async function mockUp() {
  try { const r = await fetch(SRV + "/props"); const j = await r.json(); return String(j.model_path).includes("mock-soupe") ? "réutilisé" : null; }
  catch { return false; }
}
let mock = null;
const state = await mockUp();
if (state === null) { console.error(`Le port ${MOCK_PORT} est occupé par autre chose que le faux serveur : arrêtez-le ou libérez le port.`); process.exit(2); }
if (state === false) {
  mock = spawn("python3", ["-I", join(ROOT, "tools/mock_server.py"), "--port", String(MOCK_PORT), "--delay", "0.003"], { stdio: "ignore" });
  for (let k = 0; k < 40 && !(await mockUp()); k++) await sleep(250);
  if (!(await mockUp())) { mock.kill(); console.error("Le faux serveur n'a pas démarré (python3 disponible ?)."); process.exit(2); }
}

const all = [];
try {
  for (const name of run) {
    const t0 = Date.now();
    let res;
    if (name === "version") {
      try { execFileSync(process.execPath, [join(ROOT, "tests/version.test.mjs")], { stdio: "pipe" }); res = [{ suite: "version", name: "Soup.VERSION = dernière entrée de CHANGELOG.md", ok: true, detail: "" }]; }
      catch (e) { res = [{ suite: "version", name: "Soup.VERSION = dernière entrée de CHANGELOG.md", ok: false, detail: String(e.stderr || e.message).trim() }]; }
    } else {
      try { res = await (await import(`./${name}.suite.mjs`)).default(); }
      catch (e) { res = [{ suite: name, name: "la suite s'exécute", ok: false, detail: e.stack || e.message }]; }
    }
    const bad = res.filter((r) => !r.ok);
    console.log(`${bad.length ? "ÉCHEC" : "ok   "}  ${name.padEnd(11)} ${res.length - bad.length}/${res.length}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    for (const r of bad) console.log(`         ✗ ${r.name}\n           ${r.detail.replace(/\n/g, "\n           ")}`);
    all.push(...res);
  }
} finally { if (mock) mock.kill(); }

const failed = all.filter((r) => !r.ok).length;
console.log(`\n${failed ? "ÉCHEC" : "PASS"} : ${all.length - failed}/${all.length}`);
process.exit(failed ? 1 : 0);
