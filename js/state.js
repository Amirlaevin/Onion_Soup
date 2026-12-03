// SPDX-License-Identifier: GPL-3.0-or-later
// Espace de noms unique et état partagé. Chargé en premier : chaque module
// s'enregistre ensuite sous window.Soup.<module> et lit/écrit Soup.state.
"use strict";

window.Soup = {
  VERSION: "0.4.0+a",    // écrite dans les notes ; doit correspondre à la dernière entrée de CHANGELOG.md (tests/version.test.mjs)
  state: {
    mode: "chat",        // onglet du prompt : "chat" (template) ou "raw" (brut seulement)
    current: null,       // run affiché (en cours ou choisi dans l'historique)
    controller: null,    // AbortController de la génération en cours ; non nul = génération active
    pinned: null,        // index du token épinglé (clic)
    hovered: null,       // index du token survolé (texte ou graphe)
    rangeA: null,        // bornes de la plage (Maj+clic), dans l'ordre de sélection
    rangeB: null,
    view: null,          // zoom du graphe : { a, b } en indices de tokens (fractionnaires), null = vue complète
    history: [],         // runs, du plus récent au plus ancien
  },
};
