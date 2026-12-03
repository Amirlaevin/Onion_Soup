// SPDX-License-Identifier: GPL-3.0-or-later
// Tests du rendu markdown du carnet (chargé par tests/markdown.html, après js/markdown.js).
// Dans un fichier à part : écrit dans la page, le cas hostile « </script> » fermerait le script.
"use strict";
const md = window.Soup.markdown;
const results = [];
const check = (group, name, ok, detail = "") => results.push({ group, name, ok: !!ok, detail });

/* ---------- 1. Cas attendus (sortie exacte) ---------- */
const CASES = [
  ["titre", "# Titre", '<h1 id="md-titre">Titre</h1>\n'],
  ["titre niveau 3 + fermeture", "### Hypothèse ###", '<h3 id="md-hypothese">Hypothèse</h3>\n'],
  ["pas un titre sans espace", "#hashtag", "<p>#hashtag</p>\n"],
  ["gras, italique, code", "**gras** et *ital* et `code`", "<p><strong>gras</strong> et <em>ital</em> et <code>code</code></p>\n"],
  ["gras+italique", "***fort***", "<p><strong><em>fort</em></strong></p>\n"],
  ["soulignés", "__gras__ _it_", "<p><strong>gras</strong> <em>it</em></p>\n"],
  ["snake_case reste du texte", "un snake_case_x ici", "<p>un snake_case_x ici</p>\n"],
  ["emphase imbriquée", "*a **b** c*", "<p><em>a <strong>b</strong> c</em></p>\n"],
  ["étoile isolée", "2 * 3 = 6", "<p>2 * 3 = 6</p>\n"],
  ["échappement \\*", "\\*pas en italique\\*", "<p>*pas en italique*</p>\n"],
  ["code avec backtick", "`` a`b ``", "<p><code>a`b</code></p>\n"],
  ["code protège l'emphase", "`*x*`", "<p><code>*x*</code></p>\n"],
  ["retour forcé", "ligne  \nsuivante", "<p>ligne<br>\nsuivante</p>\n"],
  ["paragraphes", "un\ndeux\n\ntrois", "<p>un\ndeux</p>\n<p>trois</p>\n"],
  ["bloc de code + langue", "```python\nprint('<b>')\n```", '<pre><code class="lang-python">print(&#39;&lt;b&gt;&#39;)</code></pre>\n'],
  ["bloc ~~~", "~~~\na\n~~~", "<pre><code>a</code></pre>\n"],
  ["liste à puces", "- a\n- b", "<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n"],
  ["liste numérotée (départ 3)", "3. a\n4. b", '<ol start="3">\n<li>a</li>\n<li>b</li>\n</ol>\n'],
  ["liste imbriquée", "- a\n  - b\n- c", "<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul>\n</li>\n<li>c</li>\n</ul>\n"],
  ["liste numérotée + puces", "1. un\n2. deux\n   - x", "<ol>\n<li>un</li>\n<li>deux\n<ul>\n<li>x</li>\n</ul>\n</li>\n</ol>\n"],
  ["liste aérée", "- a\n\n  suite\n- b", "<ul>\n<li><p>a</p>\n<p>suite</p>\n</li>\n<li>b</li>\n</ul>\n"],
  ["citation", "> cité\n> suite", "<blockquote>\n<p>cité\nsuite</p>\n</blockquote>\n"],
  ["citation imbriquée", "> a\n> > b", "<blockquote>\n<p>a</p>\n<blockquote>\n<p>b</p>\n</blockquote>\n</blockquote>\n"],
  ["lien http(s)", "[site](https://example.org/a?b=1&c=2)", '<p><a href="https://example.org/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">site</a></p>\n'],
  ["ancre interne", "[voir](#Hypothèse)", '<p><a href="#md-hypothese">voir</a></p>\n'],
  ["ancre vide", "[haut](#)", '<p><a href="#md-section">haut</a></p>\n'],
  ["ligne horizontale", "---", "<hr>\n"],
  ["ligne horizontale ***", "* * *", "<hr>\n"],
  ["tableau + alignements", "| a | b | c |\n|:--|--:|:-:|\n| 1 | 2 \\| 3 | x |",
    '<table>\n<thead><tr><th style="text-align:left">a</th><th style="text-align:right">b</th><th style="text-align:center">c</th></tr></thead>\n<tbody>\n<tr><td style="text-align:left">1</td><td style="text-align:right">2 | 3</td><td style="text-align:center">x</td></tr>\n</tbody>\n</table>\n'],
  ["tableau, cellule manquante", "| a | b |\n|---|---|\n| 1 |", "<table>\n<thead><tr><th>a</th><th>b</th></tr></thead>\n<tbody>\n<tr><td>1</td><td></td></tr>\n</tbody>\n</table>\n"],
  ["entité littérale", "&lt; &amp;", "<p>&amp;lt; &amp;amp;</p>\n"],
];
for (const [name, src, want] of CASES) {
  const got = md.render(src);
  check("attendu", name, got === want, got === want ? "" : `attendu ${JSON.stringify(want)}\nobtenu  ${JSON.stringify(got)}`);
}

