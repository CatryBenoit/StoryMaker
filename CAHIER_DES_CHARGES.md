# StoryMaker — Cahier des charges

Logiciel de bureau pour créer des histoires et leur univers (lore) : fiches, personnages, chronologie, écriture et outils de création, avec une IA en option.

---

## 0. Principes de base

| Principe | Ce que ça veut dire |
|---|---|
| **Tout passe par un identifiant** | Chaque fiche, scène ou événement a un identifiant unique (UUID). Les liens pointent vers cet identifiant, jamais vers un nom. C'est ce qui permet de renommer sans rien casser. |
| **Hors ligne d'abord** | Tout est stocké en local. Internet n'est nécessaire que pour l'IA. |
| **Un projet = une base de données** | Chaque univers a son propre fichier SQLite et son dossier d'images. |
| **Le temps est un nombre** | En interne, une date est un nombre de jours depuis un point zéro. Le calendrier personnalisé ne sert qu'à afficher la date et à la saisir. |

---

## 1. Projets et sauvegarde

- **Plusieurs projets sur le même ordinateur** : un écran d'accueil liste les projets (nom, image de couverture, date de dernière modification), avec les actions créer, ouvrir, dupliquer et supprimer.
- **Fichier de sauvegarde `.storymaker`** pour passer d'un ordinateur à l'autre. C'est une archive zip qui contient :
  ```
  manifest.json   → nom du projet, version du format, date d'export
  project.db      → la base SQLite
  assets/         → les images (portraits, galeries, cartes)
  ```
- **Import** : ouvrir un fichier `.storymaker` l'ajoute à la liste des projets. Si un projet portant le même identifiant existe déjà, le logiciel demande s'il faut le remplacer ou l'importer comme copie.
- **Version du format** dans le manifest, pour qu'une version plus récente du logiciel puisse ouvrir et migrer d'anciennes sauvegardes.
- Bonus : une sauvegarde automatique locale à intervalles réguliers.

---

## 2. Encyclopédie (fiches)

