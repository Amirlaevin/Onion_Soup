// SPDX-License-Identifier: GPL-3.0-or-later
// Réinjection : un fragment du run courant devient le nouveau prompt.
"use strict";

(function (Soup) {
  const { $, joinTokens, tokBytes, isUtf8Continuation, endsMidChar } = Soup.util;
  const S = Soup.state;
  const I = Soup.i18n;

  // Le fragment remplace le message utilisateur ; en mode Chat le template est re-rendu.
  // info = [clé, variables] du message de confirmation
  async function injectText(text, info) {
    if (!text) { I.set("inject-info", "inj.nothing"); return; }
    $("usr").value = text;
    Soup.msgtokens.refresh();   // nouveau message : nouveau découpage, toutes les puces actives
    if (S.mode === "chat") await Soup.prompt.renderTemplate(); else { $("raw").value = text; Soup.prompt.updateRawInfo(); }
    I.set("inject-info", ...info);
  }

  // Plage Maj+clic, ou à défaut le seul token épinglé
  function injectRange() {
    if (!S.current) return;
    if (S.rangeA == null || S.rangeB == null) {
      if (S.pinned == null) { I.set("inject-info", "inj.needPin"); return; }
      S.rangeA = S.rangeB = S.pinned;
    }
    const a = Math.min(S.rangeA, S.rangeB), b = Math.max(S.rangeA, S.rangeB);
    injectText(joinTokens(S.current.tokens.slice(a, b + 1)), ["inj.rangeDone", { a, b }]);
  }

  // Tokens au-dessus du seuil ; les tokens consécutifs forment un groupe, recollé par octets.
  // Un groupe qui coupe un caractère UTF-8 est étendu aux tokens voisins (même sous le seuil)
  // jusqu'à ce que le caractère soit entier : jamais de « � » dans le texte injecté.
  function injectPeaks() {
    if (!S.current) return;
    const toks = S.current.tokens;
    const thr = Number($("peak-bits").value);
    const ranges = [];
    toks.forEach((t, i) => {
      if (t.surprisal == null || t.surprisal < thr) return;
      const last = ranges[ranges.length - 1];
      if (last && last.b === i - 1) last.b = i; else ranges.push({ a: i, b: i });
    });
    const bytesOf = (r) => toks.slice(r.a, r.b + 1).flatMap(tokBytes);
    for (const r of ranges) {
      while (r.a > 0 && isUtf8Continuation(bytesOf(r)[0])) r.a--;               // début du caractère
      while (r.b + 1 < toks.length && endsMidChar(bytesOf(r))) r.b++;            // fin du caractère
    }
    // Deux groupes que l'extension fait se toucher ne forment plus qu'un texte continu
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r.a <= last.b + 1) { last.a = Math.min(last.a, r.a); last.b = Math.max(last.b, r.b); } else merged.push({ ...r });
    }
    const groups = merged.map((r) => toks.slice(r.a, r.b + 1));
    const text = groups.map(joinTokens).map((s) => s.trim()).filter(Boolean).join(" ");
    injectText(text, ["inj.peaksDone", { n: groups.length, thr }]);
  }

  Soup.inject = { range: injectRange, peaks: injectPeaks };
})(window.Soup);
