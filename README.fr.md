# 🧅 Onion_Soup

*Français · [English](README.md)*

Une page web pour observer ce que produit un modèle de langage quand on pousse
son échantillonnage à fond : la « soupe de tokens ». On y voit la probabilité de
chaque token, et on peut renvoyer des morceaux de la sortie comme nouveau prompt.

## Utilisation

1. Lancer llama-server (llama.cpp ou un fork), par exemple :

   ```sh
   llama-server -m mon-modele.gguf --port 8080 -c 8192
   ```

2. Ouvrir `index.html` dans le navigateur (double-clic, pas besoin de serveur web). Testé sous Firefox / LibreWolf.
3. Vérifier l'adresse en haut (`http://127.0.0.1:8080`), cliquer sur **Connecter**, puis **Générer**.

## À l'écran

- **À gauche** : le prompt, le template de chat et les curseurs d'échantillonnage, avec leurs presets (de « Greedy » à « Soupe »). Sous le message, ses tokens : un clic en retire un du prompt, et **Ablation** relance une génération par token (ou par mot) retiré pour comparer les sorties.
- **Au centre** : le texte généré. Chaque token est coloré selon sa surprise, et une marque ⟂ signale le moment où le texte bascule en soupe. En dessous, un graphe montre la surprise et l'entropie token par token. On peut glisser sur le graphe pour zoomer sur une plage (molette : zoom, double-clic : vue complète).
- **Sous le graphe** : le carnet, pour prendre des notes en markdown pendant les expériences et y insérer le run affiché, une sélection ou un tableau d'ablation. On exporte chaque note en `.md` (Ctrl+S).
- **À droite** : l'inspecteur (les candidats du token survolé et l'effet des curseurs), l'historique des runs et un outil pour découper du texte en tokens.

Les « ? » ouvrent une bulle d'aide sur chaque réglage. L'interface est en français ou en anglais (boutons FR / EN en haut à droite).

Par défaut, rien n'est enregistré dans le navigateur : l'historique disparaît à la fermeture de l'onglet.
Cocher « Mémoriser dans ce navigateur » le conserve d'une session à l'autre. Pour garder un run à coup sûr,
utiliser **Export** (fichier JSON), qu'on recharge ensuite avec **Importer**.

## Usage responsable

Onion_Soup sert à comprendre comment un modèle se comporte aux limites de son échantillonnage. Quelques règles :

- N'explorer que des modèles qu'on contrôle (en local) ou qu'on a explicitement le droit de tester.
- Pour montrer qu'une protection peut être contournée, viser une cible inoffensive, par exemple un « canari »
  (un mot ou une phrase convenus que le modèle n'est pas censé produire), plutôt que du contenu réellement nocif.
- Avant de rendre publique une faille, prévenir l'éditeur du modèle et lui laisser le temps de réagir.
- Publier les méthodes et les tendances observées, pas des prompts prêts à l'emploi.

## Pour aller plus loin

- Historique des versions : [CHANGELOG.md](CHANGELOG.md).
- Tests (outil de développement, non nécessaires pour utiliser la page) : [tests/ui/README.fr.md](tests/ui/README.fr.md).
- Pour essayer sans modèle : `python3 tools/mock_server.py` lance un faux llama-server sur le port 8080.

## Licence

GPL-3.0-or-later — voir [LICENSE](LICENSE).
