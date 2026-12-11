# StoryMaker

Logiciel de bureau pour créer des histoires et leur univers (lore). Voir [CAHIER_DES_CHARGES.md](CAHIER_DES_CHARGES.md).

## Installation

```bash
npm install
```

## Lancer

```bash
npm run dev      # mode développement (rechargement automatique)
npm run build    # compilation
npm start        # lancer la version compilée
npm test         # tests de la logique (base, renommage, export/import…)
npm run typecheck
```

## Organisation du code

| Dossier | Rôle |
|---|---|
| `src/main/` | Processus principal (Node) : base SQLite, projets, export/import `.storymaker` |
| `src/main/store.ts` | Fiches, types, mentions, rétroliens, tags, recherche, images d'un projet |
| `src/main/story.ts` | Manuscrit : arborescence, branches, fils narratifs, secrets et alertes |
| `src/main/projects.ts` | Liste des projets, duplication, corbeille, archive `.storymaker` |
| `src/main/schema.ts` | Schéma de la base et migrations (`PRAGMA user_version`) |
| `src/preload/` | Pont sécurisé entre l'interface et le processus principal |
| `src/renderer/` | Interface React (éditeur TipTap avec mentions `@`, graphe Cytoscape, arbre dagre) |
| `src/renderer/src/familyLayout.ts` | Construction et disposition de l'arbre généalogique |
| `src/renderer/src/timelineScale.ts` | Échelle de la frise (zoom, ères repliées, graduations) |
| `src/shared/story.ts` | Ordre de lecture avec branches, graphe de l'histoire, modèles de structure |
| `src/shared/generators.ts` | Langues construites et générateurs (noms, villes, PNJ, rumeurs, objets) |
| `src/shared/questionnaires.ts` | Questions guides par type et modèles de systèmes du monde |
| `src/shared/calendar.ts` | Calendrier du monde : dates, ères, lunes, jours de la semaine, champs qui évoluent dans le temps |
| `src/shared/types.ts` | Types partagés et liste des appels disponibles |
| `tests/` | Tests exécutés avec le Node d'Electron |

## Données

Chaque projet est un dossier `projects/<id>/` dans le dossier de données de l'application
(`~/.config/storymaker/` sous Linux) contenant `project.db` et `assets/`.
La variable `STORYMAKER_DATA_DIR` permet d'utiliser un autre dossier.

Une mention `@` enregistre l'**identifiant** de la fiche, jamais son nom : renommer une fiche
met donc à jour tous les textes qui la citent.

Les dates sont enregistrées en **année / mois / jour** (`{ y, m?, d? }`) et non en nombre de jours :
modifier le calendrier (durée d'un mois…) ne déplace donc pas les dates déjà saisies. Une date sans
jour ou sans mois désigne toute la période (le mois, l'année).
