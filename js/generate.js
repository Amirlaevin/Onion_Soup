// SPDX-License-Identifier: GPL-3.0-or-later
// Une génération : construit la requête (ou la reprend pour « Rejouer »), consomme le flux,
// alimente le run courant puis l'archive dans l'historique. `execute` est aussi utilisé par l'ablation.
"use strict";

(function (Soup) {
  const { $, joinTokens } = Soup.util;
  const S = Soup.state;

  const newSeed = () => Math.floor(Math.random() * 0xffffffff);

  // Pendant une ablation, Générer / Rejouer restent indisponibles même entre deux runs
  function setBusy(busy) {
    const locked = busy || !!S.ablation;
    $("btn-gen").disabled = locked; $("btn-replay").disabled = locked; $("btn-stop").disabled = !busy;
  }

  // Réglages pris dans le formulaire (exporté : l'ablation fige les mêmes)
  function readForm() {
    if ($("seed-random").checked) $("seed").value = newSeed();
    return {
      params: Soup.params.get(),
      seed: Number($("seed").value),
      prefill: $("prefill").value,
      opts: { post_sampling_probs: $("post-probs").checked, ignore_eos: $("ignore-eos").checked, cache_prompt: $("cache-prompt").checked },
    };
  }

  // Réglages repris du run affiché, et recopiés dans le formulaire
  function restoreFrom(run) {
    const params = { ...Soup.params.DEFAULTS, ...run.params }, opts = { ...run.opts }, prefill = run.prefill || "";
    $("raw").value = run.prompt; $("prefill").value = prefill;
    Soup.params.setAll(params);
    $("seed").value = run.seed;
    $("post-probs").checked = opts.post_sampling_probs; $("ignore-eos").checked = opts.ignore_eos; $("cache-prompt").checked = opts.cache_prompt;
    if ("chat_template_kwargs" in run) Soup.prompt.setKwargs(run.chat_template_kwargs);
    return { params, seed: run.seed, prefill, opts };
  }

  async function generate(replay = false) {
    Soup.i18n.set("gen-err", null);
    if (S.controller || S.ablation) return;
    if (S.mode === "chat" && !$("raw").value) await Soup.prompt.renderTemplate();
    if (!$("raw").value && !$("prefill").value) { Soup.i18n.set("gen-err", "err.emptyPrompt"); return; }

    const settings = (replay && S.current) ? restoreFrom(S.current) : readForm();
    // Valeur du champ au lancement : documente le run (le prompt brut, lui, fait foi)
    await execute({ prompt: $("raw").value, ...settings, chat_template_kwargs: Soup.prompt.currentKwargs() });
  }

  // Lance un run avec des réglages figés ; `extra` s'ajoute au run (étiquette d'ablation…).
  // Renvoie { run, error } : error = message si la requête a échoué (pas pour un Stop).
  async function execute(spec, extra = {}) {
    const { prompt, prefill, seed, params, opts } = spec;
    const req = { prompt: prompt + prefill, stream: true, seed, ...params, ...opts };

    const run = { id: Date.now(), time: new Date().toLocaleTimeString("fr-FR"), model: $("model").textContent,
      prompt, prefill, seed, params, opts, chat_template_kwargs: spec.chat_template_kwargs, ...extra,
      tokens: [], text: "", timings: null, stop: null, aborted: false };
    S.current = run; S.pinned = null; S.rangeA = S.rangeB = null; S.view = null;
    Soup.render.all();

    S.controller = new AbortController();
    setBusy(true);
    let error = null;
    try {
      await Soup.api.completionStream(req, S.controller.signal, (j) => {
        const probs = j.completion_probabilities;
        if (probs && probs.length) for (const e of probs) run.tokens.push(Soup.sampling.normEntry(e));
        else if (j.content) run.tokens.push(Soup.sampling.bareEntry(j.content));
        if (j.stop) { run.timings = j.timings || null; run.stop = j.stop_type || (j.stopped_eos ? "eos" : j.stopped_limit ? "limit" : "stop"); }
      }, Soup.render.streamUpdate);
    } catch (e) {
      if (e.name === "AbortError") run.aborted = true; else { error = e.message; Soup.i18n.set("gen-err", "err.raw", { msg: e.message }); }
    } finally {
      run.text = joinTokens(run.tokens);
      S.controller = null;
      setBusy(false);
      if (run.tokens.length) { S.history.unshift(run); Soup.history.save(); }
      Soup.render.finishStream(); Soup.history.render();
      Soup.ablation?.updateEstimate();   // la vitesse mesurée affine l'estimation
    }
    return { run, error };
  }

  const stop = () => S.controller?.abort();

  Soup.generate = { run: generate, execute, readForm, setBusy, stop, newSeed };
})(window.Soup);
