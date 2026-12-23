import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const STATUSES = Object.freeze(['new', 'in_progress', 'closed', 'spam']);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS enquiries (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reference     TEXT    NOT NULL UNIQUE,
  name          TEXT    NOT NULL,
  phone         TEXT    NOT NULL,
  email         TEXT    NOT NULL DEFAULT '',
  organization  TEXT    NOT NULL DEFAULT '',
  service       TEXT    NOT NULL,
  message       TEXT    NOT NULL,
  status        TEXT    NOT NULL DEFAULT 'new'
                CHECK (status IN ('new', 'in_progress', 'closed', 'spam')),
  notes         TEXT    NOT NULL DEFAULT '',
  ip            TEXT    NOT NULL DEFAULT '',
  user_agent    TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_enquiries_status  ON enquiries (status);
CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries (created_at);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash  TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
`;

const now = () => new Date().toISOString();

function makeReference() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = Array.from(crypto.randomBytes(5), (b) => alphabet[b % alphabet.length]).join('');
  return `AAT-${ymd}-${rand}`;
}

const plain = (row) => (row ? { ...row } : null);

/** Opens (and migrates) the SQLite database and returns a small data-access API. */
export function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);

  const stmt = {
    insert: db.prepare(`INSERT INTO enquiries
      (reference, name, phone, email, organization, service, message, status, ip, user_agent, created_at, updated_at)
      VALUES (:reference, :name, :phone, :email, :organization, :service, :message, :status, :ip, :user_agent, :created_at, :created_at)`),
    byId: db.prepare('SELECT * FROM enquiries WHERE id = ?'),
    remove: db.prepare('DELETE FROM enquiries WHERE id = ?'),
    removeSpam: db.prepare("DELETE FROM enquiries WHERE status = 'spam'"),
    counts: db.prepare('SELECT status, COUNT(*) AS count FROM enquiries GROUP BY status'),
    insertSession: db.prepare('INSERT INTO admin_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)'),
    findSession: db.prepare('SELECT * FROM admin_sessions WHERE token_hash = ? AND expires_at > ?'),
    deleteSession: db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?'),
    purgeSessions: db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?'),
  };

  function buildFilter({ status, q }) {
    const where = [];
    const params = {};
    if (status && STATUSES.includes(status)) {
      where.push('status = :status');
      params.status = status;
    } else if (status !== 'all') {
      // Default view hides spam.
      where.push("status != 'spam'");
    }
    if (q) {
      where.push(`(name LIKE :q ESCAPE '\\' OR phone LIKE :q ESCAPE '\\' OR email LIKE :q ESCAPE '\\'
        OR organization LIKE :q ESCAPE '\\' OR message LIKE :q ESCAPE '\\' OR reference LIKE :q ESCAPE '\\')`);
      params.q = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    }
    return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  return {
    raw: db,

    createEnquiry(data) {
      const created_at = now();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const reference = makeReference();
        try {
          const result = stmt.insert.run({ ...data, reference, created_at });
          return plain(stmt.byId.get(Number(result.lastInsertRowid)));
        } catch (err) {
          if (!String(err.message).includes('UNIQUE')) throw err;
        }
      }
      throw new Error('Could not generate a unique enquiry reference');
    },

    getEnquiry(id) {
      return plain(stmt.byId.get(id));
    },

    listEnquiries({ status, q, limit = 25, offset = 0 } = {}) {
      const { sql, params } = buildFilter({ status, q });
      const total = db.prepare(`SELECT COUNT(*) AS n FROM enquiries ${sql}`).get(params).n;
      const rows = db
        .prepare(`SELECT * FROM enquiries ${sql} ORDER BY created_at DESC, id DESC LIMIT :limit OFFSET :offset`)
        .all({ ...params, limit, offset })
        .map(plain);
      return { total, rows };
    },

    exportEnquiries({ status, q } = {}) {
      const { sql, params } = buildFilter({ status, q });
      return db.prepare(`SELECT * FROM enquiries ${sql} ORDER BY created_at DESC, id DESC`).all(params).map(plain);
    },

    updateEnquiry(id, { status, notes }) {
      const sets = [];
      const params = { id, updated_at: now() };
      if (status !== undefined) { sets.push('status = :status'); params.status = status; }
      if (notes !== undefined) { sets.push('notes = :notes'); params.notes = notes; }
      if (!sets.length) return this.getEnquiry(id);
      sets.push('updated_at = :updated_at');
      const res = db.prepare(`UPDATE enquiries SET ${sets.join(', ')} WHERE id = :id`).run(params);
      return res.changes ? this.getEnquiry(id) : null;
    },

    deleteEnquiry(id) {
      return stmt.remove.run(id).changes > 0;
    },

    deleteSpam() {
      return Number(stmt.removeSpam.run().changes);
    },

    statusCounts() {
      const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
      for (const row of stmt.counts.all()) counts[row.status] = row.count;
      return counts;
    },

    createSession(tokenHash, hours) {
      const created = new Date();
      const expires = new Date(created.getTime() + hours * 3600 * 1000);
      stmt.purgeSessions.run(created.toISOString());
      stmt.insertSession.run(tokenHash, created.toISOString(), expires.toISOString());
      return expires;
    },

    findSession(tokenHash) {
      return plain(stmt.findSession.get(tokenHash, now()));
    },

    deleteSession(tokenHash) {
      stmt.deleteSession.run(tokenHash);
    },

    close() {
      db.close();
    },
  };
}