### 2.1 Types de fiches
- **Types fournis par défaut** : Personnage, Lieu, Faction, Objet, Créature, Religion, Langue, Événement.
- **Types personnalisés** : l'utilisateur crée un type en choisissant un nom, une icône, une couleur et une liste de champs.
- **Types de champs** : texte court, texte riche, nombre, date (selon le calendrier du monde), liste de choix, case à cocher, **lien vers une fiche** (simple ou multiple), image.
- **Champ temporel** (option sur n'importe quel champ) : la valeur change selon la date. Exemple : *Allégeance = Faction A de l'an 120 à l'an 250, puis Faction B*.

### 2.2 Fiche libre (« fiche globale »)
- **Une fiche sans type** : un titre et un texte libre. Elle sert à écrire sans se demander tout de suite si *Intel* est un personnage, un lieu ou une faction.
- Taper `@Intel` alors qu'aucune fiche de ce nom n'existe propose de **créer une fiche libre** en un clic.
- **« Convertir en… »** : une fiche libre peut devenir un Personnage, un Lieu, etc. Elle garde le même identifiant, donc tous les liens existants continuent de fonctionner.
- Une vue « Fiches à classer » liste toutes les fiches libres.

### 2.3 Liens `@` et renommage
- Taper `@` ouvre une liste de suggestions (recherche approximative sur les noms et les **alias**).
- Le lien est enregistré sous la forme `{type: "mention", id: "<uuid>"}` et **affiche toujours le nom actuel** de la fiche.
  → Si *Axel* devient *Jojo*, tous les textes affichent *Jojo* immédiatement, sans rechercher-remplacer.
- **Alias** : une fiche peut avoir plusieurs noms (surnom, titre, nom de naissance). On peut choisir d'afficher un alias précis à un endroit donné, et ce lien reste lui aussi relié à la fiche.
- Si une fiche liée est supprimée, le lien devient « cassé », reste visible en rouge et propose de le rattacher à une autre fiche.

### 2.4 Rétroliens
- Chaque fiche a un panneau **« Mentionnée dans »** qui liste les fiches, scènes et événements qui la citent, avec un extrait autour de la mention.
- Ces informations sont tenues à jour automatiquement dans une table `mentions`, recalculée à chaque enregistrement d'un texte.

### 2.5 Tags, recherche et filtres
- **Tags** libres et colorés.
- **Recherche globale** (raccourci `Ctrl+K`) en texte intégral, sur les noms, les alias et les contenus.
- **Filtres combinables** : type, tag, valeur d'un champ, **date dans la chronologie**.
  Exemple : `Type = Personnage ET Faction = X ET Vivant à l'an 300`.
- **Recherches enregistrées**, que l'on peut réutiliser comme des listes dynamiques.

### 2.6 Images
- **Portrait principal** de chaque fiche.
- **Galerie / moodboard** : grille d'images que l'on dépose par glisser-déposer, avec une légende pour chacune.
- Les images sont copiées dans le dossier `assets/` du projet, ce qui permet de les exporter avec lui.

---

## 3. Personnages

- **Relations** : un lien entre deux fiches, avec un type, des dates et une note.
  - Types fournis : parent/enfant, conjoint, frère/sœur, allié, ennemi, amour, rival, mentor. L'utilisateur peut en ajouter.
  - Chaque relation a des dates de début et de fin : une alliance peut se rompre.
- **Graphe des relations** : graphe interactif avec des liens de couleurs selon le type, des filtres par type et par faction, et un curseur de date.
- **Arbre généalogique** : construit automatiquement à partir des relations parent, enfant et conjoint.
- **Arc du personnage** : section dédiée avec l'état au début et à la fin, les objectifs, les peurs, les secrets et les étapes clés, reliées à des scènes.
- **Évolution dans le temps** : quand une date est sélectionnée dans la chronologie, la fiche affiche l'âge, le statut, l'allégeance et le lieu à cette date, grâce aux champs temporels.

---

## 4. Chronologie

- **Frise interactive à plusieurs pistes** : histoire du monde, intrigue principale, une piste par personnage, et des pistes personnalisées.
- **Événements** : ponctuels ou sur une durée, reliés à des fiches (participants, lieu).
- **Calendriers personnalisés** :
  - mois (nom et nombre de jours), jours de la semaine, années bissextiles éventuelles ;
  - **ères** (par exemple « Avant la Chute / Après la Chute ») ;
  - **lunes** : plusieurs lunes possibles, chacune avec son propre cycle.
- **Zoom** du millénaire jusqu'au jour, et **ères repliables**.
- **Détection d'incohérences**, sous forme d'un panneau d'alertes :
  - un personnage apparaît dans une scène ou un événement après sa mort, ou avant sa naissance ;
  - le même personnage se trouve à deux endroits en même temps ;
  - une relation commence avant la naissance de l'un des deux personnages ;
  - un événement « enfant » se situe en dehors de son événement « parent ».

---

## 5. Écriture et structure de l'histoire

- **Arborescence** : Tome → Acte → Chapitre → Scène. On peut réorganiser par glisser-déposer.
- **Embranchements** : à n'importe quel point de l'arbre, l'histoire peut se séparer en **plusieurs branches** nommées, par exemple « Fin A / Fin B » ou « Version où Axel survit ».
  - Chaque branche a sa propre suite de chapitres et de scènes.
  - Une vue « Graphe de l'histoire » montre les branches.
  - On peut comparer deux branches et fusionner des scènes de l'une dans l'autre.
- **Tableau kanban des scènes** : colonnes Idée / Brouillon / Relecture / Terminé, avec un filtre par tome, branche ou personnage.
- **Modèles de structure** : Voyage du héros, Trois actes, Save the Cat, Kishōtenketsu. Appliquer un modèle crée des étapes vides que l'on remplit ensuite.
- **Éditeur de texte** :
  - texte riche avec les mentions `@` ;
  - un **panneau latéral** qui affiche les fiches mentionnées dans la scène, en version courte ;
  - les métadonnées de la scène : date dans l'histoire, lieu, point de vue, personnages présents ;
  - un compteur de mots et un objectif d'écriture.
- **Fils narratifs** : intrigues secondaires, mystères, indices.
  - Chaque fil comprend des **mises en place** (*setup*) et des **résolutions** (*payoff*) rattachées à des scènes.
  - Alerte en cas de **setup sans payoff**, c'est-à-dire un indice jamais résolu.
- **Point de vue et connaissances** : « qui sait quoi, et quand ».
  - Un **secret** est un élément d'information. Une scène peut indiquer que tel personnage l'apprend.
  - Une vue donne, pour un personnage et une scène, la liste de ce qu'il sait et de ce qu'il ignore.
  - Alerte si un personnage fait référence à un secret avant de l'avoir appris (vérification manuelle ou par l'IA).

