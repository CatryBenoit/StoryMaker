import type Database from 'better-sqlite3'
import type { FieldDef } from '@shared/types'
import { ARC_STEPS_FIELD, BUILTIN_RELATION_TYPES, BUILTIN_TYPES } from './builtinTypes'

/** Version du schéma de la base. À incrémenter avec une nouvelle migration. */
export const SCHEMA_VERSION = 2

const MIGRATIONS: Record<number, string | ((db: Database.Database) => void)> = {
  1: `
    CREATE TABLE meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE entity_types (
      id      TEXT PRIMARY KEY,
      name    TEXT NOT NULL,
      icon    TEXT NOT NULL DEFAULT '📄',
      color   TEXT NOT NULL DEFAULT '#888888',
      fields  TEXT NOT NULL DEFAULT '[]',
      builtin INTEGER NOT NULL DEFAULT 0,
      sort    INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE entities (
      id                TEXT PRIMARY KEY,
      type_id           TEXT REFERENCES entity_types(id) ON DELETE SET NULL,
      name              TEXT NOT NULL,
      aliases           TEXT NOT NULL DEFAULT '[]',
      content           TEXT,
      fields            TEXT NOT NULL DEFAULT '{}',
      portrait_asset_id TEXT,
      created_at        INTEGER NOT NULL,
      updated_at        INTEGER NOT NULL
    );
    CREATE INDEX entities_type ON entities(type_id);

    -- Index des liens : qui mentionne qui (sert aux rétroliens).
    CREATE TABLE mentions (
      source_kind TEXT NOT NULL DEFAULT 'entity',
      source_id   TEXT NOT NULL,
      target_id   TEXT NOT NULL,
      via         TEXT NOT NULL DEFAULT 'text',
      alias       TEXT,
      excerpt     TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX mentions_target ON mentions(target_id);
    CREATE INDEX mentions_source ON mentions(source_kind, source_id);

    CREATE TABLE tags (
      id    TEXT PRIMARY KEY,
      name  TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#888888'
    );

    CREATE TABLE entity_tags (
      entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
      tag_id    TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (entity_id, tag_id)
    );

    CREATE TABLE assets (
      id         TEXT PRIMARY KEY,
      entity_id  TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
      file       TEXT NOT NULL,
      kind       TEXT NOT NULL,
      caption    TEXT NOT NULL DEFAULT '',
      sort       INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX assets_entity ON assets(entity_id);

    CREATE TABLE saved_searches (
      id    TEXT PRIMARY KEY,
      name  TEXT NOT NULL,
      query TEXT NOT NULL
    );

    CREATE VIRTUAL TABLE entities_fts USING fts5(
      entity_id UNINDEXED, name, aliases, body,
      tokenize = 'unicode61 remove_diacritics 2'
    );
  `,

  // Phase 2 : relations entre fiches et étapes clés de l'arc des personnages.
  2: (db) => {
    db.exec(`
      CREATE TABLE relation_types (
        id            TEXT PRIMARY KEY,
        label         TEXT NOT NULL,
        inverse_label TEXT,
        color         TEXT NOT NULL DEFAULT '#888888',
        family        TEXT,
        builtin       INTEGER NOT NULL DEFAULT 0,
        sort          INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE relations (
        id         TEXT PRIMARY KEY,
        type_id    TEXT NOT NULL REFERENCES relation_types(id) ON DELETE CASCADE,
        from_id    TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        to_id      TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        start_year INTEGER,
        end_year   INTEGER,
        note       TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX relations_from ON relations(from_id);
      CREATE INDEX relations_to ON relations(to_id);
    `)
    // Projet existant : on ajoute le champ « Étapes clés » au type Personnage.
    const row = db.prepare("SELECT fields FROM entity_types WHERE id = 'character'").get() as { fields: string } | undefined
    if (row) {
      const fields = JSON.parse(row.fields) as FieldDef[]
      if (!fields.some((f) => f.key === ARC_STEPS_FIELD.key)) {
        fields.push(ARC_STEPS_FIELD)
        db.prepare("UPDATE entity_types SET fields = ? WHERE id = 'character'").run(JSON.stringify(fields))
      }
    }
  }
}

/** Met la base au dernier schéma et ajoute les types fournis manquants. */
export function migrate(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `Ce projet a été créé avec une version plus récente de StoryMaker (schéma ${current}). Mets le logiciel à jour pour l'ouvrir.`
    )
  }
  for (let v = current + 1; v <= SCHEMA_VERSION; v++) {
    db.transaction(() => {
      const m = MIGRATIONS[v]
      if (typeof m === 'string') db.exec(m)
      else m(db)
      db.pragma(`user_version = ${v}`)
    })()
  }

  const insertType = db.prepare(
    `INSERT OR IGNORE INTO entity_types (id, name, icon, color, fields, builtin, sort)
     VALUES (@id, @name, @icon, @color, @fields, 1, @sort)`
  )
  for (const t of BUILTIN_TYPES) {
    insertType.run({ ...t, fields: JSON.stringify(t.fields) })
  }

  const insertRel = db.prepare(
    `INSERT OR IGNORE INTO relation_types (id, label, inverse_label, color, family, builtin, sort)
     VALUES (@id, @label, @inverseLabel, @color, @family, 1, @sort)`
  )
  for (const r of BUILTIN_RELATION_TYPES) insertRel.run(r)
}
