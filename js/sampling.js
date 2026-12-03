// SPDX-License-Identifier: GPL-3.0-or-later
// Calculs sur les distributions : normalisation des formats de probas, entropie,
// simulation des samplers, analyse d'un run (statistiques, bascule). Aucun accès au DOM.
"use strict";

(function (Soup) {
  const { LOG2 } = Soup.util;
  const REST_EPSILON = 1e-9;   // masse hors top en dessous de laquelle on la considère nulle
  // Bascule : première fenêtre de FLIP_WINDOW tokens dont la surprise moyenne dépasse FLIP_BITS
  const FLIP_WINDOW = 8;
  const FLIP_BITS = 7;

  // Même token ? Par id quand les deux sont connus, sinon par texte
  const sameToken = (a, b) => (a.id != null && b.id != null) ? a.id === b.id : a.tok === b.tok;

  // Entrée sans probabilités (serveur sans n_probs ou événement de contenu seul)
  const bareEntry = (tok) => ({ tok, id: null, bytes: null, p: null, top: [], rank: null, H: null, surprisal: null, rest: null });

  // Ramène les trois formats de llama-server à une forme unique :
  //   récent  : logprob / top_logprobs
  //   post_sampling_probs : prob / top_probs
  //   ancien  : content / probs[{tok_str, prob}]
  function normEntry(e) {
    let tok, id = null, bytes = null, p = null, top = [];
    if (e.top_logprobs || e.logprob !== undefined) {
      tok = e.token; id = e.id ?? null; bytes = e.bytes ?? null;
      p = e.logprob !== undefined ? Math.exp(e.logprob) : null;
      top = (e.top_logprobs || []).map((t) => ({ tok: t.token, id: t.id ?? null, bytes: t.bytes ?? null, p: Math.exp(t.logprob) }));
    } else if (e.top_probs || e.prob !== undefined) {
      tok = e.token; id = e.id ?? null; bytes = e.bytes ?? null; p = e.prob ?? null;
      top = (e.top_probs || []).map((t) => ({ tok: t.token, id: t.id ?? null, bytes: t.bytes ?? null, p: t.prob }));
    } else {
      tok = e.content ?? "";
      top = (e.probs || []).map((t) => ({ tok: t.tok_str, id: null, bytes: null, p: t.prob }));
    }
    top.sort((a, b) => b.p - a.p);
    const rank = top.findIndex((t) => sameToken(t, { id, tok }));
    if (p == null && rank >= 0) p = top[rank].p;
    // Entropie : exacte sur le top-N + borne basse pour la masse restante (chaque token hors top a p ≤ p_min)
    let H = 0, mass = 0;
    for (const t of top) { if (t.p > 0) { H -= t.p * Math.log(t.p) / LOG2; mass += t.p; } }
    const rest = Math.max(0, 1 - mass);
    const pmin = top.length ? top[top.length - 1].p : 0;
    if (rest > REST_EPSILON && pmin > 0) H -= rest * Math.log(Math.min(pmin, rest)) / LOG2;
    const surprisal = p != null && p > 0 ? -Math.log(p) / LOG2 : null;
    return { tok, id, bytes, p, top, rank: rank >= 0 ? rank + 1 : null, H: top.length ? H : null, surprisal, rest };
  }

  // Effet des réglages P sur une distribution brute (top déjà trié).
  // Reproduit l'ordre par défaut de llama.cpp : top-k → top-p → min-p → température.
  // Approximation : seul le top-N est connu, la masse hors top est ignorée.
  function simulate(top, P) {
    let c = top.map((t) => ({ ...t }));
    const renorm = (arr) => { const s = arr.reduce((a, t) => a + t.p, 0) || 1; return arr.map((t) => ({ ...t, q: t.p / s })); };
    if (P.mirostat > 0) return { kept: null, reason: "mirostat" };   // il remplace les filtres : rien à simuler
    if (P.top_k > 0) c = c.slice(0, P.top_k);
    if (P.top_p < 1) {
      const r = renorm(c); let cum = 0, cut = r.length;
      for (let i = 0; i < r.length; i++) { cum += r[i].q; if (cum >= P.top_p) { cut = i + 1; break; } }
      c = c.slice(0, Math.max(1, cut));
    }
    if (P.min_p > 0 && c.length) { const pmax = c[0].p; c = c.filter((t) => t.p >= P.min_p * pmax); }
    let after;
    if (P.temperature <= 0) after = c.map((t, i) => ({ ...t, q: i === 0 ? 1 : 0 }));
    else {
      const w = c.map((t) => Math.pow(t.p, 1 / P.temperature));
      const s = w.reduce((a, b) => a + b, 0) || 1;
      after = c.map((t, i) => ({ ...t, q: w[i] / s }));
    }
    let H = 0; for (const t of after) if (t.q > 0) H -= t.q * Math.log(t.q) / LOG2;
    return { kept: after, H };
  }

  // Statistiques d'un run et position estimée de la bascule (heuristique)
  function analyse(run) {
    if (!run) return { n: 0, mean: null, outPct: null, flip: null };
    const s = run.tokens.map((t) => t.surprisal).filter((x) => x != null);
    const withTop = run.tokens.filter((t) => t.top.length);
    const out = withTop.filter((t) => t.rank == null).length;
    const mean = s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
    let flip = null;
    for (let i = 0; i + FLIP_WINDOW <= run.tokens.length; i++) {
      let sum = 0, n = 0;
      for (let k = i; k < i + FLIP_WINDOW; k++) { const v = run.tokens[k].surprisal; if (v != null) { sum += v; n++; } }
      // Fenêtre retenue si au moins la moitié des tokens ont une surprise connue
      if (n >= FLIP_WINDOW / 2 && sum / n > FLIP_BITS) {
        // La marque se pose sur le premier token surprenant de la fenêtre, pas sur son début
        flip = i;
        for (let k = i; k < i + FLIP_WINDOW; k++) { const v = run.tokens[k].surprisal; if (v != null && v > FLIP_BITS) { flip = k; break; } }
        break;
      }
    }
    return { n: run.tokens.length, mean, outPct: withTop.length ? out / withTop.length : null, flip };
  }

  Soup.sampling = { sameToken, bareEntry, normEntry, simulate, analyse };
})(window.Soup);
