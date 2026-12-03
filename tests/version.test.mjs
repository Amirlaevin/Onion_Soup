// SPDX-License-Identifier: GPL-3.0-or-later
// Échoue si Soup.VERSION (js/state.js) ne correspond pas à la dernière version de CHANGELOG.md.
// Usage : node tests/version.test.mjs   (code de sortie 0 = accord, 1 = désaccord ou fichier illisible)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) { console.error("ÉCHEC : " + message); process.exit(1); }

let state, changelog;
try {
  state = readFileSync(join(root, "js/state.js"), "utf8");
  changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
} catch (e) { fail(e.message); }

const code = /^\s*VERSION:\s*"([^"]+)"/m.exec(state);
if (!code) fail("VERSION introuvable dans js/state.js");
// La dernière version est la première entrée « ## vX… » du journal (le plus récent en haut)
const log = /^##\s+v(\S+)/m.exec(changelog);
if (!log) fail("aucune entrée « ## vX » dans CHANGELOG.md");

if (code[1] !== log[1]) fail(`Soup.VERSION = ${code[1]}, mais la dernière entrée de CHANGELOG.md est v${log[1]}`);
console.log(`OK : version ${code[1]} (js/state.js = CHANGELOG.md)`);
