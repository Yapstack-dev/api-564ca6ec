const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { createClient } = require('redis');

const PORT = process.env.PORT || 3000;
const STATUSES = ['todo', 'in_progress', 'done'];
const CACHE_KEY = 'tasks:list';
const STALE_KEY = 'tasks:list:stale';
const TTL = 30;

const app = express();
app.use(cors());
app.use(express.json());

let pool = null;
let pgReady = false;
let redis = null;
let redisReady = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function initPg() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try {
      if (!pool) {
        pool = new Pool({ connectionString: process.env.DATABASE_URL });
        pool.on('error', () => {});
      }
      await pool.query('CREATE TABLE IF NOT EXISTS tasks (id SERIAL PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'todo\', created TIMESTAMPTZ NOT NULL DEFAULT now())');
      pgReady = true;
      return;
    } catch (e) {
      await sleep(2000);
    }
  }
}

async function initRedis() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try {
      if (!redis) {
        redis = createClient({ url: process.env.REDIS_URL, socket: { reconnectStrategy: 2000 } });
        redis.on('error', () => {});
        redis.on('ready', () => { redisReady = true; });
        redis.on('end', () => { redisReady = false; });
      }
      await redis.connect();
      redisReady = true;
      return;
    } catch (e) {
      try { await redis.disconnect(); } catch (_) {}
      redis = null;
      redisReady = false;
      await sleep(2000);
    }
  }
}

async function cacheGet(key) {
  if (!redisReady) return null;
  try { const v = await redis.get(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}

async function invalidate() {
  if (!redisReady) return;
  try { await redis.del(CACHE_KEY); } catch (e) {}
}

app.get('/health', (req, res) => {
  if (pgReady && redisReady) return res.json({ ok: true });
  res.status(503).json({ ok: false });
});

app.get('/', (req, res) => {
  res.json({
    service: 'api',
    description: 'Task API with Postgres storage and Redis caching',
    endpoints: [
      { method: 'GET', path: '/health' },
      { method: 'GET', path: '/tasks' },
      { method: 'POST', path: '/tasks' },
      { method: 'PATCH', path: '/tasks/:id' }
    ]
  });
});

app.get('/tasks', async (req, res) => {
  const cached = await cacheGet(CACHE_KEY);
  if (cached) return res.json(cached);
  try {
    if (!pgReady) throw new Error('db not ready');
    const r = await pool.query('SELECT id, title, status, created FROM tasks ORDER BY id');
    if (redisReady) {
      try {
        const s = JSON.stringify(r.rows);
        await redis.set(CACHE_KEY, s, { EX: TTL });
        await redis.set(STALE_KEY, s);
      } catch (e) {}
    }
    res.json(r.rows);
  } catch (e) {
    const stale = await cacheGet(STALE_KEY);
    if (stale) return res.json(stale);
    res.status(503).json({ error: 'database unavailable' });
  }
});

app.post('/tasks', async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || typeof body.title !== 'string' || !body.title.trim()) {
    return res.status(400).json({ error: 'title is required and must be a non-empty string' });
  }
  if (!pgReady) return res.status(503).json({ error: 'database not ready' });
  try {
    const r = await pool.query('INSERT INTO tasks (title, status) VALUES ($1, $2) RETURNING id, title, status, created', [body.title.trim(), 'todo']);
    await invalidate();
    res.status(201).json(r.rows[0]);
  } catch (e) {
    res.status(503).json({ error: 'database error' });
  }
});

app.patch('/tasks/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id) || Number(req.params.id) > 2147483647) {
    return res.status(400).json({ error: 'id must be a positive integer' });
  }
  const body = req.body;
  if (!body || typeof body.status !== 'string' || !STATUSES.includes(body.status)) {
    return res.status(400).json({ error: 'status must be one of: ' + STATUSES.join(', ') });
  }
  if (!pgReady) return res.status(503).json({ error: 'database not ready' });
  try {
    const r = await pool.query('UPDATE tasks SET status = $1 WHERE id = $2 RETURNING id, title, status, created', [body.status, Number(req.params.id)]);
    if (!r.rows.length) return res.status(404).json({ error: 'task not found' });
    await invalidate();
    res.json(r.rows[0]);
  } catch (e) {
    res.status(503).json({ error: 'database error' });
  }
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' });
  res.status(500).json({ error: 'internal error' });
});

app.listen(PORT, '0.0.0.0', () => console.log('listening on ' + PORT));
initPg();
initRedis();
