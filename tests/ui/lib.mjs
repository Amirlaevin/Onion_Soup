// SPDX-License-Identifier: GPL-3.0-or-later
// Outils communs des tests d'interface : pilote d'un Firefox / LibreWolf headless par WebDriver BiDi
// (WebSocket natif de Node ≥ 22, aucune dépendance) et petites assertions.
// Outil de développement uniquement : l'application elle-même ne dépend ni de Node ni de ce dossier.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const fileUrl = (rel) => pathToFileURL(join(ROOT, rel)).href;
export const MOCK_PORT = 8099;
export const SRV = `http://127.0.0.1:${MOCK_PORT}`;
// Navigateur : LibreWolf par défaut, ou tout Firefox récent (SOUP_BROWSER=firefox)
export const BROWSER = process.env.SOUP_BROWSER || "librewolf";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fonctions disponibles dans chaque évaluation côté page
const PRELUDE = `
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (f, ms = 8000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error("délai dépassé : " + f); await sleep(20); } };
const norm = (s) => (s || "").replace(/\\d{1,2}:\\d{2}:\\d{2}/g, "HH:MM:SS").replace(/\\s+/g, " ");
const fire = (el, type, init = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, ...init }));
const key = (k, init = {}, target = document) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
const genDone = () => waitFor(() => !$("btn-gen").disabled && $("btn-stop").disabled, 60000);
const canvas = () => { window.Soup?.render?.flushChart?.(); return $("chart").toDataURL(); };
const hash = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
`;

let nextPort = 9400 + Math.floor(Math.random() * 400);

// Profil jetable : l'anti-empreinte de LibreWolf brouille la lecture du canvas, on la coupe pour les comparaisons
export async function launch({ lang = "fr-FR, fr", prefs = {}, width = 1600, height = 1000 } = {}) {
  const port = nextPort++;
  const profile = mkdtempSync(join(tmpdir(), "soup-ui-"));
  const all = {
    "browser.shell.checkDefaultBrowser": false, "datareporting.policy.dataSubmissionEnabled": false,
    "privacy.resistFingerprinting": false, "privacy.fingerprintingProtection": false, "webgl.disabled": false,
    "intl.accept_languages": lang, ...prefs,
  };
  writeFileSync(join(profile, "user.js"), Object.entries(all).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n") + "\n");
  const proc = spawn(BROWSER, ["--headless", "--no-remote", "--profile", profile, `--remote-debugging-port=${port}`, "about:blank"], { stdio: ["ignore", "ignore", "ignore"] });
  let ws;
  for (let k = 0; k < 60 && !ws; k++) {
    try { const w = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((res, rej) => { w.onopen = res; w.onerror = rej; }); ws = w; }
    catch { await sleep(500); }
  }
  if (!ws) { proc.kill(); rmSync(profile, { recursive: true, force: true }); throw new Error(`${BROWSER} : WebDriver BiDi injoignable`); }
  let nextId = 1; const pending = new Map(); const logs = []; const events = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.type === "error" ? rej(new Error(d.error + ": " + d.message)) : res(d.result); }
    else if (d.method === "log.entryAdded") logs.push(d.params);
    else if (d.method) events.push(d);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = nextId++; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  await send("session.new", { capabilities: {} });
  await send("session.subscribe", { events: ["log.entryAdded", "browsingContext.userPromptOpened"] });
  const ctx = (await send("browsingContext.getTree", {})).contexts[0].context;
  await send("browsingContext.setViewport", { context: ctx, viewport: { width, height } });
  const nav = async (url) => { await send("browsingContext.navigate", { context: ctx, url, wait: "complete" }); await sleep(300); };
  async function ev(fnSrc) {
    const r = await send("script.evaluate", { expression: `(async () => { ${PRELUDE}; return JSON.stringify(await (${fnSrc})()); })()`, target: { context: ctx }, awaitPromise: true });
    if (r.type === "exception") throw new Error("page : " + JSON.stringify(r.exceptionDetails.text));
    return JSON.parse(r.result.value ?? "null");
  }
  // Étape nommée : l'erreur est capturée ({ ERROR }) au lieu d'interrompre la suite
  const snaps = {};
  async function step(name, fnSrc) {
    try { snaps[name] = await ev(fnSrc); } catch (e) { snaps[name] = { ERROR: String(e.message) }; }
    return snaps[name];
  }
  const act = (actions) => send("input.performActions", { context: ctx, actions });
  // Appui de touches réel ; touches spéciales WebDriver : KEY.Tab, KEY.Shift…
  const press = (...keys) => act([{ type: "key", id: "kb", actions: [...keys.map((v) => ({ type: "keyDown", value: v })), ...[...keys].reverse().map((v) => ({ type: "keyUp", value: v }))] }]);
  async function shot(file) { const r = await send("browsingContext.captureScreenshot", { context: ctx }); writeFileSync(file, Buffer.from(r.data, "base64")); }
  // Erreurs JavaScript (la connexion automatique à 127.0.0.1:8080 au chargement échoue sans serveur : ignorée)
  const jsErrors = () => logs.filter((l) => l.level === "error" || l.type === "javascript").map((l) => l.text).filter((t) => !t.includes("127.0.0.1:8080"));
  const nativePrompts = () => events.filter((e) => e.method === "browsingContext.userPromptOpened").length;
  async function close() {
    try { await send("session.end", {}); } catch { /* déjà fermé */ }
    ws.close(); proc.kill(); await sleep(400);
    rmSync(profile, { recursive: true, force: true });
  }
  return { send, ctx, nav, ev, step, snaps, act, press, shot, logs, events, jsErrors, nativePrompts, close };
}

export const KEY = { Tab: "", Shift: "", Esc: "", Ctrl: "", Enter: "" };

// Collecte d'assertions d'une suite
export function checker(suite) {
  const results = [];
  const check = (name, ok, detail = "") => { results.push({ suite, name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 400) }); };
  return { results, check };
}
// Détail lisible d'une valeur pour un message d'échec
export const show = (v) => JSON.stringify(v)?.slice(0, 300);
