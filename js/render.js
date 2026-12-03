// SPDX-License-Identifier: GPL-3.0-or-later
// Rendu : sortie token par token, statistiques, graphe canvas, inspecteur.
// Pendant le flux, la sortie est complétée (seuls les nouveaux tokens sont ajoutés) et tout est
// rafraîchi au plus une fois par frame ; la reconstruction complète est réservée aux changements d'affichage.
"use strict";

(function (Soup) {
  const { $, clamp, hex, fmtP, fmtBits, looksSpecial, looksBroken, tokenLabel, tokBytes } = Soup.util;
  const { analyse, simulate, sameToken } = Soup.sampling;
  const S = Soup.state;
  const tx = Soup.i18n.t;   // « t » désigne un token dans ce fichier

  // Surlignage : opacité proportionnelle à la surprise, saturée à SURPRISE_FULL_BITS
  const SURPRISE_FULL_BITS = 12;
  const SURPRISE_MAX_ALPHA = 0.85;
  // Avertissement de l'inspecteur : masse hors top au-delà de laquelle la simulation est trompeuse
  const REST_WARN = 0.2;

  // Point de focus de l'inspecteur et du graphe : le survol prime sur l'épingle
  const focus = () => S.hovered ?? S.pinned;

  function tokenBg(t) {
    if (t.surprisal == null) return "transparent";
    return `rgba(231,102,36,${(clamp(t.surprisal / SURPRISE_FULL_BITS, 0, 1) * SURPRISE_MAX_ALPHA).toFixed(3)})`;
  }
  const hasRange = () => S.rangeA != null && S.rangeB != null;
  const inRange = (i) => hasRange() && i >= Math.min(S.rangeA, S.rangeB) && i <= Math.max(S.rangeA, S.rangeB);

  /* ---------- Sortie ---------- */
  function wsSpan(text) {
    const w = document.createElement("span"); w.className = "ws"; w.textContent = text; return w;
  }

  function flipMark() {
    const m = document.createElement("span"); m.className = "flip-mark"; m.textContent = "⟂"; m.title = tx("out.flipTitle"); return m;
  }
  function tokenSpan(t, i, showWs) {
    const sp = document.createElement("span");
    sp.className = "tk"; sp.dataset.i = i;
    if (looksBroken(t.tok, t.bytes)) { sp.classList.add("bytes"); sp.textContent = "⟨" + hex(t.bytes) + "⟩"; }
    else {
      if (looksSpecial(t.tok)) sp.classList.add("special");
      if (showWs) {
        for (const part of t.tok.split(/(\n| )/)) {
          if (part === "\n") sp.appendChild(wsSpan("↵\n"));
          else if (part === " ") sp.appendChild(wsSpan("·"));
          else if (part) sp.appendChild(document.createTextNode(part));
        }
      } else sp.textContent = t.tok;
    }
    if (t.top.length && t.rank == null) sp.classList.add("out");
    if (S.pinned === i) sp.classList.add("sel");
    if (inRange(i)) sp.classList.add("inrange");
    sp.style.background = tokenBg(t);
    return sp;
  }

  // Ce que la sortie affiche déjà : { run, n tokens, flip, options d'affichage } ; null = rien
  let shown = null;

  // Reconstruction complète
  function out(run, a) {
    const box = $("out");
    box.textContent = "";
    shown = null;
    if (!run) return;
    const showWs = $("show-ws").checked, showPrompt = $("show-prompt").checked;
    if (showPrompt) { const pe = document.createElement("span"); pe.className = "prompt-echo"; pe.textContent = run.prompt; box.appendChild(pe); }
    if (run.prefill) { const pf = document.createElement("span"); pf.className = "prefill-echo"; pf.title = tx("out.prefillTitle"); pf.textContent = run.prefill; box.appendChild(pf); }
    const frag = document.createDocumentFragment();
    run.tokens.forEach((t, i) => {
      if (a.flip === i) frag.appendChild(flipMark());
      frag.appendChild(tokenSpan(t, i, showWs));
    });
    box.appendChild(frag);
    shown = { run, n: run.tokens.length, flip: a.flip, showWs, showPrompt };
    if (S.controller) box.scrollTop = box.scrollHeight;   // suit le flux pendant la génération
  }

  // Ajoute seulement les tokens arrivés depuis le dernier affichage ; reconstruit si l'affichage a changé
  function appendOut(run, a) {
    const showWs = $("show-ws").checked, showPrompt = $("show-prompt").checked;
    if (!run || !shown || shown.run !== run || shown.showWs !== showWs || shown.showPrompt !== showPrompt
        || shown.n > run.tokens.length || (shown.flip != null && shown.flip !== a.flip)) return out(run, a);
    const box = $("out");
    // La bascule n'est connue qu'après une fenêtre de tokens : sa marque peut tomber avant un token déjà affiché
    if (shown.flip == null && a.flip != null && a.flip < shown.n) box.querySelector(`.tk[data-i="${a.flip}"]`).before(flipMark());
    const frag = document.createDocumentFragment();
    for (let i = shown.n; i < run.tokens.length; i++) {
      if (a.flip === i) frag.appendChild(flipMark());
      frag.appendChild(tokenSpan(run.tokens[i], i, showWs));
    }
    box.appendChild(frag);
    shown.n = run.tokens.length; shown.flip = a.flip;
    if (S.controller) box.scrollTop = box.scrollHeight;
  }

  /* ---------- Statistiques ---------- */
  const LONG_STAT_CHARS = 12;   // au-delà, valeur en plus petit pour tenir dans la case

  // Fin sur « limit » : dit explicitement laquelle, pour ne pas croire à un plantage.
  // Avec n_predict = −1, llama-server renvoie aussi « limit » quand le contexte est plein.
  function endLabel(run) {
    if (run.aborted) return tx("end.aborted");
    if (run.stop === "limit") {
      const n = run.params?.n_predict;
      return n != null && n < 0 ? tx("end.ctx", { n: run.tokens.length }) : tx("end.limit", { n: n ?? run.tokens.length });
    }
    return run.stop || (S.controller ? tx("end.running") : "—");
  }

  function stats(run, a) {
    const box = $("stats");
    box.textContent = "";
    if (!run) return;
    const items = [
      [a.n, tx("stat.tokens")],
      [a.mean != null ? a.mean.toFixed(2) + " b" : "—", tx("stat.mean")],
      [a.outPct != null ? (a.outPct * 100).toFixed(1) + " %" : "—", tx("stat.outTop")],
      [a.flip != null ? "#" + a.flip : tx("stat.noFlip"), tx("stat.flip")],
      [run.timings?.predicted_per_second ? run.timings.predicted_per_second.toFixed(1) : "—", tx("stat.tps")],
      [endLabel(run), tx("stat.end")],
    ];
    for (const [v, k] of items) {
      const d = document.createElement("div"); d.className = "stat";
      d.innerHTML = `<div class="v"></div><div class="k"></div>`;
      d.querySelector(".v").textContent = v; d.querySelector(".k").textContent = k;
      if (String(v).length > LONG_STAT_CHARS) d.querySelector(".v").classList.add("long");
      box.appendChild(d);
    }
  }

  /* ---------- Graphe : deux séries, un seul axe (bits) ---------- */
  const PAD = { l: 38, r: 10, t: 10, b: 24 };
  const Y_MIN_MAX = 16;      // l'axe monte au moins jusqu'à 16 bits, pour comparer les runs à l'œil
  const Y_GRID_STEP = 4;     // bits entre deux lignes de grille
  const X_LABELS = 8;        // nombre visé d'étiquettes d'abscisse (arrondies à la dizaine)
  const MIN_VIEW_SPAN = 4;   // fenêtre de zoom minimale, en tokens
  const WHEEL_ZOOM = 1.25;   // facteur de zoom par cran de molette

  // Domaine x en indices : la fenêtre de zoom, sinon tout le run
  // (au moins [0, 1], pour qu'un run d'un seul token ait une largeur)
  function domain(run) {
    if (S.view) return S.view;
    return { a: 0, b: Math.max(run ? run.tokens.length : 0, 2) - 1 };
  }
  // Pas « rond » (1, 2, 5 × 10^k) donnant au plus X_LABELS étiquettes sur la fenêtre zoomée
  function niceStep(span) {
    for (let p = 1; ; p *= 10) for (const m of [1, 2, 5]) if (span / (m * p) <= X_LABELS) return m * p;
  }

  function chart(run, a) {
    const cv = $("chart"), dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, Hh = cv.clientHeight;
    cv.width = W * dpr; cv.height = Hh * dpr;
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hh);
    // Couleurs lues dans les variables CSS : une seule source de vérité pour le thème
    const css = getComputedStyle(document.documentElement);
    const col = (v) => css.getPropertyValue(v).trim();
    const { l, r, t, b } = PAD;
    const pw = W - l - r, ph = Hh - t - b;
    const toks = run ? run.tokens : [];
    let ymax = Y_MIN_MAX;
    for (const k of toks) { if (k.surprisal != null) ymax = Math.max(ymax, k.surprisal); if (k.H != null) ymax = Math.max(ymax, k.H); }
    ymax = Math.ceil(ymax / Y_GRID_STEP) * Y_GRID_STEP;
    const d = domain(run);
    const X = (i) => l + ((i - d.a) / (d.b - d.a)) * pw;
    const Y = (v) => t + ph - (v / ymax) * ph;

    ctx.font = "11px " + col("--sans");
    ctx.fillStyle = col("--text-secondary"); ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let v = 0; v <= ymax; v += Y_GRID_STEP) {
      ctx.strokeStyle = v === 0 ? col("--axis") : col("--grid"); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(l, Math.round(Y(v)) + .5); ctx.lineTo(W - r, Math.round(Y(v)) + .5); ctx.stroke();
      ctx.fillText(v, l - 6, Y(v));
    }
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    if (toks.length > 1 && !S.view) {
      const stepX = Math.max(1, Math.ceil(toks.length / X_LABELS / 10) * 10);
      for (let i = 0; i < toks.length; i += stepX) ctx.fillText(i, X(i), t + ph + 6);
    } else if (S.view) {
      const stepX = niceStep(d.b - d.a);
      for (let i = Math.ceil(d.a / stepX) * stepX; i <= d.b; i += stepX) ctx.fillText(i, X(i), t + ph + 6);
    }
    $("btn-unzoom").hidden = !S.view;
    if (!toks.length) return;

    // Zoomé : tout ce qui suit est coupé aux bords de la zone de tracé, avec une marge
    // pour ne pas trancher les marqueurs posés au bord (elle s'arrête avant les étiquettes de l'axe)
    const CLIP_MARGIN = 5;
    ctx.save();
    if (S.view) { ctx.beginPath(); ctx.rect(l - CLIP_MARGIN, 0, pw + 2 * CLIP_MARGIN, Hh); ctx.clip(); }

    // Plage sélectionnée (fond léger)
    if (hasRange()) {
      const x0 = X(Math.min(S.rangeA, S.rangeB)), x1 = X(Math.max(S.rangeA, S.rangeB));
      ctx.fillStyle = "rgba(51,140,237,.12)"; ctx.fillRect(x0 - 2, t, Math.max(4, x1 - x0 + 4), ph);
    }
    // Seuil de pics (pointillé) et bascule
    const peak = Number($("peak-bits").value);
    ctx.setLineDash([3, 4]); ctx.strokeStyle = col("--axis"); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(l, Y(peak)); ctx.lineTo(W - r, Y(peak)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = col("--text-secondary"); ctx.textAlign = "right"; ctx.textBaseline = "bottom";
    ctx.fillText(tx("chart.peak"), W - r - 2, Y(peak) - 2);
    if (a.flip != null) {
      ctx.strokeStyle = col("--critical"); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(X(a.flip), t); ctx.lineTo(X(a.flip), t + ph); ctx.stroke();
      ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText(tx("chart.flip"), X(a.flip) + 4, t + 2);
    }
    // Une valeur absente interrompt la courbe au lieu de la relier à zéro
    const line = (key, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.beginPath(); let started = false;
      // Un point de plus de chaque côté de la fenêtre, pour que la courbe sorte du cadre
      const from = Math.max(0, Math.floor(d.a) - 1), to = Math.min(toks.length - 1, Math.ceil(d.b) + 1);
      for (let i = from; i <= to; i++) { const v = toks[i][key]; if (v == null) { started = false; continue; }
        if (!started) { ctx.moveTo(X(i), Y(v)); started = true; } else ctx.lineTo(X(i), Y(v)); }
      ctx.stroke();
    };
    line("H", col("--series-2"));
    line("surprisal", col("--series-1"));
    const sel = focus();
    if (sel != null && toks[sel]) {
      ctx.strokeStyle = col("--text-secondary"); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(sel) + .5, t); ctx.lineTo(X(sel) + .5, t + ph); ctx.stroke();
      for (const [key, c] of [["surprisal", "--series-1"], ["H", "--series-2"]]) {
        const v = toks[sel][key]; if (v == null) continue;
        ctx.fillStyle = col(c); ctx.strokeStyle = col("--surface-1"); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(X(sel), Y(v), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Position (indice fractionnaire) sous la souris dans le graphe
  function chartPos(ev) {
    const rect = $("chart").getBoundingClientRect(), d = domain(S.current);
    return d.a + ((ev.clientX - rect.left - PAD.l) / (rect.width - PAD.l - PAD.r)) * (d.b - d.a);
  }
  // Index du token sous la souris, limité à la partie visible (null si aucun run)
  function chartIndexAt(ev) {
    const run = S.current;
    if (!run || !run.tokens.length) return null;
    const d = domain(run);
    return clamp(Math.round(chartPos(ev)), Math.max(0, Math.ceil(d.a)), Math.min(run.tokens.length - 1, Math.floor(d.b)));
  }

  /* ---------- Zoom du graphe ---------- */
  // Fenêtre [a, b] ramenée dans le run, élargie au minimum autour de son centre ;
  // si elle couvre tout, retour à la vue complète
  function setView(a, b) {
    const run = S.current;
    const last = run ? run.tokens.length - 1 : 0;
    const span = Math.max(MIN_VIEW_SPAN, b - a);
    if (span >= last) { S.view = null; return; }
    const start = clamp((a + b) / 2 - span / 2, 0, last - span);
    S.view = { a: start, b: start + span };
  }
  // Molette : zoom centré sur le point sous la souris (vers le haut = rapprocher)
  function zoomAt(ev) {
    if (!S.current || !ev.deltaY) return;
    const d = domain(S.current), pos = chartPos(ev);
    const f = ev.deltaY < 0 ? 1 / WHEEL_ZOOM : WHEEL_ZOOM;
    const a = pos - (pos - d.a) * f, b = pos + (d.b - pos) * f;
    // Fenêtre minimale : on garde le point sous la souris à la même place relative
    if (b - a < MIN_VIEW_SPAN) { const k = (pos - d.a) / (d.b - d.a); return setView(pos - k * MIN_VIEW_SPAN, pos + (1 - k) * MIN_VIEW_SPAN); }
    setView(a, b);
  }
  const resetView = () => { S.view = null; };

  const TIP_FLIP_MARGIN = 200;   // px du bord droit à partir desquels l'infobulle passe à gauche du curseur
  function chartTip(ev, i) {
    const t = S.current.tokens[i], tip = $("tip");
    tip.style.display = "block"; tip.textContent = "";
    [`#${i}  ${JSON.stringify(t.tok)}`, tx("tip.surprise", { v: fmtBits(t.surprisal) }), tx("tip.entropy", { v: t.H != null ? t.H.toFixed(2) : "—" }), tx("tip.p", { v: fmtP(t.p) })]
      .forEach((s, k) => { const d = document.createElement("div"); d.textContent = s; if (k === 0) d.style.fontFamily = "var(--mono)"; tip.appendChild(d); });
    const rect = $("chart").getBoundingClientRect(), x = ev.clientX - rect.left;
    tip.style.left = (x > rect.width - TIP_FLIP_MARGIN ? x - tip.offsetWidth - 12 : x + 12) + "px"; tip.style.top = "8px";
  }
  const hideChartTip = () => { $("tip").style.display = "none"; };

  // Reflet dans le texte du token survolé dans le graphe (classe hl = posée par le graphe)
  function clearChartHighlight() {
    document.querySelectorAll("#out .tk.hl").forEach((n) => { n.classList.remove("hl"); if (Number(n.dataset.i) !== S.pinned) n.classList.remove("sel"); });
  }
  function highlightFromChart(i) {
    clearChartHighlight();
    const sp = document.querySelector(`#out .tk[data-i="${i}"]`);
    if (sp) sp.classList.add("hl", "sel");
  }

  /* ---------- Inspecteur + simulation ---------- */
  function inspect(i) {
    const box = $("inspect");
    const run = S.current;
    $("pin-state").textContent = S.pinned != null ? "📌 #" + S.pinned : "";
    if (!run || i == null || !run.tokens[i]) { box.className = "small muted"; box.textContent = tx("insp.idle"); return; }
    const t = run.tokens[i];
    box.className = ""; box.textContent = "";
    const kv = document.createElement("div"); kv.className = "kv";
    const rows = [
      ["index", "#" + i], ["token", JSON.stringify(t.tok)], ["id", t.id ?? "?"], ["bytes", hex(tokBytes(t)) || "—"],
      ["prob", fmtP(t.p)], ["rank", t.rank ?? (t.top.length ? tx("insp.outTop", { n: t.top.length }) : "—")],
      ["surprise", tx("insp.bits", { v: fmtBits(t.surprisal) })], ["entropy", t.H != null ? tx("insp.bits", { v: t.H.toFixed(2) }) : "—"],
      ["rest", t.rest != null ? fmtP(t.rest) : "—"],
    ];
    for (const [k, v] of rows) { const a = document.createElement("span"); a.textContent = tx("insp.k." + k); const b = document.createElement("span"); b.textContent = v; kv.append(a, b); }
    box.appendChild(kv);
    if (!t.top.length) return;

    // Simulation avec les curseurs actuels : n'a de sens que sur des probas brutes
    const raw = !run.opts?.post_sampling_probs;
    const P = Soup.params.get();
    const sim = raw ? simulate(t.top, P) : { kept: null };
    const afterMap = new Map();
    if (sim.kept) sim.kept.forEach((c) => afterMap.set(c.id ?? c.tok, c.q));

    const tbl = document.createElement("table");
    tbl.innerHTML = `<thead><tr><th>#</th><th>${tx("insp.th.cand")}</th><th>${tx("insp.th.raw")}</th><th>${sim.kept ? tx("insp.th.settings") : ""}</th><th style="width:34%"></th></tr></thead>`;
    const tb = document.createElement("tbody");
    const pmax = t.top[0].p || 1;
    t.top.forEach((c, k) => {
      const q = sim.kept ? (afterMap.get(c.id ?? c.tok) ?? 0) : null;
      const tr = document.createElement("tr");
      if (sameToken(c, t)) tr.className = "chosen";
      if (sim.kept && q === 0) tr.classList.add("dead");
      tr.innerHTML = `<td>${k + 1}</td><td class="tokcell"></td><td>${fmtP(c.p)}</td><td>${q == null ? "" : (q === 0 ? tx("insp.cut") : fmtP(q))}</td>
      <td><div class="bars"><div class="pbar raw"></div>${q == null ? "" : '<div class="pbar after"></div>'}</div></td>`;
      const cell = tr.querySelector(".tokcell");
      cell.textContent = tokenLabel(c.tok, c.bytes);
      cell.title = JSON.stringify(c.tok) + (c.id != null ? "  id " + c.id : "");
      tr.querySelector(".pbar.raw").style.width = (100 * c.p / pmax).toFixed(1) + "%";
      if (q != null) tr.querySelector(".pbar.after").style.width = (100 * Math.min(1, q)).toFixed(1) + "%";
      tb.appendChild(tr);
    });
    if (t.rank == null) {
      const tr = document.createElement("tr"); tr.className = "chosen";
      tr.innerHTML = `<td>—</td><td class="tokcell"></td><td>${fmtP(t.p)}</td><td></td><td class="small" style="font-family:var(--sans)">${tx("insp.chosenOut")}</td>`;
      tr.querySelector(".tokcell").textContent = tokenLabel(t.tok, t.bytes);
      tb.appendChild(tr);
    }
    tbl.appendChild(tb); box.appendChild(tbl);

    const note = document.createElement("div"); note.className = "note";
    if (!raw) note.textContent = tx("insp.postNote");
    else if (!sim.kept) note.textContent = tx("insp." + sim.reason);
    else {
      const noFilter = P.top_k === 0 && P.top_p >= 1 && P.min_p === 0;
      // Textes du dictionnaire uniquement (HTML de confiance) ; la mise en forme reprend celle de la v0.2
      note.innerHTML = `${tx("insp.legend")}<br>
      ${tx("insp.kept", { n: sim.kept.length, h: sim.H.toFixed(2) })}
      ${noFilter && t.rest > REST_WARN ? '<br><span class="warn">' + tx("insp.flat", { rest: fmtP(t.rest), n: t.top.length }) + '</span>' : ""}
      <br>${tx("insp.notSim")}`;
    }
    box.appendChild(note);
  }

  const inspectFocus = () => inspect(focus());

  /* ---------- Cadence : au plus un dessin du graphe et une image du flux par frame ---------- */
  let chartReq = 0, streamReq = 0;
  function cancelChart() { if (chartReq) { cancelAnimationFrame(chartReq); chartReq = 0; } }
  // Tous les redessins du graphe (survol, zoom, seuil, redimensionnement) passent par ici
  function redrawChart() {
    if (!chartReq) chartReq = requestAnimationFrame(() => { chartReq = 0; chart(S.current, analyse(S.current)); });
  }
  // Dessine tout de suite si un dessin est en attente (captures, tests)
  function flushChart() { if (chartReq) { cancelChart(); chart(S.current, analyse(S.current)); } }

  function streamFrame() {
    streamReq = 0;
    cancelChart();
    const a = analyse(S.current);
    appendOut(S.current, a); stats(S.current, a); chart(S.current, a); inspectFocus();
  }
  // Appelé à chaque bloc reçu : les blocs d'une même frame ne coûtent qu'une image
  function streamUpdate() { if (!streamReq) streamReq = requestAnimationFrame(streamFrame); }
  // Fin du flux : dernière image tout de suite (la sortie est déjà construite, pas de reconstruction)
  function finishStream() { if (streamReq) cancelAnimationFrame(streamReq); streamFrame(); }

  // Reconstruction complète : changement d'affichage, de sélection, de run affiché
  function all() {
    if (streamReq) { cancelAnimationFrame(streamReq); streamReq = 0; }
    const a = analyse(S.current);
    out(S.current, a); stats(S.current, a); redrawChart(); inspectFocus();
  }

  Soup.render = { all, streamUpdate, finishStream, endLabel, inspect, inspectFocus, redrawChart, flushChart, chartIndexAt, chartTip, hideChartTip,
                  highlightFromChart, clearChartHighlight, setView, zoomAt, resetView };
})(window.Soup);
