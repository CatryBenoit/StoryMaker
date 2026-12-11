import type { EntityType } from '@shared/types'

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
      { key: 'status', label: 'Statut', kind: 'select', options: ['Vivant', 'Mort', 'Disparu', 'Inconnu'], section: 'Identité' },
      { key: 'birth', label: 'Naissance (année)', kind: 'date', section: 'Identité' },
      { key: 'death', label: 'Mort (année)', kind: 'date', section: 'Identité' },
      { key: 'species', label: 'Espèce / peuple', kind: 'text', section: 'Identité' },
      { key: 'gender', label: 'Genre', kind: 'text', section: 'Identité' },
      { key: 'faction', label: 'Faction', kind: 'link', targetTypeId: 'faction', section: 'Identité' },
      { key: 'birthplace', label: 'Lieu de naissance', kind: 'link', targetTypeId: 'place', section: 'Identité' },
      { key: 'appearance', label: 'Apparence', kind: 'longtext', section: 'Description' },
      { key: 'personality', label: 'Personnalité', kind: 'longtext', section: 'Description' },
      { key: 'arcStart', label: 'État au début', kind: 'longtext', section: 'Arc' },
      { key: 'arcEnd', label: 'État à la fin', kind: 'longtext', section: 'Arc' },
      { key: 'goals', label: 'Objectifs', kind: 'longtext', section: 'Arc' },
      { key: 'fears', label: 'Peurs', kind: 'longtext', section: 'Arc' },
      { key: 'secrets', label: 'Secrets', kind: 'longtext', section: 'Arc' }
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
      { key: 'founded', label: 'Fondation (année)', kind: 'date' },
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
      { key: 'start', label: 'Début (année)', kind: 'date' },
      { key: 'end', label: 'Fin (année)', kind: 'date' },
      { key: 'location', label: 'Lieu', kind: 'link', targetTypeId: 'place' },
      { key: 'participants', label: 'Participants', kind: 'links' },
      { key: 'consequences', label: 'Conséquences', kind: 'longtext' }
    ]
  }
]
