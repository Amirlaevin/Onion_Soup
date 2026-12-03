// SPDX-License-Identifier: GPL-3.0-or-later
// Bulles d'aide : affichage au survol / focus. Les textes (HTML de confiance) sont dans i18n.js, clés help.*
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const BUBBLE_MARGIN = 8;   // px entre la bulle, son ancre et les bords de la fenêtre


  function show(el) {
    const key = "help." + el.dataset.help;
    if (!Soup.i18n.has(key)) return;
    const text = Soup.i18n.t(key);
    const bubble = $("bubble");
    bubble.innerHTML = text;
    bubble.style.display = "block";
    const r = el.getBoundingClientRect();
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    // À droite de l'ancre ; bascule à gauche ou remonte si elle déborde
    let x = r.right + BUBBLE_MARGIN, y = r.top - 4;
    if (x + bw > window.innerWidth - BUBBLE_MARGIN) x = Math.max(BUBBLE_MARGIN, r.left - bw - BUBBLE_MARGIN);
    if (y + bh > window.innerHeight - BUBBLE_MARGIN) y = window.innerHeight - bh - BUBBLE_MARGIN;
    bubble.style.left = x + "px"; bubble.style.top = y + "px";
  }
  const hide = () => { $("bubble").style.display = "none"; };

  // Délégation sur le document : couvre aussi les « ? » créés dynamiquement par params.js
  function init() {
    document.addEventListener("mouseover", (e) => { const h = e.target.closest(".help"); if (h) show(h); });
    document.addEventListener("mouseout", (e) => { if (e.target.closest(".help")) hide(); });
    document.addEventListener("focusin", (e) => { const h = e.target.closest(".help"); if (h) show(h); });
    document.addEventListener("focusout", (e) => { if (e.target.closest(".help")) hide(); });
  }

  Soup.help = { init };
})(window.Soup);
