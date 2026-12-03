# Tests d'interface

Outil de développement uniquement : l'application reste une page sans dépendance, qui s'ouvre directement
dans le navigateur. Ces tests, eux, utilisent **Node ≥ 22** (pour son WebSocket natif), **Python 3**
(pour le faux serveur de `tools/`) et **LibreWolf** ou **Firefox** en mode headless, piloté par WebDriver BiDi.
Aucun paquet npm.

## Lancer

```sh
node tests/ui/run.mjs                 # toutes les suites
node tests/ui/run.mjs notebook i18n   # seulement certaines
SOUP_BROWSER=firefox node tests/ui/run.mjs
```

Le lanceur démarre le faux serveur (`tools/mock_server.py`, port 8099) s'il ne tourne pas déjà, puis le coupe à la fin.
Chaque navigateur utilise un profil jetable, effacé après usage. Code de sortie : 0 si tout passe, 1 sinon.

## Suites

| suite | ce qu'elle vérifie |
|---|---|
| `version` | `Soup.VERSION` (`js/state.js`) correspond à la dernière entrée de `CHANGELOG.md` |
| `markdown` | `tests/markdown.html` dans le navigateur : rendu exact, cas hostiles, fuzz, durées |
| `regression` | le même scénario sur la v0.2 d'origine (`legacy/`) et sur la version courante : DOM, valeurs et pixels du graphe identiques, sauf les changements voulus listés dans la suite |
| `notebook` | carnet : aperçu sûr, nom automatique, clavier réel, insertions, dialogue, export / import, persistance |
| `layout` | mise en page à 1600, 1200 et 800 px : pas de chevauchement, colonne de droite collante |
| `i18n` | anglais sans reste de français, changement de langue à chaud sans perte d'état, langue mémorisée seulement avec consentement |

Le test de version se lance aussi seul : `node tests/version.test.mjs`.