---

## 6. Outils de création

- **Générateurs** : noms (selon des règles phonétiques par culture), villes, PNJ, rumeurs, objets. Le résultat peut être transformé en fiche en un clic.
- **Constructeur de langue** :
  - inventaire de phonèmes (consonnes, voyelles) et structure des syllabes (`CV`, `CVC`…) ;
  - lexique (mot, traduction, nature) et règles de formation des mots (préfixes, suffixes) ;
  - le constructeur alimente le générateur de noms de la culture correspondante.
- **Systèmes du monde** : modèles pour la magie, la technologie, l'économie et la politique (sources, règles, limites, coûts, exceptions).
- **Questionnaires guidés** : des listes de questions par type de fiche (« Comment ce peuple enterre-t-il ses morts ? »). Les réponses sont enregistrées dans la fiche.

---

## 7. IA (optionnelle)

- **Optionnelle et désactivable**. Elle utilise une clé d'API fournie par l'utilisateur et n'envoie des données que lorsqu'il le demande.
- **Fournisseur au choix** : Claude (Anthropic), Gemini (Google), GPT (OpenAI), un modèle local (Ollama, LM Studio…) ou un autre service compatible OpenAI (Mistral, OpenRouter, DeepSeek…).
- **Assistant qui connaît le lore** : il recherche d'abord les fiches pertinentes (recherche plein texte, puis recherche sémantique), puis répond en citant ses sources, c'est-à-dire des liens vers les fiches.
- **Vérificateur de cohérence** : il compare un chapitre aux fiches et à la chronologie, puis liste les contradictions.
- **Suggestions** : rebondissements, motivations, descriptions de lieux.
- **Extraction automatique** : à partir d'un texte collé, il propose des fiches (personnages, lieux…) que l'utilisateur valide une par une avant leur création.

---

## 8. Architecture technique proposée

| Élément | Choix | Pourquoi |
|---|---|---|
| Application de bureau | **Electron** | Node 22 est déjà installé, l'application tourne sous Linux, Windows et macOS, et l'écosystème est très large. |
| Interface | **React + TypeScript + Vite** | Rapide à développer, avec beaucoup de composants disponibles. |
| Base de données | **SQLite** (`better-sqlite3`) + **FTS5** | Un fichier par projet, recherche plein texte intégrée. |
| Éditeur de texte | **TipTap** (ProseMirror) | Gère nativement les mentions `@` reliées à un identifiant. |
| Graphes (relations, branches) | **React Flow** ou **Cytoscape.js** | Graphes interactifs. |
| Arbre généalogique | Placement des nœuds avec **ELK / dagre** | Disposition automatique. |
| Frise chronologique | Composant maison (canvas/SVG) | Nécessaire pour gérer les calendriers personnalisés. |
| Kanban et glisser-déposer | **dnd-kit** | |
| Export / import | **zip** (`yazl` / `yauzl`) | Pour produire le fichier `.storymaker`. |
| IA | API Claude (SDK Anthropic) ou API compatible OpenAI (Gemini, GPT, local, autres), appelées depuis le processus principal | La clé n'est jamais exposée à l'interface. |

### Modèle de données (première version)

