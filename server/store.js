'use strict';
// Persistent storage. SQLite for hosts with a disk; Upstash Redis (REST) for hosts without one.
const fs = require('fs');
const path = require('path');

class SqliteStore {
  constructor(dir) {
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(dir, { recursive: true });
    this.kind = 'sqlite';
    this.db = new DatabaseSync(path.join(dir, 'shop.db'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated INTEGER NOT NULL)');
    this.qGet = this.db.prepare('SELECT v FROM kv WHERE k = ?');
    this.qSet = this.db.prepare('INSERT INTO kv (k, v, updated) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated = excluded.updated');
  }
  async get(k) { const row = this.qGet.get(k); return row ? JSON.parse(row.v) : null; }
  async setMany(entries) {
    this.db.exec('BEGIN');
    try {
      for (const [k, json] of entries) this.qSet.run(k, json, Date.now());
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.db.close(); }
}

class RedisRestStore {
  constructor(url, token, prefix = 'foil:') {
    this.kind = 'redis';
    this.url = url.replace(/\/+$/, '');
    this.token = token;
    this.prefix = prefix;
  }
  async call(route, body) {
    const res = await fetch(this.url + route, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const out = await res.json().catch(() => null);
    if (!res.ok || !out || out.error) throw new Error(`Storage error ${res.status}: ${(out && out.error) || 'bad response'}`);
    return out;
  }
  async get(k) {
    const { result } = await this.call('', ['GET', this.prefix + k]);
    return result == null ? null : JSON.parse(result);
  }
  async setMany(entries) {
    const out = await this.call('/multi-exec', entries.map(([k, json]) => ['SET', this.prefix + k, json]));
    const bad = Array.isArray(out) && out.find((r) => r.error);
    if (bad) throw new Error('Storage error: ' + bad.error);
  }
  close() {}
}

function openStore(env, rootDir) {
  // Values pasted on a phone often arrive with spaces or quotes around them.
  const tidy = (v) => String(v || '').trim().replace(/^["']+|["']+$/g, '');
  const url = tidy(env.UPSTASH_REDIS_REST_URL), token = tidy(env.UPSTASH_REDIS_REST_TOKEN);
  if (url && token) return new RedisRestStore(url, token);
  return new SqliteStore(env.DATA_DIR || env.RAILWAY_VOLUME_MOUNT_PATH || path.join(rootDir, 'data'));
}

module.exports = { openStore, SqliteStore, RedisRestStore };
