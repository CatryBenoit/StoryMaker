import type { EntityType, FieldDef, RelationType } from '@shared/types'

// Types de fiches fournis par défaut. Leurs identifiants sont fixes pour que
// les champs « lien » puissent les viser, y compris dans un projet importé.
export const BUILTIN_TYPES: EntityType[] = [
  {
    id: 'character',
    name: 'Personnage',
    icon: '👤',
    color: '#e07a5f',
    builtin: true,
    sort: 0,
    fields: [
      { key: 'fullName', label: 'Nom complet', kind: 'text', section: 'Identité' },
      { key: 'status', label: 'Statut', kind: 'select', options: ['Vivant', 'Mort', 'Disparu', 'Inconnu'], section: 'Identité', temporal: true },
      { key: 'birth', label: 'Naissance', kind: 'date', section: 'Identité' },
      { key: 'death', label: 'Mort', kind: 'date', section: 'Identité' },
      { key: 'species', label: 'Espèce / peuple', kind: 'text', section: 'Identité' },
      { key: 'gender', label: 'Genre', kind: 'text', section: 'Identité' },
      { key: 'faction', label: 'Faction', kind: 'link', targetTypeId: 'faction', section: 'Identité', temporal: true },
      { key: 'birthplace', label: 'Lieu de naissance', kind: 'link', targetTypeId: 'place', section: 'Identité' },
      { key: 'appearance', label: 'Apparence', kind: 'longtext', section: 'Description' },
      { key: 'personality', label: 'Personnalité', kind: 'longtext', section: 'Description' },
      { key: 'arcStart', label: 'État au début', kind: 'longtext', section: 'Arc' },
      { key: 'arcEnd', label: 'État à la fin', kind: 'longtext', section: 'Arc' },
      { key: 'goals', label: 'Objectifs', kind: 'longtext', section: 'Arc' },
      { key: 'fears', label: 'Peurs', kind: 'longtext', section: 'Arc' },
      { key: 'secrets', label: 'Secrets', kind: 'longtext', section: 'Arc' },
      { key: 'arcSteps', label: 'Étapes clés', kind: 'steps', section: 'Arc' }
    ]
  },
  {
    id: 'place',
    name: 'Lieu',
    icon: '🏰',
    color: '#81b29a',
    builtin: true,
    sort: 1,
    fields: [
      { key: 'kind', label: 'Type de lieu', kind: 'select', options: ['Continent', 'Région', 'Royaume', 'Ville', 'Village', 'Bâtiment', 'Site naturel', 'Autre'] },
      { key: 'parent', label: 'Situé dans', kind: 'link', targetTypeId: 'place' },
      { key: 'ruler', label: 'Dirigeant', kind: 'link', targetTypeId: 'character' },
      { key: 'population', label: 'Population', kind: 'number' },
      { key: 'climate', label: 'Climat', kind: 'text' },
      { key: 'description', label: 'Description', kind: 'longtext' }
    ]
  },
  {
    id: 'faction',
    name: 'Faction',
    icon: '⚔️',
    color: '#c1666b',
    builtin: true,
    sort: 2,
    fields: [
      { key: 'kind', label: 'Type', kind: 'select', options: ['Royaume', 'Guilde', 'Ordre', 'Clan', 'Culte', 'Entreprise', 'Autre'] },
      { key: 'leader', label: 'Chef', kind: 'link', targetTypeId: 'character' },
      { key: 'seat', label: 'Siège', kind: 'link', targetTypeId: 'place' },
      { key: 'members', label: 'Membres', kind: 'links', targetTypeId: 'character' },
      { key: 'founded', label: 'Fondation', kind: 'date' },
      { key: 'goals', label: 'Objectifs', kind: 'longtext' },
      { key: 'ideology', label: 'Idéologie', kind: 'longtext' }
    ]
  },
  {
    id: 'item',
    name: 'Objet',
    icon: '🗝️',
    color: '#f2cc8f',
    builtin: true,
    sort: 3,
    fields: [
      { key: 'kind', label: 'Type', kind: 'text' },
      { key: 'owner', label: 'Propriétaire', kind: 'link' },
      { key: 'location', label: 'Emplacement', kind: 'link', targetTypeId: 'place' },
      { key: 'origin', label: 'Origine', kind: 'longtext' },
      { key: 'powers', label: 'Pouvoirs / propriétés', kind: 'longtext' }
    ]
  },
  {
    id: 'creature',
    name: 'Créature',
    icon: '🐉',
    color: '#6d9dc5',
    builtin: true,
    sort: 4,
    fields: [
      { key: 'habitat', label: 'Habitat', kind: 'links', targetTypeId: 'place' },
      { key: 'size', label: 'Taille', kind: 'text' },
      { key: 'danger', label: 'Dangerosité', kind: 'select', options: ['Inoffensive', 'Faible', 'Moyenne', 'Élevée', 'Mortelle'] },
      { key: 'behavior', label: 'Comportement', kind: 'longtext' },
      { key: 'abilities', label: 'Capacités', kind: 'longtext' }
    ]
  },
  {
    id: 'religion',
    name: 'Religion',
    icon: '✨',
    color: '#b8a1d9',
    builtin: true,
    sort: 5,
    fields: [
      { key: 'deities', label: 'Divinités', kind: 'links' },
      { key: 'holyPlaces', label: 'Lieux saints', kind: 'links', targetTypeId: 'place' },
      { key: 'beliefs', label: 'Croyances', kind: 'longtext' },
      { key: 'rites', label: 'Rites', kind: 'longtext' },
      { key: 'clergy', label: 'Clergé', kind: 'longtext' }
    ]
  },
  {
    id: 'language',
    name: 'Langue',
    icon: '📜',
    color: '#a3b18a',
    builtin: true,
    sort: 6,
    fields: [
      { key: 'speakers', label: 'Locuteurs', kind: 'links' },
      { key: 'family', label: 'Famille linguistique', kind: 'text' },
      { key: 'script', label: 'Écriture', kind: 'text' },
      { key: 'sound', label: 'Sonorités', kind: 'longtext' }
    ]
  },
  {
    id: 'event',
    name: 'Événement',
    icon: '📅',
    color: '#e9c46a',
    builtin: true,
    sort: 7,
    fields: [
      { key: 'start', label: 'Début', kind: 'date' },
      { key: 'end', label: 'Fin', kind: 'date' },
      { key: 'track', label: 'Piste de la frise', kind: 'track' },
      { key: 'parent', label: 'Fait partie de', kind: 'link', targetTypeId: 'event' },
      { key: 'location', label: 'Lieu', kind: 'link', targetTypeId: 'place' },
      { key: 'participants', label: 'Participants', kind: 'links' },
      { key: 'consequences', label: 'Conséquences', kind: 'longtext' }
    ]
  },
  {
    id: 'system',
    name: 'Système du monde',
    icon: '⚙️',
    color: '#8ab0ab',
    builtin: true,
    sort: 8,
    fields: [
      { key: 'domain', label: 'Domaine', kind: 'select', options: ['Magie', 'Technologie', 'Économie', 'Politique', 'Autre'] },
      { key: 'users', label: 'Qui l’utilise', kind: 'links' },
      { key: 'sources', label: 'Sources', kind: 'longtext', section: 'Fonctionnement' },
      { key: 'rules', label: 'Règles', kind: 'longtext', section: 'Fonctionnement' },
      { key: 'limits', label: 'Limites', kind: 'longtext', section: 'Fonctionnement' },
      { key: 'costs', label: 'Coûts', kind: 'longtext', section: 'Fonctionnement' },
      { key: 'exceptions', label: 'Exceptions', kind: 'longtext', section: 'Fonctionnement' }
    ]
  }
]

