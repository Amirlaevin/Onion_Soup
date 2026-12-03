// SPDX-License-Identifier: GPL-3.0-or-later
// Outils du panneau « Tokenizer & octets » : tokeniser, détokeniser, décoder de l'hex.
"use strict";

(function (Soup) {
  const { $, decUtf8, hex, visible } = Soup.util;
  const I = Soup.i18n;

  function reset() { I.set("tok-err", null); $("tokchips").textContent = ""; }

  // small : un id (nombre) ou un libellé traduisible [clé, variables]
  function chip(text, small) {
    const c = document.createElement("span"); c.className = "tchip"; c.textContent = text;
    if (small != null) {
      const s = document.createElement("small");
      if (Array.isArray(small)) I.set(s, ...small); else s.textContent = small;
      c.appendChild(s);
    }
    $("tokchips").appendChild(c);
  }

  async function tokenize() {
    reset();
    try {
      const j = await Soup.api.tokenize({ content: $("tok-in").value, add_special: false, parse_special: $("tok-special").checked, with_pieces: true });
      for (const t of j.tokens) {
        // Sans with_pieces : simples ids. Avec : la pièce est une chaîne, ou un tableau d'octets
        // quand elle n'est pas de l'UTF-8 valide à elle seule.
        const id = typeof t === "number" ? t : t.id;
        const piece = typeof t === "number" ? "" : (Array.isArray(t.piece) ? "⟨" + hex(t.piece) + "⟩" : visible(t.piece));
        chip(piece, id);
      }
    } catch (e) { I.set("tok-err", "err.tokenize", { msg: e.message }); }
  }

  // Un appel par id : on veut la pièce de chaque token séparément, pas le texte recollé
  async function detokenize() {
    reset();
    const parts = $("detok-in").value.split(/[\s,;]+/).filter(Boolean);
    const ids = parts.map(Number).filter(Number.isInteger);
    if (ids.length !== parts.length) I.set("tok-err", "tok.notDecimal");
    try {
      for (const id of ids) {
        const j = await Soup.api.detokenize([id]);
        chip(visible(j.content), id);
      }
    } catch (e) { I.set("tok-err", "err.detokenize", { msg: e.message }); }
  }

  // Décode des octets hexadécimaux en UTF-8 (fonctionne hors ligne, sans le serveur)
  function hexToText() {
    reset();
    // Accepte aussi ce que l'interface affiche (⟨e6 bc⟩) et les préfixes 0x
    const clean = $("hex-in").value.replace(/0x/gi, "").replace(/[⟨⟩<>,;]/g, " ").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    const bytes = [];
    for (const p of parts) {
      if (!/^[0-9a-f]+$/i.test(p)) { I.set("tok-err", "tok.notHex", { p }); return; }
      // Accepte « 52 45 4d » comme « 52454d »
      for (let k = 0; k < p.length; k += 2) bytes.push(parseInt(p.slice(k, k + 2).padStart(2, "0"), 16));
    }
    const text = decUtf8.decode(new Uint8Array(bytes));
    chip(visible(text), ["tok.nBytes", { n: bytes.length }]);
    // Lecture octet par octet en ASCII, utile quand l'UTF-8 n'a pas de sens
    chip(bytes.map((b) => (b >= 0x20 && b < 0x7f) ? String.fromCharCode(b) : "·").join(""), ["tok.ascii"]);
  }

  Soup.tokenizer = { tokenize, detokenize, hexToText };
})(window.Soup);
