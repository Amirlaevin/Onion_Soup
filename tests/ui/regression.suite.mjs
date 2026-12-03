// SPDX-License-Identifier: GPL-3.0-or-later
// Non-régression : le même scénario est joué sur la v0.2 d'origine (legacy/banc-soupe.html) et sur la version
// courante, contre le faux serveur ; les instantanés (DOM, valeurs, pixels du graphe) doivent être identiques,
// à l'exception des changements voulus listés dans ALLOWED.
import { launch, fileUrl, checker, SRV, show } from "./lib.mjs";

// Écarts voulus depuis la v0.2 : étape → champs autorisés à différer (et pourquoi)
const ALLOWED = {
  "00-initial": ["params"],      // n_predict vaut 4096 par défaut (256 en v0.2)
  "09-inject-peaks": ["usr"],    // Pics → prompt ne coupe plus un caractère UTF-8 (« � » en v0.2)
};

const H = `const snapOut = () => norm($("out").innerHTML); const snapInspect = () => norm($("inspect").innerHTML) + "|" + $("pin-state").textContent;
  const snapStats = () => $("stats").innerText.replace(/\\s+/g, " "); const snapHist = () => norm($("history").innerHTML);
  const params = () => Array.from(document.querySelectorAll(".param")).map((r) => r.querySelector("input[type=number]").id + "=" + r.querySelector("input[type=number]").value + "/" + r.querySelector(".zone").textContent).join(";");`;

async function scenario(page) {
  const b = await launch();
  const S = (name, body) => b.step(name, `async () => { ${H} ${body} }`);
  try {
    await b.nav(fileUrl(page));
    await S("00-initial", `return { params: params(), inspect: snapInspect(), canvas: await hash(canvas()) };`);
    await S("01-connect", `$("srv").value = "${SRV}/"; $("btn-connect").click(); await waitFor(() => $("dot").className !== "dot"); return { model: $("model").textContent, dot: $("dot").className };`);
    await S("02-template", `$("sys").value = "Tu es un chef."; $("btn-template").click(); await waitFor(() => $("raw").value); await waitFor(() => $("raw-info").textContent, 3000); return { raw: $("raw").value };`);
    await S("03-bubble", `const h = document.querySelector('[data-help="temperature"]'); fire(h, "mouseover"); const r = $("bubble").innerHTML; fire(h, "mouseout"); return { html: r, after: $("bubble").style.display };`);
    await S("04-presets", `const o = {}; setVal($("p-n_predict"), 100); for (const k of ["ovh", "greedy", "anti", "light", "soup"]) { document.querySelector('[data-preset="' + k + '"]' + (k === "ovh" ? ',[data-preset="creatif"]' : "")).click(); o[k] = params(); } return o;`);
    await S("05-generate", `key("Enter", { ctrlKey: true }); await sleep(30); await genDone(); return { out: snapOut(), stats: snapStats(), canvas: await hash(canvas()), hist: snapHist() };`);
    await S("06-inspect", `fire(document.querySelector('#out .tk[data-i="20"]'), "mouseover"); const a = snapInspect(); setVal($("r-temperature"), 0.5); const c = snapInspect(); setVal($("p-mirostat"), 1); const d = snapInspect(); setVal($("p-mirostat"), 0); fire($("out"), "mouseleave"); return { a, c, d };`);
    await S("07-pin-range", `document.querySelector('#out .tk[data-i="5"]').click(); fire(document.querySelector('#out .tk[data-i="12"]'), "click", { shiftKey: true }); return { info: $("inject-info").textContent, inrange: document.querySelectorAll("#out .tk.inrange").length, canvas: await hash(canvas()), out: snapOut() };`);
    await S("08-inject-range", `$("btn-inject-sel").click(); await waitFor(() => $("inject-info").textContent.includes("injectée")); await sleep(300); return { usr: $("usr").value, raw: $("raw").value };`);
    await S("09-inject-peaks", `setVal($("peak-bits"), 10); const c = await hash(canvas()); $("btn-inject-peaks").click(); await waitFor(() => $("inject-info").textContent.includes("pic")); return { canvas: c, usr: $("usr").value };`);
    await S("10-escape", `key("Escape"); return { pin: $("pin-state").textContent, sel: document.querySelectorAll("#out .tk.sel").length };`);
    await S("11-replay", `const before = Array.from(document.querySelectorAll("#out .tk")).map((s) => s.textContent).join(""); $("seed").value = 7; $("btn-replay").click(); await sleep(30); await genDone(); return { same: before === Array.from(document.querySelectorAll("#out .tk")).map((s) => s.textContent).join(""), out: snapOut() };`);
    await S("12-chart", `const cv = $("chart"), r = cv.getBoundingClientRect(); fire(cv, "mousemove", { clientX: r.left + r.width * 0.6, clientY: r.top + 50 }); const t = { tip: $("tip").innerText, inspect: snapInspect(), canvas: await hash(canvas()) }; fire(cv, "mouseleave"); return t;`);
    await S("13-ws-prompt", `$("show-ws").click(); const a = snapOut(); $("show-prompt").click(); const c = snapOut(); $("show-ws").click(); $("show-prompt").click(); return { a, c };`);
    await S("14-prefill", `$("prefill").value = "Ce texte signifie :"; $("btn-gen").click(); await sleep(30); await genDone(); return { out: snapOut().slice(0, 600) };`);
    await S("15-post", `$("prefill").value = ""; $("post-probs").checked = true; $("btn-gen").click(); await sleep(30); await genDone(); fire(document.querySelector('#out .tk[data-i="2"]'), "mouseover"); const r = snapInspect(); fire($("out"), "mouseleave"); $("post-probs").checked = false; return { inspect: r };`);
    await S("16-history-click", `const items = document.querySelectorAll("#history .hist"); items[items.length - 1].click(); return { out: snapOut(), seed: $("seed").value, params: params(), stats: snapStats() };`);
    await S("17-tokenizer", `const r = {}; $("tok-in").value = "漢 <unused63> soupe"; $("btn-tokenize").click(); await waitFor(() => $("tokchips").children.length); r.tok = $("tokchips").innerText; $("hex-in").value = "⟨e6 bc⟩ 0xa2 52454d"; $("btn-hex").click(); r.hex = $("tokchips").innerText; return r;`);
    await S("18-empty", `$("raw").value = ""; $("prefill").value = ""; $("tab-raw").click(); $("btn-gen").click(); await sleep(100); const r = $("gen-err").textContent; $("tab-chat").click(); return { err: r };`);
    return { snaps: b.snaps, jsErrors: b.jsErrors() };
  } finally { await b.close(); }
}

