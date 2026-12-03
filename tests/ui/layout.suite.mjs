// SPDX-License-Identifier: GPL-3.0-or-later
// Mise en page aux trois largeurs : pas de chevauchement ni de débordement, colonne de droite collante
// (seulement quand elle est à droite), carnet sous le graphe sur toute la largeur de la colonne centrale.
import { launch, fileUrl, checker, show } from "./lib.mjs";

export default async function () {
  const { results, check } = checker("mise en page");
  for (const [w, h] of [[1600, 1000], [1200, 900], [800, 900]]) {
    const b = await launch({ width: w, height: h });
    try {
      await b.nav(fileUrl("index.html"));
      const r = await b.ev(`async () => {
        const cards = [...document.querySelectorAll("section.card")].filter((e) => !e.hidden && e.offsetParent !== null)
          .map((e) => ({ id: e.id || e.querySelector("h2")?.innerText.split("\\n")[0], r: e.getBoundingClientRect() }));
        const overlaps = [];
        for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
          const a = cards[i].r, c = cards[j].r;
          if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) overlaps.push(cards[i].id + " × " + cards[j].id);
        }
        const right = $("col-right"), mid = $("col-mid"), nb = $("nb-card"), chart = $("chart").closest("section");
        window.scrollTo(0, 1500); await sleep(100);
        const rightTop = Math.round(right.getBoundingClientRect().top);
        window.scrollTo(0, 0);
        return { overlaps, hOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          rightPos: getComputedStyle(right).position, rightOverflow: getComputedStyle(right).overflowY, midPos: getComputedStyle(mid).position, rightTop,
          nbBelow: nb.getBoundingClientRect().top >= chart.getBoundingClientRect().bottom, nbWidth: Math.abs(nb.getBoundingClientRect().width - mid.getBoundingClientRect().width) < 2 }; }`);
      check(`${w} px : aucun chevauchement`, r.overlaps.length === 0, r.overlaps);
      check(`${w} px : aucun débordement horizontal`, !r.hOverflow);
      check(`${w} px : colonne centrale non collante`, r.midPos === "static", r.midPos);
      check(`${w} px : carnet sous le graphe, largeur de la colonne centrale`, r.nbBelow && r.nbWidth, show(r));
      if (w > 1350) check(`${w} px : colonne de droite collante, défilement propre`, r.rightPos === "sticky" && r.rightOverflow === "auto" && r.rightTop >= 55 && r.rightTop <= 70, show(r));
      else check(`${w} px : colonne de droite en bloc normal (sous les autres)`, r.rightPos === "static", show(r));
      check(`${w} px : aucune erreur JavaScript`, b.jsErrors().length === 0, b.jsErrors());
    } finally { await b.close(); }
  }
  return results;
}
