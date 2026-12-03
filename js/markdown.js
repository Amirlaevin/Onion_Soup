// SPDX-License-Identifier: GPL-3.0-or-later
// Rendu markdown minimal, écrit à la main, pour l'aperçu du carnet.
//
// Sécurité d'abord : les notes contiennent des extraits de runs, donc de la « soupe » arbitraire
// (<script>, octets, tokens spéciaux). Aucun HTML de l'utilisateur n'est jamais repris : chaque
// caractère de texte passe par esc(), et les seules balises produites sont celles écrites ici.
// Les liens n'acceptent que http(s):// et les ancres internes (#…) ; tout autre lien reste du texte.
//
// Pris en charge : titres ATX, gras, italique, code en ligne, blocs de code ``` ou ~~~ (avec langue),
// listes à puces et numérotées (imbriquées par indentation), citations, liens, ligne horizontale,
// tableaux simples. Pas de HTML brut, pas d'images, pas de références de liens.
//
// Chargé seul par tests/markdown.html : ne dépend de rien d'autre que window.Soup.
"use strict";

(function (Soup) {
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

  // Préfixe des ancres : évite qu'un titre « Out » crée un id="out" qui masquerait un élément de l'interface
  const ANCHOR_PREFIX = "md-";
  // Garde-fous de performance sur de la soupe pathologique (milliers de * [ ` non fermés) :
  const MAX_DELIM_RUN = 3;        // au-delà, une suite de * ou _ est du texte
  const DELIM_WINDOW = 4000;      // distance max entre un * / _ ouvrant et sa fermeture
  const BRACKET_WINDOW = 1000;    // longueur max du texte d'un lien
  const MAX_NEST = 16;            // citations / listes / emphases imbriquées au-delà : texte simple (pas de débordement de pile)

  function slug(text) {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "section";
  }

  /* ---------- Liens ---------- */
  // Renvoie l'URL à mettre dans href, ou null si elle est refusée
  function safeHref(url) {
    if (/^https?:\/\/[^\s<>"'`\\\u0000-\u001f\u007f]+$/i.test(url)) return url;
    const m = /^#([\p{L}\p{N}_-]*)$/u.exec(url);
    if (m) return "#" + ANCHOR_PREFIX + slug(m[1] || "section");
    return null;
  }

  /* ---------- En ligne ---------- */
  const PUNCT = /[!-/:-@[-`{-~]/;   // ponctuation ASCII échappable par « \ »
  const isSpace = (c) => c === undefined || /\s/.test(c);
  const isWordChar = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

  // Fin du texte d'un lien : le « ] » correspondant, en tenant compte des crochets imbriqués et des « \ »
  function closingBracket(s, from) {
    let depth = 0;
    const end = Math.min(s.length, from + BRACKET_WINDOW);
    for (let i = from; i < end; i++) {
      const c = s[i];
      if (c === "\\") { i++; continue; }
      if (c === "[") depth++;
      else if (c === "]") { if (depth === 0) return i; depth--; }
    }
    return -1;
  }

  // Cherche la fermeture d'un délimiteur * / _ de longueur n : même suite exacte, précédée d'un non-blanc.
  // memo[clé] = { from, upTo } : entre from et upTo, on sait déjà qu'il n'y a pas de fermeture
  // (le critère ne dépend que des voisins) ; une recherche suivante reprend directement à upTo.
  function closingDelim(s, from, ch, n, memo) {
    const key = ch + n, known = memo[key];
    const start = known && from >= known.from && from < known.upTo ? known.upTo : from;
    const end = Math.min(s.length, from + DELIM_WINDOW);
    for (let i = start; i < end; i++) {
      const c = s[i];
      if (c === "\\") { i++; continue; }
      if (c === "`") {   // un code en ligne masque ses délimiteurs
        let k = i; while (s[k] === "`") k++;
        const close = s.indexOf("`".repeat(k - i), k);
        if (close >= 0 && close < end) { i = close + (k - i) - 1; continue; }
        i = k - 1; continue;
      }
      if (c !== ch) continue;
      let k = i; while (s[k] === ch) k++;
      const run = k - i;
      if (run === n && !isSpace(s[i - 1]) && (ch !== "_" || !isWordChar(s[k]))) return i;
      i = k - 1;
    }
    memo[key] = { from, upTo: Math.max(end, known && from >= known.from ? known.upTo : 0) };
    return -1;
  }

  function inline(s, inLink = false, depth = 0) {
    let out = "";
    let i = 0;
    const delimMemo = {};
    const tickMiss = {};   // longueur de suite de backticks → position à partir de laquelle aucune fermeture n'existe
    while (i < s.length) {
      const c = s[i];

      if (c === "\\" && i + 1 < s.length && PUNCT.test(s[i + 1])) { out += esc(s[i + 1]); i += 2; continue; }

      if (c === "`") {
        let k = i; while (s[k] === "`") k++;
        const n = k - i;
        const close = tickMiss[n] != null && k >= tickMiss[n] ? -1 : s.indexOf("`".repeat(n), k);
        if (close < 0) tickMiss[n] = Math.min(tickMiss[n] ?? Infinity, k);
        // La fermeture doit avoir exactement la même longueur
        if (close >= 0 && s[close + n] !== "`") {
          let code = s.slice(k, close);
          if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1);
          out += "<code>" + esc(code) + "</code>";
          i = close + n; continue;
        }
        out += esc(s.slice(i, k)); i = k; continue;
      }

      if (c === "[" && !inLink) {
        const end = closingBracket(s, i + 1);
        if (end >= 0 && s[end + 1] === "(") {
          const close = s.indexOf(")", end + 2);
          if (close >= 0) {
            const url = s.slice(end + 2, close).trim();
            const href = safeHref(url);
            if (href) {
              const external = !href.startsWith("#");
              out += `<a href="${esc(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${inline(s.slice(i + 1, end), true)}</a>`;
              i = close + 1; continue;
            }
            // Lien refusé : on montre le texte tel qu'écrit, pour que le refus soit visible
            out += esc(s.slice(i, close + 1)); i = close + 1; continue;
          }
        }
        out += esc(c); i++; continue;
      }

      if (c === "*" || c === "_") {
        let k = i; while (s[k] === c) k++;
        const n = k - i;
        const opens = depth < MAX_NEST && n <= MAX_DELIM_RUN && !isSpace(s[k]) && (c !== "_" || !isWordChar(s[i - 1]));
        if (opens) {
          const close = closingDelim(s, k, c, n, delimMemo);
          if (close > k) {
            const inner = inline(s.slice(k, close), inLink, depth + 1);
            out += n === 1 ? `<em>${inner}</em>` : n === 2 ? `<strong>${inner}</strong>` : `<strong><em>${inner}</em></strong>`;
            i = close + n; continue;
          }
        }
        out += esc(s.slice(i, k)); i = k; continue;
      }

      // Deux espaces (ou plus) avant un saut de ligne = retour à la ligne forcé
      if (c === "\n") {
        out += s[i - 1] === " " && s[i - 2] === " " ? "<br>\n" : "\n";
        i++; continue;
      }

      out += esc(c); i++;
    }
    return out.replace(/ +<br>/g, "<br>");
  }

  /* ---------- Blocs ---------- */
  const RE = {
    fence: /^( {0,3})(`{3,}|~{3,})(.*)$/,
    heading: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*(?:[ \t]#+)?[ \t]*$/,
    hr: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/,
    quote: /^ {0,3}> ?(.*)$/,
    ul: /^( *)([-*+])[ \t]+(.*)$/,
    ol: /^( *)(\d{1,9})([.)])[ \t]+(.*)$/,
    tableSep: /^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/,
  };
  const blank = (l) => /^\s*$/.test(l);

  // Découpe une ligne de tableau en cellules ; « \| » y devient une barre littérale (aussi dans du code)
  function cells(line) {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    const out = []; let cur = "";
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
      if (s[i] === "|") { out.push(cur.trim()); cur = ""; continue; }
      cur += s[i];
    }
    out.push(cur.trim());
    return out;
  }

  // Une ligne commence-t-elle un autre bloc (ce qui interrompt un paragraphe) ?
  const startsBlock = (l) => RE.fence.test(l) || RE.heading.test(l) || RE.hr.test(l) || RE.quote.test(l)
    || RE.ul.test(l) || RE.ol.test(l);

  function blocks(lines, depth = 0) {
    // Trop profond : le reste est rendu comme un paragraphe de texte, sans chercher d'autres blocs
    if (depth > MAX_NEST) return lines.some((l) => !blank(l)) ? `<p>${esc(lines.join("\n"))}</p>\n` : "";
    let html = "";
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (blank(line)) { i++; continue; }

      // Bloc de code : se ferme sur la même suite (même caractère, au moins aussi longue), sinon court jusqu'à la fin
      let m = RE.fence.exec(line);
      if (m && !(m[2][0] === "`" && m[3].includes("`"))) {
        const fence = m[2], indent = m[1].length;
        const lang = (m[3].trim().split(/\s+/)[0] || "").replace(/[^A-Za-z0-9_+.#-]/g, "");
        const body = [];
        const close = new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`);
        i++;
        while (i < lines.length) {
          if (close.test(lines[i])) { i++; break; }
          body.push(indent ? lines[i].replace(new RegExp(`^ {0,${indent}}`), "") : lines[i]);
          i++;
        }
        html += `<pre><code${lang ? ` class="lang-${esc(lang)}"` : ""}>${esc(body.join("\n"))}</code></pre>\n`;
        continue;
      }

      m = RE.heading.exec(line);
      if (m) {
        const level = m[1].length, text = m[2] || "";
        html += `<h${level} id="${esc(ANCHOR_PREFIX + slug(text))}">${inline(text)}</h${level}>\n`;
        i++; continue;
      }

      if (RE.hr.test(line)) { html += "<hr>\n"; i++; continue; }

      if (RE.quote.test(line)) {
        const inner = [];
        while (i < lines.length && !blank(lines[i]) && (RE.quote.test(lines[i]) || inner.length)) {
          const q = RE.quote.exec(lines[i]);
          if (!q && startsBlock(lines[i])) break;
          inner.push(q ? q[1] : lines[i]);
          i++;
        }
        html += `<blockquote>\n${blocks(inner, depth + 1)}</blockquote>\n`;
        continue;
      }

      if (RE.ul.test(line) || RE.ol.test(line)) { const r = list(lines, i, depth); html += r.html; i = r.next; continue; }

      // Tableau : ligne d'en-tête avec « | », puis ligne de séparation
      if (line.includes("|") && i + 1 < lines.length && RE.tableSep.test(lines[i + 1]) && lines[i + 1].includes("-")) {
        const head = cells(line);
        const align = cells(lines[i + 1]).map((c) => c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : "");
        const cell = (tag, text, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ""}>${inline(text)}</${tag}>`;
        let t = "<table>\n<thead><tr>" + head.map((c, k) => cell("th", c, k)).join("") + "</tr></thead>\n<tbody>\n";
        i += 2;
        while (i < lines.length && !blank(lines[i]) && lines[i].includes("|")) {
          const row = cells(lines[i]);
          t += "<tr>" + head.map((_, k) => cell("td", row[k] ?? "", k)).join("") + "</tr>\n";
          i++;
        }
        html += t + "</tbody>\n</table>\n";
        continue;
      }

      // Paragraphe : jusqu'à une ligne vide ou un autre bloc
      const para = [line];
      i++;
      while (i < lines.length && !blank(lines[i]) && !startsBlock(lines[i])) { para.push(lines[i]); i++; }
      html += `<p>${inline(para.map((l) => l.replace(/^ +/, "")).join("\n"))}</p>\n`;
    }
    return html;
  }

  // Liste : un élément commence par un marqueur à l'indentation de base ; les lignes plus indentées
  // (et les lignes de continuation) lui appartiennent et sont rendues récursivement
  function list(lines, start, depth) {
    const first = RE.ul.exec(lines[start]) || RE.ol.exec(lines[start]);
    const ordered = !RE.ul.test(lines[start]);
    const baseIndent = first[1].length;
    const marker = ordered ? RE.ol : RE.ul;
    const items = [];
    let i = start, sawBlank = false;
    while (i < lines.length) {
      const l = lines[i];
      const m = marker.exec(l);
      const other = ordered ? RE.ul.exec(l) : RE.ol.exec(l);
      if (m && m[1].length === baseIndent) {
        items.push({ lines: [ordered ? m[4] : m[3]], loose: false });
        sawBlank = false; i++; continue;
      }
      if (other && other[1].length <= baseIndent) break;   // autre type de liste au même niveau
      if (blank(l)) { sawBlank = true; if (items.length) items[items.length - 1].lines.push(""); i++; continue; }
      const indent = l.match(/^ */)[0].length;
      if (indent > baseIndent) {
        items[items.length - 1].lines.push(l.slice(Math.min(indent, baseIndent + 2)));
        i++; continue;
      }
      if (!sawBlank && !startsBlock(l)) { items[items.length - 1].lines.push(l.trim()); i++; continue; }
      break;
    }
    const startAttr = ordered && Number(first[2]) !== 1 ? ` start="${Number(first[2])}"` : "";
    let html = ordered ? `<ol${startAttr}>\n` : "<ul>\n";
    for (const it of items) {
      while (it.lines.length && blank(it.lines[it.lines.length - 1])) it.lines.pop();
      // Liste serrée (pas de ligne vide dans l'élément) : son premier paragraphe n'est pas enveloppé de <p>.
      // « </p> » ne peut pas venir du texte (échappé) : la première occurrence est bien la fin du paragraphe.
      if (it.lines.some(blank)) it.loose = true;
      let body = blocks(it.lines, depth + 1);
      if (!it.loose && body.startsWith("<p>")) { const end = body.indexOf("</p>\n"); body = body.slice(3, end) + (end + 5 < body.length ? "\n" + body.slice(end + 5) : ""); }
      html += `<li>${body}</li>\n`;
    }
    html += ordered ? "</ol>\n" : "</ul>\n";
    return { html, next: i };
  }

  function render(src) {
    const text = String(src ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
    return blocks(text.split("\n"));
  }

  // Suite de backticks qui ne peut pas être fermée par le contenu (plus longue que toute suite présente)
  function fenceFor(content, min = 3) {
    let longest = 0;
    for (const m of String(content).matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
    return "`".repeat(Math.max(min, longest + 1));
  }
  // Bloc de code markdown sûr pour n'importe quel contenu
  function codeBlock(content, lang = "") {
    const f = fenceFor(content);
    return `${f}${lang}\n${content}\n${f}`;
  }
  // Code en ligne sûr pour n'importe quel contenu (espaces ajoutés si le contenu touche un backtick)
  function inlineCode(content) {
    const s = String(content).replace(/\n/g, " ");
    const f = fenceFor(s, 1);
    const pad = /^`|`$/.test(s) || /^ .* $/.test(s) ? " " : "";
    return f + pad + s + pad + f;
  }
  // Cellule de tableau en texte : pas de saut de ligne, « \ » et « | » échappés
  const cell = (s) => String(s).replace(/\r?\n/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
  // Cellule de tableau en code en ligne : seules les barres sont échappées (le code ne lit pas les « \ »)
  const cellCode = (s) => inlineCode(String(s).replace(/\r?\n/g, " ")).replace(/\|/g, "\\|");

  Soup.markdown = { render, esc, slug, safeHref, fenceFor, codeBlock, inlineCode, cell, cellCode };
})(window.Soup = window.Soup || {});