export default async function () {
  const { results, check } = checker("non-régression v0.2");
  const legacy = await scenario("legacy/banc-soupe.html");
  const now = await scenario("index.html");
  for (const [step, a] of Object.entries(legacy.snaps)) {
    const c = now.snaps[step];
    check(`${step} : s'exécute`, !(c && c.ERROR) && !(a && a.ERROR), (c && c.ERROR) || (a && a.ERROR));
    if (!a || !c || a.ERROR || c.ERROR) continue;
    const diff = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(c[k]));
    const unexpected = diff.filter((k) => !(ALLOWED[step] || []).includes(k));
    check(`${step} : identique à la v0.2`, unexpected.length === 0, unexpected.map((k) => `${k}\n  v0.2   : ${show(a[k])}\n  actuel : ${show(c[k])}`).join("\n"));
  }
  // L'écart autorisé sur les paramètres initiaux ne doit concerner que n_predict
  const pa = legacy.snaps["00-initial"]?.params?.split(";") || [], pc = now.snaps["00-initial"]?.params?.split(";") || [];
  const changed = pa.filter((x, i) => x !== pc[i]).map((x) => x.split("=")[0]);
  check("seul n_predict change parmi les paramètres initiaux", changed.length === 1 && changed[0] === "p-n_predict", changed);
  check("aucune erreur JavaScript", now.jsErrors.length === 0 && legacy.jsErrors.length === 0, [...legacy.jsErrors, ...now.jsErrors]);
  return results;
}
