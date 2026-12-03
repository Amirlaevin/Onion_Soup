# Journal des versions

La version la plus récente est en haut.

## v0.4.0+a — 2026-12-03

- Le nom automatique d'une note suit le premier titre que vous avez écrit, et non les titres ajoutés par les insertions.
- Tests d'interface regroupés et lançables d'une commande ; section « Usage responsable » dans le README.

## v0.4.0 — 2026-12-03

- Nouveau carnet de recherche : notes en markdown (édition, aperçu, côte à côte), export et import `.md`.
- Insertion au curseur d'un modèle d'expérience, du run affiché, d'une sélection ou d'un tableau d'ablation.
- Affichage plus fluide pendant les longues générations ; interface en français et en anglais ; le projet s'appelle désormais Onion_Soup.

## v0.3.0 — 2026-12-01

- Le message utilisateur s'affiche en tokens : un clic en retire un du prompt (par token ou par mot).
- Ablation : une génération de référence, puis une par élément retiré, comparées dans un tableau exportable.

## v0.2.0+d — 2026-12-01

- Rien n'est enregistré dans le navigateur sans votre accord (case « Mémoriser dans ce navigateur ») ; import des exports JSON.
- Zoom sur une plage du graphe ; `n_predict` jusqu'à 32768 ou illimité.

## v0.2.0+a — 2026-12-01

- Le template se met à jour tout seul ; champ JSON libre pour `chat_template_kwargs`.
- Corrections : fin sur limite plus explicite, molette sans effet sur les valeurs, caractères coupés mieux recollés.

## v0.2.0 — 2026-12-01

- Bulles d'aide, zones colorées sur les curseurs, simulation de l'effet des réglages, samplers avancés, presets.
- Début de réponse imposé (prefill), réinjection de fragments comme prompt, décodeur hexadécimal.

## v0.1 — 2026-12-01

- Première version : génération en streaming avec llama-server, tokens colorés selon leur surprise, graphe, inspecteur des probabilités, historique.