/* ---------- Invariants de sécurité sur le DOM produit ---------- */
const TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "STRONG", "EM", "CODE", "PRE", "BLOCKQUOTE", "UL", "OL", "LI", "A", "HR", "BR", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD"]);
const ATTR_OK = {
  id: (el, v) => /^H[1-6]$/.test(el.tagName) && /^md-[\p{L}\p{N}-]+$/u.test(v),
  class: (el, v) => el.tagName === "CODE" && /^lang-[A-Za-z0-9_+.#-]+$/.test(v),
  href: (el, v) => el.tagName === "A" && (/^https?:\/\/[^\s"'<>`]+$/i.test(v) || /^#md-[\p{L}\p{N}-]+$/u.test(v)),
  target: (el, v) => el.tagName === "A" && v === "_blank",
  rel: (el, v) => el.tagName === "A" && v === "noopener noreferrer",
  start: (el, v) => el.tagName === "OL" && /^\d+$/.test(v),
  style: (el, v) => /^T[HD]$/.test(el.tagName) && /^text-align:(left|right|center)$/.test(v),
};
// Renvoie la liste des violations (vide = sûr)
function violations(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const bad = [];
  for (const el of doc.body.querySelectorAll("*")) {
    if (!TAGS.has(el.tagName)) bad.push("balise " + el.tagName);
    for (const a of el.attributes) if (!ATTR_OK[a.name] || !ATTR_OK[a.name](el, a.value)) bad.push(`attribut ${a.name}="${a.value}" sur ${el.tagName}`);
  }
  return bad;
}

/* ---------- 2. Cas hostiles ---------- */
const HOSTILE = [
  ["script", "<script>alert(1)</script>", "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>\n"],
  ["img onerror", "<img src=x onerror=alert(1)>", "<p>&lt;img src=x onerror=alert(1)&gt;</p>\n"],
  ["balise dans un titre", "# <iframe src=//x>", '<h1 id="md-iframe-src-x">&lt;iframe src=//x&gt;</h1>\n'],
  ["injection d'attribut via titre", '# a" onclick="x', '<h1 id="md-a-onclick-x">a&quot; onclick=&quot;x</h1>\n'],
  ["lien javascript:", "[x](javascript:alert(1))", "<p>[x](javascript:alert(1))</p>\n"],
  ["lien JaVaScRiPt: + espaces", "[x]( JaVaScRiPt:alert(1) )", "<p>[x]( JaVaScRiPt:alert(1) )</p>\n"],
  ["lien javascript: avec tabulation", "[x](java\tscript:alert(1))", null],
  ["lien data:", "[x](data:text/html;base64,PHNjcmlwdD4=)", "<p>[x](data:text/html;base64,PHNjcmlwdD4=)</p>\n"],
  ["lien vbscript:", "[x](vbscript:msgbox)", "<p>[x](vbscript:msgbox)</p>\n"],
  ["lien protocole relatif", "[x](//evil.example)", "<p>[x](//evil.example)</p>\n"],
  ["lien avec guillemet", '[x](https://a.b/"onmouseover=alert(1))', "<p>[x](https://a.b/&quot;onmouseover=alert(1))</p>\n"],
  ["lien avec chevron", "[x](https://a.b/<script>)", "<p>[x](https://a.b/&lt;script&gt;)</p>\n"],
  ["lien encodé", "[x](javascript&#58;alert(1))", "<p>[x](javascript&amp;#58;alert(1))</p>\n"],
  ["texte de lien HTML", "[<b>x</b>](https://a.b)", '<p><a href="https://a.b" target="_blank" rel="noopener noreferrer">&lt;b&gt;x&lt;/b&gt;</a></p>\n'],
  ["lien dans un lien", "[a [b](https://x.y) c](https://z.w)", null],
  ["ancre avec guillemet", '[x](#a"b)', '<p>[x](#a&quot;b)</p>\n'],
  ["fences imbriquées", "````md\n```\n<script>\n```\n````", '<pre><code class="lang-md">```\n&lt;script&gt;\n```</code></pre>\n'],
  ["fence non fermée", "```\n<b>\nfin", "<pre><code>&lt;b&gt;\nfin</code></pre>\n"],
  ["fence plus courte ne ferme pas", "````\n```\nx\n````", "<pre><code>```\nx</code></pre>\n"],
  ["info de fence hostile", "```\" onclick=alert(1) x\ncode\n```", "<pre><code>code</code></pre>\n"],
  ["info de fence avec chevrons", "```<img/src=x>\ncode\n```", '<pre><code class="lang-imgsrcx">code</code></pre>\n'],
  ["backticks dans l'info = code en ligne", "```a`b```", "<p><code>a`b</code></p>\n"],
  ["tableau avec HTML", "| <b>x</b> | y |\n|---|---|\n| <i>z</i> | javascript:w |", null],
  ["tokens spéciaux", "<unused63> <|im_end|> </s>", "<p>&lt;unused63&gt; &lt;|im_end|&gt; &lt;/s&gt;</p>\n"],
  ["caractères de contrôle", "a\u0000b\u0001c\u001bd", "<p>a\u0000b\u0001c\u001bd</p>\n"],
  ["octets coupés", "��漢", "<p>��漢</p>\n"],
  ["commentaire HTML", "<!-- x --><style>*{}</style>", "<p>&lt;!-- x --&gt;&lt;style&gt;*{}&lt;/style&gt;</p>\n"],
  ["svg", '<svg onload="alert(1)">', "<p>&lt;svg onload=&quot;alert(1)&quot;&gt;</p>\n"],
  ["CRLF", "a\r\n\r\nb", "<p>a</p>\n<p>b</p>\n"],
];
for (const [name, src, want] of HOSTILE) {
  const got = md.render(src);
  const bad = violations(got);
  check("hostile", name + " (invariants)", bad.length === 0, bad.join("; "));
  if (want != null) check("hostile", name + " (sortie)", got === want, got === want ? "" : `attendu ${JSON.stringify(want)}\nobtenu  ${JSON.stringify(got)}`);
  check("hostile", name + " (pas de javascript: dans un href)", !/href="\s*(javascript|data|vbscript)/i.test(got));
}

/* ---------- Helpers d'écriture (utilisés par les insertions du carnet) ---------- */
const rt = (src) => new DOMParser().parseFromString(md.render(src), "text/html");
for (const content of ["simple", "a ``` b", "````", "`x`", "fin ```"]) {
  const doc = rt(md.codeBlock(content, "text"));
  const code = doc.querySelector("pre code");
  check("helpers", "codeBlock garde le contenu : " + JSON.stringify(content), code && code.textContent === content, code ? code.textContent : "pas de <pre>");
}
for (const content of ["a`b", "`x`", "``", "{\"k\":1}"]) {
  const doc = rt("x " + md.inlineCode(content) + " y");
  const code = doc.querySelector("code");
  check("helpers", "inlineCode garde le contenu : " + JSON.stringify(content), code && code.textContent === content, code ? code.textContent : "pas de <code>");
}
{
  const doc = rt(`| a | b |\n|---|---|\n| ${md.cell("x|y\\z\nw")} | ok |`);
  const td = doc.querySelector("td");
  check("helpers", "cell garde « | », « \\ » et remplace les sauts de ligne", td && td.textContent === "x|y\\z w", td ? td.textContent : "pas de <td>");
}
for (const content of ["a|b", "a\\|b", "`x|y`", "<b>|</b>"]) {
  const doc = rt(`| a | b |\n|---|---|\n| ${md.cellCode(content)} | ok |`);
  const code = doc.querySelector("td code"), tds = doc.querySelectorAll("tbody td").length;
  check("helpers", "cellCode garde le contenu : " + JSON.stringify(content), code && code.textContent === content && tds === 2, code ? code.textContent + " / " + tds + " cellules" : "pas de <code>");
}

/* ---------- 3. Fuzz (graine fixe) et durées ---------- */
let seed = 1234567;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const PIECES = ["<", ">", "&", '"', "'", "`", "```", "~~~", "*", "**", "_", "__", "[", "]", "(", ")", "#", "# ", "> ", "- ", "1. ", "|", "---", "\n", "\n\n", "  \n", " ", "\\", "javascript:", "https://", "#x", "<script>", "onerror=", "\u0000", "�", "漢", "<|im_end|>", "a", "b c", "    "];
let fuzzBad = 0, firstBad = "";
for (let k = 0; k < 3000; k++) {
  let src = "";
  const n = 1 + Math.floor(rnd() * 40);
  for (let j = 0; j < n; j++) src += PIECES[Math.floor(rnd() * PIECES.length)];
  let html;
  try { html = md.render(src); } catch (e) { fuzzBad++; if (!firstBad) firstBad = "exception " + e.message + " sur " + JSON.stringify(src); continue; }
  const bad = violations(html);
  if (bad.length) { fuzzBad++; if (!firstBad) firstBad = JSON.stringify(src) + " → " + bad.join("; "); }
}
check("fuzz", "3000 textes de soupe aléatoire : aucune violation", fuzzBad === 0, firstBad);

const PERF = [
  ["60 000 « *a » non fermés", "*a ".repeat(20000)],
  ["20 000 « [ » non fermés", "[".repeat(20000)],
  ["80 000 backticks dépareillés", "` x ".repeat(20000)],
  ["160 000 délimiteurs mêlés", "*a [b `c _d **e ".repeat(10000)],
  ["20 000 « > » imbriqués", ">".repeat(20000) + " x"],
  ["emphases imbriquées ×5000", "*_".repeat(5000) + "x" + "_*".repeat(5000)],
  ["20 000 lignes de liste", "- x\n".repeat(20000)],
];
for (const [name, src] of PERF) {
  const t = performance.now();
  let err = "";
  try { md.render(src); } catch (e) { err = e.message; }
  const ms = performance.now() - t;
  check("durée", `${name} (< 1 s)`, !err && ms < 1000, err || ms.toFixed(0) + " ms");
}

/* ---------- Affichage ---------- */
const failed = results.filter((r) => !r.ok);
const summary = `${failed.length ? "FAIL" : "PASS"} ${results.length - failed.length}/${results.length}`;
document.title = summary;
document.getElementById("summary").textContent = summary;
const table = document.getElementById("results");
for (const r of [...failed, ...results.filter((r) => r.ok)]) {
  const tr = table.insertRow();
  tr.insertCell().textContent = r.group;
  const c = tr.insertCell(); c.textContent = r.ok ? "ok" : "ÉCHEC"; c.className = r.ok ? "ok" : "ko";
  tr.insertCell().textContent = r.name;
  tr.insertCell().textContent = r.detail;
}
window.__mdTests = { summary, failed };
