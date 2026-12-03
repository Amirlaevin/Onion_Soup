// SPDX-License-Identifier: GPL-3.0-or-later
// Helpers sans état : DOM, formatage, octets et UTF-8.
"use strict";

(function (Soup) {
  const LOG2 = Math.log(2);
  const enc = new TextEncoder();
  // fatal: false — un token coupé au milieu d'un caractère doit s'afficher (avec �), pas lever d'erreur
  const decUtf8 = new TextDecoder("utf-8", { fatal: false });

  const $ = (id) => document.getElementById(id);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // Rend visibles les blancs et caractères de contrôle d'un token
  function visible(s) {
    if (s == null) return "∅";
    return s.replace(/\n/g, "↵").replace(/\r/g, "␍").replace(/\t/g, "⇥").replace(/ /g, "·")
            .replace(/[\u0000-\u001f]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0"));
  }
  const hex = (bytes) => (bytes || []).map((b) => b.toString(16).padStart(2, "0")).join(" ");
  const fmtP = (p) => p == null ? "?" : (p >= 0.01 ? (p * 100).toFixed(2) + " %" : p.toExponential(2));
  const fmtBits = (b) => b == null || !isFinite(b) ? "∞" : b.toFixed(2);

  // Heuristiques d'affichage : <unused63>, <|im_end|>, [INST]… / octets UTF-8 incomplets
  const looksSpecial = (s) => /^<[^<>\s]{1,40}>$|^<\|.*\|>$|^\[[A-Z_\/]{2,20}\]$/.test(s || "");
  const looksBroken = (s, bytes) => (s === "" && bytes && bytes.length) || /�/.test(s || "");
  // Libellé d'un candidat : octets en hex s'il ne forme pas du texte valide
  const tokenLabel = (tok, bytes) => looksBroken(tok, bytes) ? "⟨" + hex(bytes) + "⟩" : visible(tok);

  // Octets d'un token : ceux renvoyés par le serveur si dispo, sinon l'encodage UTF-8 du texte
  const tokBytes = (t) => (t.bytes && t.bytes.length) ? t.bytes : Array.from(enc.encode(t.tok || ""));
  // Recolle une suite de tokens en texte en passant par les octets (répare l'UTF-8 coupé en morceaux)
  const joinTokens = (toks) => decUtf8.decode(new Uint8Array(toks.flatMap(tokBytes)));

  // Octet de continuation UTF-8 (10xxxxxx) : ne peut pas commencer un caractère
  const isUtf8Continuation = (b) => b !== undefined && (b & 0xc0) === 0x80;
  // Longueur annoncée par un octet de tête (0 = octet qui ne peut pas commencer un caractère)
  const utf8SeqLen = (b) => b < 0x80 ? 1 : (b & 0xe0) === 0xc0 ? 2 : (b & 0xf0) === 0xe0 ? 3 : (b & 0xf8) === 0xf0 ? 4 : 0;
  // Vrai si les octets s'arrêtent au milieu d'un caractère (tête présente, suite incomplète)
  function endsMidChar(bytes) {
    for (let k = 1; k <= Math.min(4, bytes.length); k++) {
      const b = bytes[bytes.length - k];
      if (!isUtf8Continuation(b)) return utf8SeqLen(b) > k;
    }
    return false;
  }

  Soup.util = { LOG2, decUtf8, $, clamp, visible, hex, fmtP, fmtBits,
                looksSpecial, looksBroken, tokenLabel, tokBytes, joinTokens,
                isUtf8Continuation, endsMidChar };
})(window.Soup);
