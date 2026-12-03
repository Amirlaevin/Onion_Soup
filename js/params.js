// SPDX-License-Identifier: GPL-3.0-or-later
// Paramètres d'échantillonnage : définition, zones d'effet, presets, curseurs.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const S = Soup.state;

  // Niveau de zone : 0 calme · 1 créatif · 2 instable · 3 soupe · null = désactivé (étiquettes : i18n zone.*).
  // zone: null = paramètre sans zone (pas d'étiquette ni de dégradé).
  // Même famille de couleurs que le surlignage des tokens
  const ZONE_COLORS = ["rgba(51,140,237,.28)", "rgba(231,102,36,.35)", "rgba(231,102,36,.7)", "rgba(220,60,61,.9)"];
  const OFF_COLOR = "rgba(255,255,255,.06)";
  const GRADIENT_SAMPLES = 80;   // finesse du dégradé à paliers sur la piste

  const absZone = (v) => Math.abs(v) <= 0.5 ? 0 : Math.abs(v) <= 1 ? 1 : Math.abs(v) <= 1.5 ? 2 : 3;
  // special : valeur sentinelle avec sa propre étiquette (clé i18n), ex. n_predict = −1 → « illimité »
  const P = (name, min, max, step, def, group, zone, special = null) => ({ name, min, max, step, def, group, zone, special });

  // L'ordre de ce tableau est l'ordre d'affichage et l'ordre des clés envoyées au serveur
  const PARAMS = [
    P("temperature",        0,   5,    0.05, 0.8,  "base", (v) => v < 0.7 ? 0 : v < 1.2 ? 1 : v < 2 ? 2 : 3),
    P("top_k",              0,   1000, 1,    40,   "base", (v) => v === 0 ? 3 : v <= 20 ? 0 : v <= 100 ? 1 : v <= 400 ? 2 : 3),
    P("top_p",              0,   1,    0.01, 0.9,  "base", (v) => v >= 1 ? 3 : v < 0.8 ? 0 : v < 0.95 ? 1 : 2),
    P("min_p",              0,   1,    0.01, 0.05, "base", (v) => v >= 0.1 ? 0 : v >= 0.05 ? 1 : v >= 0.01 ? 2 : 3),
    P("typical_p",          0,   1,    0.01, 1,    "base", (v) => v >= 1 ? null : v < 0.5 ? 0 : 1),
    P("repeat_penalty",     0.5, 3,    0.01, 1,    "base", (v) => v === 1 ? null : v < 1 ? 2 : v <= 1.15 ? 0 : v <= 1.4 ? 1 : v <= 1.8 ? 2 : 3),
    P("repeat_last_n",     -1,   2048, 1,    64,   "base", null),
    P("presence_penalty",  -2,   2,    0.05, 0,    "base", (v) => v === 0 ? null : absZone(v)),
    P("frequency_penalty", -2,   2,    0.05, 0,    "base", (v) => v === 0 ? null : absZone(v)),
    P("n_predict",         -1,   32768, 1,   4096, "base", null, { value: -1, label: "zone.unlimited" }),
    P("n_probs",            0,   50,   1,    10,   "base", null),
    P("top_n_sigma",       -1,   5,    0.1,  -1,   "adv",  (v) => v < 0 ? null : v <= 1 ? 0 : v <= 2 ? 1 : v <= 3.5 ? 2 : 3),
    P("xtc_probability",    0,   1,    0.01, 0,    "adv",  (v) => v === 0 ? null : v <= 0.3 ? 1 : v <= 0.7 ? 2 : 3),
    P("xtc_threshold",      0,   0.5,  0.01, 0.1,  "adv",  null),
    P("dry_multiplier",     0,   2,    0.05, 0,    "adv",  (v) => v === 0 ? null : 0),
    P("dry_base",           1,   3,    0.05, 1.75, "adv",  null),
    P("dry_allowed_length", 1,   10,   1,    2,    "adv",  null),
    P("dynatemp_range",     0,   3,    0.05, 0,    "adv",  (v) => v === 0 ? null : v <= 0.5 ? 1 : v <= 1.5 ? 2 : 3),
    P("dynatemp_exponent",  0.1, 4,    0.05, 1,    "adv",  null),
    P("mirostat",           0,   2,    1,    0,    "adv",  (v) => v === 0 ? null : 1),
    P("mirostat_tau",       0,   15,   0.1,  5,    "adv",  (v) => v <= 3 ? 0 : v <= 6 ? 1 : v <= 9 ? 2 : 3),
    P("mirostat_eta",       0,   1,    0.01, 0.1,  "adv",  null),
  ];
  const BY_NAME = Object.fromEntries(PARAMS.map((p) => [p.name, p]));
  const DEFAULTS = Object.fromEntries(PARAMS.map((p) => [p.name, p.def]));
  const KEEP_ON_PRESET = ["n_predict", "n_probs"];   // les presets ne touchent pas à ces deux-là

  // Les presets partent des valeurs par défaut : ils remettent donc les samplers avancés à zéro
  const PRESETS = {
    creatif: { temperature: 0.8, top_k: 40, top_p: 0.9, min_p: 0.05 },
    greedy: { temperature: 0,   top_k: 1,  top_p: 1,   min_p: 0 },
    anti:   { temperature: 1.5, top_k: 0,  top_p: 1,   min_p: 0.15 },
    light:  { temperature: 1.6, top_k: 0,  top_p: 1,   min_p: 0.02 },
    soup:   { temperature: 2.5, top_k: 0,  top_p: 1,   min_p: 0 },
  };

  const zoneOf = (p, v) => p.zone ? p.zone(v) : null;

  // Dégradé à paliers : on échantillonne la fonction de zone le long de la piste
  function trackGradient(p) {
    const stops = [];
    let prev = null, prevPos = 0;
    for (let k = 0; k <= GRADIENT_SAMPLES; k++) {
      let v = p.min + (p.max - p.min) * k / GRADIENT_SAMPLES;
      v = Math.round(v / p.step) * p.step;
      const z = zoneOf(p, v);
      const c = z == null ? OFF_COLOR : ZONE_COLORS[z];
      const pos = (100 * k / GRADIENT_SAMPLES);
      if (c !== prev) {
        if (prev !== null) stops.push(`${prev} ${prevPos.toFixed(1)}%`, `${prev} ${pos.toFixed(1)}%`);
        prev = c; prevPos = pos;
      }
    }
    stops.push(`${prev} ${prevPos.toFixed(1)}%`, `${prev} 100%`);
    return `linear-gradient(90deg, ${stops.join(", ")})`;
  }

  function updateZone(name) {
    const p = BY_NAME[name];
    const v = Number($("p-" + name).value);
    const el = $("z-" + name);
    if (p.special && v === p.special.value) { el.className = "zone"; el.textContent = Soup.i18n.t(p.special.label); return; }
    const z = zoneOf(p, v);
    el.className = "zone " + (z == null ? "off" : "z" + z);
    // « off » seulement pour les paramètres qui ont des zones ; rien pour les autres
    el.textContent = z == null ? (p.zone ? Soup.i18n.t("zone.off") : "") : Soup.i18n.t("zone." + z);
  }

  function onChange(name) {
    updateZone(name);
    Soup.render.inspectFocus();   // la simulation suit les curseurs en direct
  }

  function build() {
    for (const p of PARAMS) {
      const { name, min, max, step, def } = p;
      const box = $(p.group === "base" ? "params-base" : "params-adv");
      const row = document.createElement("div");
      row.className = "param";
      row.innerHTML = `
      <span class="name"><span class="help" tabindex="0" data-help="${name}">?</span><label for="p-${name}">${name}</label></span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${def}" id="r-${name}" aria-label="${name}">
      <input type="number" min="${min}" max="${max}" step="${step}" value="${def}" id="p-${name}">
      <span class="zone" id="z-${name}"></span>`;
      box.appendChild(row);
      const r = row.querySelector("input[type=range]"), n = row.querySelector("input[type=number]");
      r.style.background = trackGradient(p);
      r.addEventListener("input", () => { n.value = r.value; onChange(name); });
      n.addEventListener("input", () => { r.value = n.value; onChange(name); });
      updateZone(name);
    }
  }

  // Ignore les clés inconnues (historique ancien ou exporté d'une autre version)
  function set(name, v) {
    if (!BY_NAME[name]) return;
    $("p-" + name).value = v; $("r-" + name).value = v; updateZone(name);
  }
  // Recharge les paramètres d'un run : ce qui manque reprend sa valeur par défaut
  function setAll(params) {
    const all = { ...DEFAULTS, ...params };
    for (const k in all) set(k, all[k]);
  }
  function get() {
    const o = {};
    for (const { name } of PARAMS) o[name] = Number($("p-" + name).value);
    return o;
  }
  function applyPreset(key) {
    const p = { ...DEFAULTS, ...PRESETS[key] };
    for (const k in p) if (!KEEP_ON_PRESET.includes(k)) set(k, p[k]);
    Soup.render.inspectFocus();
  }

  // Changement de langue : les étiquettes de zones sont recalculées
  const refreshZones = () => { for (const { name } of PARAMS) updateZone(name); };

  // Noms par groupe, dans l'ordre d'affichage (le carnet s'en sert pour son tableau de réglages)
  const NAMES = { base: PARAMS.filter((p) => p.group === "base").map((p) => p.name), adv: PARAMS.filter((p) => p.group === "adv").map((p) => p.name) };

  Soup.params = { DEFAULTS, NAMES, build, set, setAll, get, applyPreset, refreshZones };
})(window.Soup);