/** Champ ajouté au type Personnage en version 2 du schéma. */
export const ARC_STEPS_FIELD: FieldDef = { key: 'arcSteps', label: 'Étapes clés', kind: 'steps', section: 'Arc' }

/** Types de relations fournis par défaut (modifiables, sauf leur rôle familial). */
export const BUILTIN_RELATION_TYPES: RelationType[] = [
  { id: 'parent', label: 'Parent de', inverseLabel: 'Enfant de', color: '#e9c46a', family: 'parent', builtin: true, sort: 0 },
  { id: 'spouse', label: 'Conjoint de', inverseLabel: null, color: '#f4a261', family: 'spouse', builtin: true, sort: 1 },
  { id: 'sibling', label: 'Frère / sœur de', inverseLabel: null, color: '#a3b18a', family: 'sibling', builtin: true, sort: 2 },
  { id: 'ally', label: 'Allié de', inverseLabel: null, color: '#46a758', family: null, builtin: true, sort: 3 },
  { id: 'enemy', label: 'Ennemi de', inverseLabel: null, color: '#e5484d', family: null, builtin: true, sort: 4 },
  { id: 'love', label: 'Amoureux de', inverseLabel: 'Aimé(e) par', color: '#e86fa6', family: null, builtin: true, sort: 5 },
  { id: 'rival', label: 'Rival de', inverseLabel: null, color: '#f08c3a', family: null, builtin: true, sort: 6 },
  { id: 'mentor', label: 'Mentor de', inverseLabel: 'Élève de', color: '#6d9dc5', family: null, builtin: true, sort: 7 }
]

/** Pistes de frise créées dans chaque projet. */
export const BUILTIN_TRACKS = [
  { id: 'world', name: 'Histoire du monde', color: '#d4a24c', kind: 'world', sort: 0 },
  { id: 'story', name: 'Intrigue principale', color: '#6d9dc5', kind: 'story', sort: 1 }
] as const