```
entity_types     (id, name, icon, color, fields_schema JSON, is_builtin)
entities         (id, type_id NULL = fiche libre, name, aliases JSON,
                  content JSON, fields JSON, portrait_asset_id, created_at, updated_at)
temporal_values  (id, entity_id, field_key, value JSON, valid_from, valid_to)
mentions         (source_kind, source_id, target_id, alias, excerpt)
tags / entity_tags
assets           (id, entity_id, path, kind: portrait|gallery|map, caption)
relations        (id, from_id, to_id, kind, start, end, note)
calendars        (id, name, months JSON, weekdays JSON, moons JSON, epoch)
eras             (id, calendar_id, name, start, end, color)
tracks           (id, name, kind: world|story|character|custom, entity_id)
events           (id, title, start, end, track_id, location_id, parent_event_id, content)
event_entities   (event_id, entity_id, role)
story_nodes      (id, parent_id, kind: tome|acte|chapitre|scene|branche,
                  order, branch_label, status, content JSON,
                  story_date, location_id, pov_id)
scene_entities   (scene_id, entity_id)
threads          (id, name, kind: subplot|mystery|clue)
thread_beats     (id, thread_id, scene_id, kind: setup|payoff|development)
secrets          (id, title, description)
knowledge        (secret_id, entity_id, learned_at_scene_id)
saved_searches   (id, name, query JSON)
```

---

## 9. Feuille de route

| Phase | Contenu | Résultat |
|---|---|---|
| **0. Socle** ✅ | Electron + React, gestion de plusieurs projets, base SQLite, **export/import `.storymaker`** | On peut créer, ouvrir et transférer un projet. |
| **1. Fiches** ✅ | Types et champs personnalisés, fiche libre et conversion, éditeur TipTap, liens `@` qui suivent le renommage, alias, rétroliens, tags, recherche `Ctrl+K`, images | Le cœur du logiciel est utilisable. |
| **2. Personnages** ✅ | Relations (types personnalisables, dates), graphe filtrable par type, faction et année, arbre généalogique, étapes clés de l'arc | L'évolution âge / statut / allégeance selon la date arrive avec la chronologie (phase 3). |
| **3. Chronologie** ✅ | Calendriers, ères, lunes, frise sur plusieurs pistes, champs temporels, filtre « à la date X », incohérences | Dates au jour, au mois ou à l'année ; frise du millénaire au jour avec ères repliables, piste par personnage ; état d'une fiche (âge, statut, faction) à la date choisie. |
| **4. Écriture** ✅ | Arborescence et embranchements, kanban, modèles, éditeur avec panneau latéral, fils narratifs, savoir par point de vue | Manuscrit avec glisser-déposer, branches et graphe, comparaison et copie de scènes entre branches ; scènes datées sur la frise et vérifiées (personnage mort, indice non résolu, secret utilisé trop tôt). |
| **5. Outils de création** ✅ | Générateurs, constructeur de langue, systèmes du monde, questionnaires | Générateurs de noms, villes, PNJ, rumeurs (qui citent tes fiches) et objets ; langues construites qui alimentent le générateur de noms ; type « Système du monde » avec modèles ; questionnaires modifiables par type. |
| **6. IA** ✅ | Assistant, vérificateur de cohérence, suggestions, extraction automatique | Fournisseur au choix : Claude (Opus 5.5 par défaut), Gemini, GPT, modèle local (Ollama, LM Studio, llama.cpp : rien ne quitte l'ordinateur) ou tout autre service compatible OpenAI avec sa clé ; une clé par fournisseur, chiffrée par le trousseau du système ; désactivée par défaut, rien n'est envoyé sans clic. Les sources sont choisies par les noms cités, les relations et la recherche plein texte (pas de recherche sémantique : elle demanderait un service d'embeddings en plus). Réponses citant les fiches en pastilles cliquables ; cohérence d'une scène, d'un chapitre ou d'une fiche (âges et morts à la date, chronologie, qui sait quoi) ; idées ajoutables au texte ; extraction avec choix fiche par fiche et repérage des doublons. |
