
require('dotenv').config();
const config = require('../config');

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { createClient } = require('@libsql/client');
const HerokuAPI = require('../lib/herokuapi');
const adminFleet = require('./admin-fleet');

const ROOT = path.join(__dirname, '..');
const PUBLIC_ROOT = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
// Prefer the configured public origin so deployed OAuth never falls back to localhost.
const SITE_URL = String(config.siteUrl || process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || (config.oauth && config.oauth.google && config.oauth.google.clientId) || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || (config.oauth && config.oauth.google && config.oauth.google.clientSecret) || '';
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || (config.oauth && config.oauth.github && config.oauth.github.clientId) || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || (config.oauth && config.oauth.github && config.oauth.github.clientSecret) || '';
const TOKEN_TTL_MS = Number(process.env.TOKEN_TTL_DAYS || 30) * 24 * 60 * 60 * 1000;
const IS_PROD = process.env.NODE_ENV === 'production';

/* ───────────────────────────── database ───────────────────────────── */
const LOCAL_DB_FILE = process.env.LOCAL_DB_FILE || 'data/sonicpro.db';
fs.mkdirSync(path.join(ROOT, path.dirname(LOCAL_DB_FILE)), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'uploads', 'avatars'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'uploads', 'covers'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'uploads', 'gifts'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'bot-sessions'), { recursive: true });

const TURSO_URL = (process.env.TURSO_URL || '').trim();
const db = TURSO_URL
  ? createClient({ url: TURSO_URL, authToken: (process.env.TURSO_TOKEN || '').trim() || undefined })
  : createClient({ url: 'file:' + path.join(ROOT, LOCAL_DB_FILE) });

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, username TEXT, usernameLower TEXT UNIQUE, email TEXT, phone TEXT,
    firstName TEXT DEFAULT '', lastName TEXT DEFAULT '', passwordHash TEXT, photo TEXT,
    cover TEXT, coverAt TEXT, bio TEXT DEFAULT '', accentColor TEXT DEFAULT '',
    coins INTEGER DEFAULT 0, coinsHidden INTEGER DEFAULT 0, premiumUntil TEXT, isAdmin INTEGER DEFAULT 0,
    banned INTEGER DEFAULT 0, botSpaces INTEGER DEFAULT 0, referralCode TEXT, referredBy TEXT,
    hideLbBadge INTEGER DEFAULT 0, needsUsername INTEGER DEFAULT 0, onboarded INTEGER DEFAULT 1,
    provider TEXT, providerId TEXT, numberBound TEXT, lastClaimAt TEXT, lastSpinAt TEXT,
    spinDay TEXT, spinsToday INTEGER DEFAULT 0, deletionRequestedAt TEXT, createdAt TEXT, lastSeen TEXT, deviceId TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, userId TEXT, deviceId TEXT, createdAt TEXT, expiresAt TEXT, lastSeen TEXT, ip TEXT, ua TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS bots (
    id TEXT PRIMARY KEY, userId TEXT, number TEXT, appName TEXT, server TEXT, sessionId TEXT, status TEXT DEFAULT 'offline',
    pairingCode TEXT, qrToken TEXT, qr TEXT, token TEXT, settings TEXT DEFAULT '{}', spaceId TEXT,
    createdAt TEXT, updatedAt TEXT, lastSeen TEXT, error TEXT, deviceId TEXT, mode TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS coin_transactions (
    id TEXT PRIMARY KEY, userId TEXT, delta INTEGER, reason TEXT, meta TEXT, balanceAfter INTEGER, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS coin_spending (
    id TEXT PRIMARY KEY, userId TEXT, amount INTEGER, kind TEXT, refId TEXT, weekStart TEXT, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS gifts_catalog (
    id TEXT PRIMARY KEY, name TEXT, price INTEGER, layout TEXT, mb REAL, top REAL, thumb TEXT, anim TEXT, sound TEXT, sort INTEGER, active INTEGER DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS gift_events (
    id TEXT PRIMARY KEY, giftId TEXT, fromUserId TEXT, toUserId TEXT, count INTEGER, total INTEGER, message TEXT,
    context TEXT, postId TEXT, seenByTo INTEGER DEFAULT 0, seenByFrom INTEGER DEFAULT 0, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS gift_tips (
    id TEXT PRIMARY KEY, fromUserId TEXT, toUserId TEXT, amount INTEGER, message TEXT, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS decorations (id TEXT PRIMARY KEY, name TEXT, price INTEGER DEFAULT 1, sort INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS user_decorations (
    userId TEXT, decorId TEXT, equipped INTEGER DEFAULT 0, boughtAt TEXT, PRIMARY KEY (userId, decorId)
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY, userId TEXT, reference TEXT UNIQUE, provider TEXT, kind TEXT, amount INTEGER, coins INTEGER,
    months INTEGER, status TEXT DEFAULT 'pending', meta TEXT, createdAt TEXT, paidAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS followers (followerId TEXT, followingId TEXT, createdAt TEXT, PRIMARY KEY (followerId, followingId))`,
  `CREATE TABLE IF NOT EXISTS likes (userId TEXT, targetType TEXT, targetId TEXT, createdAt TEXT, PRIMARY KEY (userId, targetType, targetId))`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY, userId TEXT, type TEXT DEFAULT 'system', title TEXT, body TEXT, icon TEXT, link TEXT, read INTEGER DEFAULT 0, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY, title TEXT, body TEXT, image TEXT, push INTEGER DEFAULT 0, popup INTEGER DEFAULT 0, active INTEGER DEFAULT 1, createdBy TEXT, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS community_messages (
    id TEXT PRIMARY KEY, userId TEXT, text TEXT, image TEXT, replyTo TEXT, reactions TEXT DEFAULT '{}', pinned INTEGER DEFAULT 0,
    deleted INTEGER DEFAULT 0, views INTEGER DEFAULT 0, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS dm_messages (
    id TEXT PRIMARY KEY, fromUserId TEXT, toUserId TEXT, isAdmin INTEGER DEFAULT 0, text TEXT, image TEXT, reactions TEXT DEFAULT '{}',
    replyTo TEXT, readAt TEXT, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, userId TEXT, name TEXT, key TEXT UNIQUE, createdAt TEXT, lastUsedAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS redeem_codes (
    code TEXT PRIMARY KEY, type TEXT, value INTEGER, maxUses INTEGER DEFAULT 1, uses INTEGER DEFAULT 0, expiresAt TEXT, createdBy TEXT, createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS redeem_uses (code TEXT, userId TEXT, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS ratings (id TEXT PRIMARY KEY, userId TEXT, stars INTEGER, comment TEXT, feature TEXT, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, userId TEXT, targetType TEXT, targetId TEXT, reason TEXT, read INTEGER DEFAULT 0, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS task_completions (userId TEXT, taskId TEXT, createdAt TEXT, PRIMARY KEY (userId, taskId))`,
  `CREATE TABLE IF NOT EXISTS spins (id TEXT PRIMARY KEY, userId TEXT, segment TEXT, reward INTEGER, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS ad_tokens (token TEXT PRIMARY KEY, userId TEXT, kind TEXT, createdAt TEXT, usedAt TEXT, expiresAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS push_subs (id TEXT PRIMARY KEY, userId TEXT, endpoint TEXT UNIQUE, subscription TEXT, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS viewers (userId TEXT, viewerId TEXT, createdAt TEXT, PRIMARY KEY (userId, viewerId))`,
  `CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, userId TEXT, name TEXT, meta TEXT, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS auth_codes (code TEXT PRIMARY KEY, provider TEXT, providerId TEXT, email TEXT, profile TEXT, deviceId TEXT, createdAt TEXT, expiresAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS auth_attempts (id TEXT PRIMARY KEY, ip TEXT, kind TEXT, ok INTEGER, createdAt TEXT)`,
];

async function initDb() {
  for (const sql of SCHEMA) await db.execute(sql);
  // seed site settings
  if (!(await q1('SELECT value FROM settings WHERE key=?', ['site']))) {
    await run('INSERT INTO settings (key,value) VALUES (?,?)', ['site', JSON.stringify(defaultSiteSettings())]);
  }
  // seed the 69 avatar decorations from data/decor.json
  const decorFile = path.join(ROOT, 'data', 'decor.json');
  const existing = Number((await q1('SELECT COUNT(*) AS c FROM decorations')).c || 0);
  if (existing === 0 && fs.existsSync(decorFile)) {
    try {
      const list = JSON.parse(fs.readFileSync(decorFile, 'utf8')).list || [];
      let i = 0;
      for (const d of list) {
        await run('INSERT OR IGNORE INTO decorations (id,name,price,sort) VALUES (?,?,?,?)', [
          String(d.id), String(d.name || d.id), Number(d.price || 1), i++,
        ]);
      }
    } catch (e) { console.error('[seed] decor.json:', e.message); }
  }
  // seed the gift catalog from data/gifts-catalog.json
  const giftFile = path.join(ROOT, 'data', 'gifts-catalog.json');
  const gexist = Number((await q1('SELECT COUNT(*) AS c FROM gifts_catalog')).c || 0);
  if (gexist === 0 && fs.existsSync(giftFile)) {
    try {
      const cat = JSON.parse(fs.readFileSync(giftFile, 'utf8'));
      let i = 0;
      for (const g of cat.gifts || []) {
        await run(
          'INSERT OR IGNORE INTO gifts_catalog (id,name,price,layout,mb,top,thumb,anim,sound,sort,active) VALUES (?,?,?,?,?,?,?,?,?,?,1)',
          [String(g.id), String(g.name), Number(g.price || 0), g.layout || 'sbs', Number(g.mb || 0), Number(g.top || 0.5),
           g.thumb || `/gifts/thumb/${g.id}.webp`, g.anim || `/gifts/anim/${g.id}.mp4`, g.sound || null, i++]
        );
      }
    } catch (e) { console.error('[seed] gifts-catalog.json:', e.message); }
  }
  // promote the configured admin account (created on first register if it matches)
  await ensureAdminRights();
}

/* ───────────────────────────── small utilities ───────────────────────────── */
const nowIso = () => new Date().toISOString();
const uid = (p = '') => (p ? p + '_' : '') + crypto.randomBytes(9).toString('hex');
const norm = (args) => (args || []).map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const q = async (sql, args = []) => (await db.execute({ sql, args: norm(args) })).rows;
const q1 = async (sql, args = []) => (await q(sql, args))[0] || null;
const run = async (sql, args = []) => {
  const r = await db.execute({ sql, args: norm(args) });
  return { changes: Number(r.rowsAffected || 0), lastId: Number(r.lastInsertRowid || 0) };
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const A = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const ok = (res, extra = {}, status = 200) => res.status(status).json({ success: true, sound: 'success', ...extra });
const fail = (res, error, status = 400, extra = {}) =>
  res.status(status).json({ success: false, sound: 'error', error: error || 'Something went wrong', ...extra });

function defaultSiteSettings() {
  return {
    maintenance: false,
    payments: { live: process.env.PAYMENTS_LIVE === 'true', korapay: !!process.env.KORAPAY_SECRET_KEY, flutterwave: !!process.env.FLUTTERWAVE_SECRET_KEY, paystack: !!process.env.PAYSTACK_SECRET_KEY },
    pages: { deploy: true, services: true, community: true, premium: true, spin: true, leaderboard: true, gifts: true },
    ads: { popunder: false, banner: false, video: false },
    season: { christmas: true, snow: true },
    freeLimits: { maxBots: 1, spinPerDay: 3, adCoinsPerDay: 10 },
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '',
    premiumPrice: Number(process.env.PREMIUM_PRICE_NGN || 2500),
  };
}

async function getSiteSettings() {
  const row = await q1('SELECT value FROM settings WHERE key=?', ['site']);
  let s = {};
  try { s = row ? JSON.parse(row.value) : {}; } catch (e) { s = {}; }
  return { ...defaultSiteSettings(), ...s, payments: { ...defaultSiteSettings().payments, ...(s.payments || {}) } };
}
async function saveSiteSettings(patch) {
  const cur = await getSiteSettings();
  const next = { ...cur, ...patch, payments: { ...cur.payments, ...(patch.payments || {}) }, pages: { ...cur.pages, ...(patch.pages || {}) } };
  await run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ['site', JSON.stringify(next)]);
  return next;
}

/* weekly leaderboard window: Monday 00:00 UTC → next Monday */
function weekStartIso(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
  const day = t.getUTCDay(); // 0=Sun
  const back = day === 0 ? 6 : day - 1;
  t.setUTCDate(t.getUTCDate() - back);
  return t.toISOString();
}
function weekEndIso(d = new Date()) {
  const s = new Date(weekStartIso(d));
  s.setUTCDate(s.getUTCDate() + 7);
  return s.toISOString();
}

function normalizePhone(n) {
  return String(n || '').replace(/[^\d]/g, '');
}
function validUsername(u) {
  return typeof u === 'string' && /^[a-zA-Z0-9_.]{3,24}$/.test(u);
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `s2$${salt}$${hash}`;
}
function verifyPassword(pw, stored) {
  if (!stored || !stored.startsWith('s2$')) return false;
  const [, salt, hash] = stored.split('$');
  const test = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  const a = Buffer.from(test, 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const isPremium = (u) => !!(u && u.premiumUntil && u.premiumUntil > nowIso());

async function count(sql, args = []) {
  const r = await q1(sql, args);
  return Number((r && (r.c ?? r['COUNT(*)'])) || 0);
}

async function equippedDeco(userId) {
  return q1(
    `SELECT d.id, d.name FROM user_decorations ud JOIN decorations d ON d.id = ud.decorId
     WHERE ud.userId = ? AND ud.equipped = 1 LIMIT 1`,
    [userId]
  );
}

async function publicUser(u, opts = {}) {
  if (!u) return null;
  const dec = await equippedDeco(u.id);
  const followers = await count('SELECT COUNT(*) AS c FROM followers WHERE followingId=?', [u.id]);
  const following = await count('SELECT COUNT(*) AS c FROM followers WHERE followerId=?', [u.id]);
  const referrals = await count('SELECT COUNT(*) AS c FROM users WHERE referredBy=?', [u.referralCode]);
  const likes = await count("SELECT COUNT(*) AS c FROM likes WHERE targetType='user' AND targetId IN (?,?)", [u.id, u.username]);
  const botCount = await count('SELECT COUNT(*) AS c FROM bots WHERE userId=?', [u.id]);
  const out = {
    id: u.id,
    username: u.username,
    firstName: u.firstName || '',
    lastName: u.lastName || '',
    name: [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.username || 'User'),
    photo: u.photo || '/img/default_avatar.jpg',
    cover: u.cover || null,
    coverAt: u.coverAt || null,
    bio: u.bio || '',
    accentColor: u.accentColor || '',
    coinsHidden: !!u.coinsHidden,
    premium: isPremium(u),
    premiumUntil: u.premiumUntil || null,
    admin: !!u.isAdmin,
    isAdmin: !!u.isAdmin,
    staff: !!u.isAdmin,
    banned: !!u.banned,
    botSpaces: u.botSpaces || 0,
    referralCode: u.referralCode || null,
    referralCount: referrals,
    referredBy: u.referredBy || null,
    hideLbBadge: !!u.hideLbBadge,
    decoration: dec ? { id: dec.id, name: dec.name } : null,
    decor: dec ? dec.id : null,
    followers,
    following,
    followersCount: followers,
    followingCount: following,
    likesCount: likes,
    botCount,
    usedSpaces: botCount,
    verified: !!u.isAdmin, // admins carry the blue tick
    isPremium: isPremium(u),
    hasCover: !!u.cover,
    referralId: u.referralCode || u.username,
    createdAt: u.createdAt,
    needsUsername: !!u.needsUsername,
    onboarded: u.onboarded !== 0,
    hasPassword: !!u.passwordHash,
    number: u.numberBound || null,
  };
  if (opts.self) {
    out.email = u.email || null;
    out.phone = u.phone || null;
    out.coins = u.coins || 0;
  } else if (!u.coinsHidden) {
    out.coins = u.coins || 0;
  }
  return out;
}
const selfUser = (u) => publicUser(u, { self: true });
const pubUser = (u) => publicUser(u, {});

const ADMIN_COINS = 9999;
async function ensureAdminRights() {
  const emails = String([config.adminEmail || '', process.env.ADMIN_EMAIL || ''].filter(Boolean).join(',')).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const usernames = String([config.githubUsername || '', process.env.ADMIN_USERNAME || ''].filter(Boolean).join(',')).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const numbers = String([config.adminNumber || '', process.env.ADMIN_NUMBER || ''].filter(Boolean).join(',')).split(',').map(normalizePhone).filter(Boolean);
  const users = await q('SELECT id, email, usernameLower, phone FROM users WHERE isAdmin = 0');
  for (const u of users) {
    const hit =
      (u.email && emails.includes(String(u.email).toLowerCase())) ||
      (u.usernameLower && usernames.includes(String(u.usernameLower).toLowerCase())) ||
      (u.phone && numbers.includes(normalizePhone(u.phone)));
    if (hit) await run('UPDATE users SET isAdmin = 1 WHERE id = ?', [u.id]);
  }
  // Admins are topped up to at least ADMIN_COINS each time someone signs in.
  const low = await q('SELECT id, coins FROM users WHERE isAdmin = 1 AND COALESCE(coins, 0) < ?', [ADMIN_COINS]);
  for (const a of low) await addCoins(a.id, ADMIN_COINS - Number(a.coins || 0), 'admin-grant');
}

/* ───────────────────────────── coins ledger ───────────────────────────── */
async function addCoins(userId, delta, reason, meta) {
  const u = await q1('SELECT coins FROM users WHERE id=?', [userId]);
  if (!u) return 0;
  const next = Math.max(0, Number(u.coins || 0) + Number(delta));
  await run('UPDATE users SET coins = ? WHERE id = ?', [next, userId]);
  await run(
    'INSERT INTO coin_transactions (id,userId,delta,reason,meta,balanceAfter,createdAt) VALUES (?,?,?,?,?,?,?)',
    [uid('tx'), userId, Number(delta), reason || 'adjust', meta ? JSON.stringify(meta) : null, next, nowIso()]
  );
  return next;
}
/** Records a spend for the weekly leaderboard (gifts, reacts, votes, decorations). */
async function recordSpend(userId, amount, kind, refId) {
  if (!amount || amount <= 0) return;
  await run('INSERT INTO coin_spending (id,userId,amount,kind,refId,weekStart,createdAt) VALUES (?,?,?,?,?,?,?)', [
    uid('sp'), userId, Number(amount), kind || 'other', refId || null, weekStartIso(), nowIso(),
  ]);
}
/** Spend coins with balance check. Returns { ok, balance }. */
async function spendCoins(userId, amount, reason, kind, refId, meta) {
  const u = await q1('SELECT coins FROM users WHERE id=?', [userId]);
  const bal = Number((u && u.coins) || 0);
  if (bal < amount) return { ok: false, balance: bal };
  const balance = await addCoins(userId, -amount, reason, { ...(meta || {}), kind: kind || reason });
  if (kind) await recordSpend(userId, amount, kind, refId);
  return { ok: true, balance };
}

/* ───────────────────────────── auth middleware ───────────────────────────── */
function readToken(req) {
  const h = req.headers['x-auth-token'] || req.headers['authorization'] || '';
  let t = String(h || '').trim().replace(/^Bearer\s+/i, '');
  if (!t && req.headers.cookie) {
    const m = /(?:^|;\s*)(?:eh_token|token)=([^;]+)/.exec(req.headers.cookie);
    if (m) t = decodeURIComponent(m[1]);
  }
  return t || null;
}
async function findUserByToken(token) {
  if (!token) return null;
  const s = await q1('SELECT * FROM sessions WHERE token=?', [token]);
  if (!s) return null;
  if (s.expiresAt && s.expiresAt < nowIso()) return null;
  const u = await q1('SELECT * FROM users WHERE id=?', [s.userId]);
  return u || null;
}
async function makeSession(userId, req, deviceId) {
  const token = crypto.randomBytes(24).toString('hex');
  await run('INSERT INTO sessions (token,userId,deviceId,createdAt,expiresAt,lastSeen,ip,ua) VALUES (?,?,?,?,?,?,?,?)', [
    token, userId, deviceId || null, nowIso(), new Date(Date.now() + TOKEN_TTL_MS).toISOString(), nowIso(),
    (req && (req.ip || req.socket.remoteAddress)) || null, (req && req.headers['user-agent']) || null,
  ]);
  return token;
}
const requireAuth = (req, res, next) => (req.user ? next() : fail(res, 'Sign in to continue', 401));
const requireAdmin = (req, res, next) => (req.user && req.user.isAdmin ? next() : fail(res, 'Admin access required', 403));

/* ───────────────────────────── uploads ───────────────────────────── */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
const EXT_BY_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4' };
function saveImageFromDataUrl(dataUrl, subdir) {
  const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const ext = EXT_BY_MIME[m[1]] || '.bin';
  const name = uid('img') + ext;
  fs.writeFileSync(path.join(ROOT, 'uploads', subdir, name), Buffer.from(m[2], 'base64'));
  return `/uploads/${subdir}/${name}`;
}
function saveUpload(file, subdir) {
  if (!file || !file.buffer) return null;
  const ext = EXT_BY_MIME[file.mimetype] || path.extname(file.originalname || '').toLowerCase() || '.bin';
  const name = uid('up') + ext;
  fs.writeFileSync(path.join(ROOT, 'uploads', subdir, name), file.buffer);
  return `/uploads/${subdir}/${name}`;
}
/** Accepts multipart (field "photo"/"image"/"cover"/"file") or JSON data-URL field. */
function pickImage(req, dataField, subdir, fileFields) {
  const f = req.file || (req.files && req.files[0]);
  if (f) return saveUpload(f, subdir);
  if (dataField && req.body && typeof req.body[dataField] === 'string' && req.body[dataField].startsWith('data:')) {
    return saveImageFromDataUrl(req.body[dataField], subdir);
  }
  if (req.body && typeof req.body.image === 'string' && req.body.image.startsWith('data:')) return saveImageFromDataUrl(req.body.image, subdir);
  return null;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// attach req.user from x-auth-token
app.use(async (req, _res, next) => {
  try {
    const t = readToken(req);
    req.token = t;
    req.user = t ? await findUserByToken(t) : null;
    if (req.user) {
      await run('UPDATE sessions SET lastSeen=? WHERE token=?', [nowIso(), t]).catch(() => {});
    }
  } catch (e) { /* ignore */ }
  next();
});

/* Admin on/off switches (maintenance, pages, payments). Admins are never blocked. */
const PAGE_APIS = [
  ['channelReact', /^\/api\/channel-react(\/|$)/], ['channelVote', /^\/api\/channel-(vote|poll)(\/|$)/],
  ['manageBot', /^\/api\/managebot(\/|$)/], ['referEarn', /^\/api\/tasks(\/|$)/], ['channelFollowers', /^\/api\/followers(\/|$)/],
];
app.use(A(async (req, res, next) => {
  const path_ = req.path.toLowerCase();
  if (!/^\/(api\/|request-pairing)/.test(path_) || (req.user && req.user.isAdmin)) return next();
  // sign-in and status stay open, so an admin can always get back in and switch things on
  if (/^\/api\/(auth|me|logout|login|settings|pages\/status|support)(\/|$)/.test(path_)) return next();
  const s = await getSiteSettings();
  if (s.maintenance) return fail(res, 'The site is under maintenance. Please check back soon.', 503);
  const page = PAGE_APIS.find(([key, re]) => s.pages[key] === false && re.test(path_));
  if (page) return fail(res, 'This page is under maintenance. Please check back soon.', 503);
  if (s.payments.off && /\/initiate\/?$/.test(path_)) return fail(res, 'Payments are switched off for a moment.', 503, { paymentsOff: true });
  return next();
}));

/* ───────────────────────────── account / auth routes ───────────────────────────── */
app.post(['/api/register', '/api/signup', '/api/auth/register', '/api/auth/signup'], A(async (req, res) => {
  const b = req.body || {};
  const username = String(b.username || '').trim();
  const password = String(b.password || b.pass || '');
  if (!validUsername(username)) return fail(res, 'Username must be 3–24 characters: letters, numbers, dot or underscore');
  if (password.length < 6) return fail(res, 'Password must be at least 6 characters');
  if (await q1('SELECT id FROM users WHERE usernameLower=?', [username.toLowerCase()])) return fail(res, 'That username is already taken');

  let referredBy = null;
  if (b.referralCode || b.ref) {
    const ref = String(b.referralCode || b.ref).trim();
    const r = await q1('SELECT referralCode FROM users WHERE referralCode=?', [ref]);
    if (r) referredBy = r.referralCode;
  }
  const id = uid('u');
  const refCode = (username.toLowerCase().slice(0, 6) + crypto.randomBytes(3).toString('hex')).slice(0, 12);
  await run(
    `INSERT INTO users (id,username,usernameLower,email,phone,firstName,lastName,passwordHash,referralCode,referredBy,coins,
      createdAt,lastSeen,provider,deviceId) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, username, username.toLowerCase(), b.email || null, b.phone || null, b.firstName || '', b.lastName || '',
     hashPassword(password), refCode, referredBy, b.welcomeCoins ? Number(b.welcomeCoins) : 0, nowIso(), nowIso(), 'local', b.deviceId || null]
  );
  if (referredBy) {
    const ref = await q1('SELECT id FROM users WHERE referralCode=?', [referredBy]);
    if (ref) await addCoins(ref.id, 50, 'referral', { newUser: username });
  }
  await ensureAdminRights();
  const user = await q1('SELECT * FROM users WHERE id=?', [id]);
  const token = await makeSession(id, req, b.deviceId);
  return ok(res, { token, user: await selfUser(user) });
}));

app.post(['/api/login', '/api/auth/login', '/api/signin'], A(async (req, res) => {
  const b = req.body || {};
  const ident = String(b.username || b.identifier || b.email || b.phone || b.login || '').trim();
  const password = String(b.password || b.pass || '');
  if (!ident || !password) return fail(res, 'Enter your username and password');
  let u =
    (await q1('SELECT * FROM users WHERE usernameLower=?', [ident.toLowerCase()])) ||
    (await q1('SELECT * FROM users WHERE lower(email)=?', [ident.toLowerCase()])) ||
    (await q1('SELECT * FROM users WHERE phone=?', [normalizePhone(ident)]));
  if (!u || !verifyPassword(password, u.passwordHash)) {
    await run('INSERT INTO auth_attempts (id,ip,kind,ok,createdAt) VALUES (?,?,?,?,?)', [uid('at'), req.ip || '', 'login', 0, nowIso()]);
    return fail(res, 'Wrong username or password', 401);
  }
  if (u.banned) return fail(res, 'This account has been suspended. Contact support.', 403);
  await ensureAdminRights();
  u = await q1('SELECT * FROM users WHERE id=?', [u.id]);
  await run('UPDATE users SET lastSeen=?, deviceId=COALESCE(?, deviceId) WHERE id=?', [nowIso(), b.deviceId || null, u.id]);
  const token = await makeSession(u.id, req, b.deviceId);
  return ok(res, { token, user: await selfUser(u) });
}));

app.post('/api/logout', A(async (req, res) => {
  if (req.token) await run('DELETE FROM sessions WHERE token=?', [req.token]);
  return ok(res, { loggedOut: true });
}));

app.get('/api/me', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('UPDATE users SET lastSeen=? WHERE id=?', [nowIso(), req.user.id]);
  return ok(res, { user: await selfUser(req.user) });
}));

const OAUTH_RETURN = { site: '/', app: '/app.html', 'channel-react': '/channel-react', 'poll-voting': '/poll-voting', 'text-to-video': '/text-to-video' };
const readCookie = (req, name) => {
  const hit = String(req.headers.cookie || '').split(';').map((v) => v.trim()).find((v) => v.startsWith(name + '='));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
};

/* OAuth start/callback for Google and GitHub. Client secrets stay server-side in config.js. */
app.get('/api/auth/:provider/start', A(async (req, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  // The website sends no returnTo; the installed app sends returnTo=app.
  const returnTo = String(req.query.returnTo || 'site').slice(0, 80);
  const state = crypto.randomBytes(24).toString('hex');
  const cookieOpts = `HttpOnly; SameSite=Lax; Path=/; Max-Age=600${IS_PROD ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', [`sonic_oauth_state=${state}; ${cookieOpts}`, `sonic_oauth_return=${encodeURIComponent(returnTo)}; ${cookieOpts}`]);
  // OAuth providers require a stable registered callback URL; do not append app query parameters.
  const redirect = `${SITE_URL}/api/auth/${provider}/callback`;
  let url;
  if (provider === 'google') {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return fail(res, 'Google sign-in is not configured. Add oauth.google.clientId and clientSecret in config.js.', 501);
    url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code',
      scope: 'openid email profile', prompt: 'select_account', state
    });
  } else if (provider === 'github') {
    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) return fail(res, 'GitHub sign-in is not configured. Add oauth.github.clientId and clientSecret in config.js.', 501);
    url = 'https://github.com/login/oauth/authorize?' + new URLSearchParams({
      client_id: GITHUB_CLIENT_ID, redirect_uri: redirect, scope: 'read:user user:email', state
    });
  } else return fail(res, 'Unsupported sign-in provider.', 400);
  return res.redirect(url);
}));

app.get('/api/auth/:provider/callback', A(async (req, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  const { code, state } = req.query;
  const cookieHeader = String(req.headers.cookie || '');
  const stateCookie = cookieHeader.split(';').map((v) => v.trim()).find((v) => v.startsWith('sonic_oauth_state='));
  const expectedState = stateCookie ? decodeURIComponent(stateCookie.slice('sonic_oauth_state='.length)) : '';
  res.setHeader('Set-Cookie', `sonic_oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${IS_PROD ? '; Secure' : ''}`);
  if (!code) return fail(res, `${provider} did not return an authorization code.`);
  if (!state || !expectedState || String(state) !== String(expectedState)) return fail(res, 'Sign-in verification failed. Please try again.');
  const redirect = `${SITE_URL}/api/auth/${provider}/callback`;
  let info;
  if (provider === 'google') {
    const tok = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: String(code), client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code' }),
    }).then((r) => r.json());
    if (!tok.access_token) return fail(res, 'Google sign-in failed: ' + (tok.error_description || tok.error || 'no token'));
    info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json());
    if (!info.sub) return fail(res, 'Google did not return a valid profile.');
    info._providerId = String(info.sub);
    info._username = (String(info.email || '').split('@')[0] || 'googleuser').replace(/[^a-zA-Z0-9_.]/g, '').slice(0, 18) || 'googleuser';
  } else if (provider === 'github') {
    const tok = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, client_secret: GITHUB_CLIENT_SECRET, code: String(code), redirect_uri: redirect, state: String(state) }),
    }).then((r) => r.json());
    if (!tok.access_token) return fail(res, 'GitHub sign-in failed: ' + (tok.error_description || tok.error || 'no token'));
    const headers = { Authorization: `Bearer ${tok.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SONIC-PRO' };
    info = await fetch('https://api.github.com/user', { headers }).then((r) => r.json());
    if (!info.id || !info.login) return fail(res, 'GitHub did not return a valid profile.');
    const emails = await fetch('https://api.github.com/user/emails', { headers }).then((r) => r.json()).catch(() => []);
    const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) : null;
    info.email = primary ? primary.email : (info.email || null);
    info._providerId = String(info.id);
    info._username = String(info.login).replace(/[^a-zA-Z0-9_.]/g, '').slice(0, 24) || 'githubuser';
    info.given_name = String(info.name || info.login || '').slice(0, 40);
    info.family_name = '';
    info.picture = info.avatar_url || '';
  } else return fail(res, 'Unsupported sign-in provider.', 400);

  let u = await q1('SELECT * FROM users WHERE provider=? AND providerId=?', [provider, info._providerId]);
  if (!u && info.email) {
    const sameEmail = await q1('SELECT * FROM users WHERE lower(email)=lower(?)', [info.email]);
    if (sameEmail && (!sameEmail.providerId || sameEmail.provider === 'local')) {
      await run('UPDATE users SET provider=?, providerId=?, email=COALESCE(email,?) WHERE id=?', [provider, info._providerId, info.email, sameEmail.id]);
      u = await q1('SELECT * FROM users WHERE id=?', [sameEmail.id]);
    }
  }
  if (!u) {
    let uname = info._username;
    let taken = await q1('SELECT id FROM users WHERE usernameLower=?', [uname.toLowerCase()]);
    if (taken) uname = (uname.slice(0, 18) + Math.floor(Math.random() * 900 + 100)).slice(0, 24);
    const id = uid('u');
    await run(`INSERT INTO users (id,username,usernameLower,email,firstName,lastName,photo,referralCode,provider,providerId,createdAt,lastSeen,needsUsername)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, uname, uname.toLowerCase(), info.email || null, info.given_name || info.name || '', info.family_name || '',
      info.picture || info.avatar_url || null, uname.toLowerCase() + crypto.randomBytes(2).toString('hex'), provider, info._providerId, nowIso(), nowIso(), 0]);
    u = await q1('SELECT * FROM users WHERE id=?', [id]);
  }
  // The site owner's GitHub account is admin even though usernames drop the "-".
  if (provider === 'github' && config.githubUsername && String(info.login).toLowerCase() === config.githubUsername.toLowerCase()) {
    await run('UPDATE users SET isAdmin = 1 WHERE id = ?', [u.id]);
  }
  await ensureAdminRights();
  u = await q1('SELECT * FROM users WHERE id=?', [u.id]);
  const authCode = crypto.randomBytes(16).toString('hex');
  await run('INSERT INTO auth_codes (code,provider,providerId,email,profile,createdAt,expiresAt) VALUES (?,?,?,?,?,?,?)', [
    authCode, provider, info._providerId, info.email || null, JSON.stringify(info), nowIso(), new Date(Date.now() + 10 * 60 * 1000).toISOString()]);
  const back = OAUTH_RETURN[readCookie(req, 'sonic_oauth_return')] || '/';
  return res.redirect(`${SITE_URL}${back}?authCode=${encodeURIComponent(authCode)}`);
}));
app.post('/api/auth/exchange', A(async (req, res) => {
  const code = String((req.body || {}).code || '');
  const rec = code ? await q1('SELECT * FROM auth_codes WHERE code=?', [code]) : null;
  if (!rec || rec.expiresAt < nowIso()) return fail(res, 'This sign-in link expired. Try again.', 401);
  await run('DELETE FROM auth_codes WHERE code=?', [code]);
  const u = await q1('SELECT * FROM users WHERE provider=? AND providerId=?', [rec.provider, rec.providerId]);
  if (!u) return fail(res, 'Account not found', 404);
  const token = await makeSession(u.id, req, (req.body || {}).deviceId);
  return ok(res, { token, user: await selfUser(u) });
}));

/* Public settings + app ping + status */
app.get('/api/settings', A(async (req, res) => {
  const s = await getSiteSettings();
  return ok(res, { ...s, altchaChallenge: null, maintenance: s.maintenance });
}));
app.post('/api/app/ping', A(async (req, res) => {
  const b = req.body || {};
  if (req.user) await run('UPDATE users SET lastSeen=?, deviceId=COALESCE(?, deviceId) WHERE id=?', [nowIso(), b.did || null, req.user.id]);
  await run('INSERT INTO events (id,userId,name,meta,createdAt) VALUES (?,?,?,?,?)', [uid('ev'), req.user ? req.user.id : null, 'ping', JSON.stringify({ did: b.did || null }), nowIso()]);
  return ok(res, { pong: true, time: nowIso() });
}));
app.get('/api/pages/status', A(async (req, res) => {
  const s = await getSiteSettings();
  return ok(res, {
    pages: s.pages, ads: s.ads, app: { open: true, maintenance: s.maintenance, ...(s.app || {}) }, season: s.season,
    maintenanceMode: !!s.maintenance, paymentsOff: !!s.payments.off, flwAllMethods: !!s.payments.flwAllMethods,
    defaultBotSpaces: s.freeLimits.maxBots,
    turnstileSiteKey: s.turnstileSiteKey || '', altcha: false,
  });
}));
app.get('/api/altcha/challenge', (req, res) => fail(res, 'Altcha is disabled; the frontend box is not required.', 404));
app.post('/api/altcha/challenge', (req, res) => fail(res, 'Altcha is disabled; the frontend box is not required.', 404));
app.post('/api/altcha/verify', A(async (req, res) => ok(res, { verified: true })));

/* ───────────────────────────── onboarding ───────────────────────────── */
app.get('/api/onboarding/check-username', A(async (req, res) => {
  const u = String(req.query.u || req.query.username || '').trim();
  if (!validUsername(u)) return ok(res, { available: false, reason: '3–24 characters: letters, numbers, dot or underscore' });
  const taken = await q1('SELECT id FROM users WHERE usernameLower=?', [u.toLowerCase()]);
  return ok(res, { available: !taken, reason: taken ? 'That username is taken' : '' });
}));
app.get('/api/onboarding/check-number', A(async (req, res) => {
  const n = normalizePhone(req.query.n || req.query.number || '');
  if (n.length < 7) return ok(res, { available: false, reason: 'Enter the full number with country code' });
  const bound = await q1('SELECT id FROM users WHERE numberBound=?', [n]);
  return ok(res, { available: !bound, reason: bound ? 'That number is already bound to another account' : '' });
}));
app.get('/api/onboarding/info', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  return ok(res, { user: await selfUser(req.user), username: req.user.username, photo: req.user.photo || '/img/default_avatar.jpg', picture: req.user.photo || '/img/default_avatar.jpg' });
}));
app.post('/api/onboarding/complete', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const b = req.body || {};
  if (b.username && validUsername(b.username) && b.username.toLowerCase() !== req.user.usernameLower) {
    const taken = await q1('SELECT id FROM users WHERE usernameLower=?', [b.username.toLowerCase()]);
    if (taken) return fail(res, 'That username is taken');
    await run('UPDATE users SET username=?, usernameLower=? WHERE id=?', [b.username, b.username.toLowerCase(), req.user.id]);
  }
  if (b.firstName !== undefined) await run('UPDATE users SET firstName=? WHERE id=?', [String(b.firstName).slice(0, 40), req.user.id]);
  if (b.lastName !== undefined) await run('UPDATE users SET lastName=? WHERE id=?', [String(b.lastName).slice(0, 40), req.user.id]);
  if (b.photo) await run('UPDATE users SET photo=? WHERE id=?', [String(b.photo).slice(0, 300), req.user.id]);
  await run('UPDATE users SET onboarded=1, needsUsername=0 WHERE id=?', [req.user.id]);
  return ok(res, { user: await selfUser(await q1('SELECT * FROM users WHERE id=?', [req.user.id])) });
}));

/* ───────────────────────────── profile ───────────────────────────── */
app.post('/api/profile/edit', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const b = req.body || {};
  if (b.username !== undefined) {
    const un = String(b.username).trim();
    if (!validUsername(un)) return fail(res, 'Username must be 3–24 characters: letters, numbers, dot or underscore');
    if (un.toLowerCase() !== req.user.usernameLower) {
      if (await q1('SELECT id FROM users WHERE usernameLower=?', [un.toLowerCase()])) return fail(res, 'That username is taken');
      await run('UPDATE users SET username=?, usernameLower=? WHERE id=?', [un, un.toLowerCase(), req.user.id]);
    }
  }
  if (b.firstName !== undefined) await run('UPDATE users SET firstName=? WHERE id=?', [String(b.firstName).slice(0, 40), req.user.id]);
  if (b.lastName !== undefined) await run('UPDATE users SET lastName=? WHERE id=?', [String(b.lastName).slice(0, 40), req.user.id]);
  if (b.phone !== undefined) await run('UPDATE users SET phone=? WHERE id=?', [b.phone ? normalizePhone(b.phone) : null, req.user.id]);
  if (b.email !== undefined) await run('UPDATE users SET email=? WHERE id=?', [b.email ? String(b.email).trim().toLowerCase() : null, req.user.id]);
  const fresh = await q1('SELECT * FROM users WHERE id=?', [req.user.id]);
  return ok(res, { user: await selfUser(fresh) });
}));
app.post('/api/profile/update', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const b = req.body || {};
  if (b.bio !== undefined) await run('UPDATE users SET bio=? WHERE id=?', [String(b.bio).slice(0, 300), req.user.id]);
  if (b.firstName !== undefined) await run('UPDATE users SET firstName=? WHERE id=?', [String(b.firstName).slice(0, 40), req.user.id]);
  if (b.lastName !== undefined) await run('UPDATE users SET lastName=? WHERE id=?', [String(b.lastName).slice(0, 40), req.user.id]);
  if (b.hideLbBadge !== undefined) await run('UPDATE users SET hideLbBadge=? WHERE id=?', [b.hideLbBadge ? 1 : 0, req.user.id]);
  return ok(res, { user: await selfUser(await q1('SELECT * FROM users WHERE id=?', [req.user.id])) });
}));
app.post('/api/profile/photo', upload.single('photo'), A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  if (req.file && !/^image\/(png|jpe?g|webp|gif)$/.test(req.file.mimetype)) return fail(res, 'Choose a PNG, JPG, WEBP or GIF picture');
  const photo = pickImage(req, 'photo', 'avatars') || req.body.photo;
  if (!photo) return fail(res, 'Choose an image first');
  await run('UPDATE users SET photo=? WHERE id=?', [String(photo).slice(0, 300), req.user.id]);
  return ok(res, { photo });
}));
app.post('/api/profile/cover', upload.single('cover'), A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const cover = pickImage(req, 'cover', 'covers') || req.body.cover;
  if (!cover) return fail(res, 'Choose a cover image first');
  const coverAt = nowIso();
  await run('UPDATE users SET cover=?, coverAt=? WHERE id=?', [String(cover).slice(0, 300), coverAt, req.user.id]);
  return ok(res, { cover, coverAt });
}));
app.post('/api/profile/cover/remove', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('UPDATE users SET cover=NULL, coverAt=NULL WHERE id=?', [req.user.id]);
  return ok(res, { cover: null });
}));
app.post('/api/profile/privacy', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const b = req.body || {};
  const hide = b.hideBalance !== undefined ? b.hideBalance : b.hidden;
  await run('UPDATE users SET coinsHidden=? WHERE id=?', [hide ? 1 : 0, req.user.id]);
  return ok(res, { coinsHidden: !!hide });
}));
app.post('/api/profile/accent', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const c = String((req.body || {}).accentColor || '').slice(0, 20);
  if (c && !/^#?[0-9a-fA-F]{3,8}$/.test(c)) return fail(res, 'Pick a valid colour');
  await run('UPDATE users SET accentColor=? WHERE id=?', [c, req.user.id]);
  return ok(res, { accentColor: c });
}));
app.get('/api/profile/viewers', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const rows = await q(
    `SELECT v.viewerId AS id, v.createdAt, u.username, u.photo, u.firstName, u.lastName
     FROM viewers v JOIN users u ON u.id = v.viewerId WHERE v.userId = ? ORDER BY v.createdAt DESC LIMIT 50`, [req.user.id]);
  return ok(res, { count: rows.length, viewers: rows.map((r) => ({ id: r.id, username: r.username, photo: r.photo || '/img/default_avatar.jpg', name: [r.firstName, r.lastName].filter(Boolean).join(' ') || r.username, at: r.createdAt })) });
}));
app.post('/api/profile/delete-request', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const c = String((req.body || {}).confirm || '').trim().toLowerCase();
  if (c !== 'delete' && c !== 'delete my account') return fail(res, 'Type "delete" to confirm');
  await run('UPDATE users SET deletionRequestedAt=? WHERE id=?', [nowIso(), req.user.id]);
  return ok(res, { requested: true, at: nowIso() });
}));
app.post('/api/profile/delete-cancel', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('UPDATE users SET deletionRequestedAt=NULL WHERE id=?', [req.user.id]);
  return ok(res, { cancelled: true });
}));

/* API keys */
app.get('/api/me/apikeys', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const keys = await q('SELECT id,name,key,createdAt,lastUsedAt FROM api_keys WHERE userId=? ORDER BY createdAt DESC', [req.user.id]);
  return ok(res, { keys: keys.map((k) => ({ ...k, masked: k.key.slice(0, 6) + '…' + k.key.slice(-4) })), max: 5 });
}));
app.post('/api/me/apikeys', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const c = await count('SELECT COUNT(*) AS c FROM api_keys WHERE userId=?', [req.user.id]);
  if (c >= 5) return fail(res, 'You can keep up to 5 API keys');
  const key = 'eh_' + crypto.randomBytes(20).toString('hex');
  const id = uid('ak');
  await run('INSERT INTO api_keys (id,userId,name,key,createdAt) VALUES (?,?,?,?,?)', [id, req.user.id, String((req.body || {}).name || 'Key').slice(0, 40), key, nowIso()]);
  return ok(res, { key, id, list: await q('SELECT id,name,key,createdAt,lastUsedAt FROM api_keys WHERE userId=?', [req.user.id]) });
}));
app.delete('/api/me/apikeys/:id', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('DELETE FROM api_keys WHERE id=? AND userId=?', [req.params.id, req.user.id]);
  return ok(res, { deleted: true });
}));

/* phone number bind/unbind (premium number) */
app.post('/api/number/bind', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const n = normalizePhone((req.body || {}).number);
  if (n.length < 7) return fail(res, 'Enter a valid number with country code');
  const taken = await q1('SELECT id FROM users WHERE numberBound=? AND id<>?', [n, req.user.id]);
  if (taken) return fail(res, 'That number is already bound to another account');
  await run('UPDATE users SET numberBound=? WHERE id=?', [n, req.user.id]);
  return ok(res, { number: n, premium: isPremium(req.user) });
}));
app.post('/api/number/unbind', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('UPDATE users SET numberBound=NULL WHERE id=?', [req.user.id]);
  return ok(res, { number: null });
}));

/* ───────────────────────────── users / social ───────────────────────────── */
app.get('/api/users/search', A(async (req, res) => {
  const term = String(req.query.q || req.query.query || '').trim().toLowerCase();
  if (!term) return ok(res, { users: [] });
  const rows = await q(
    `SELECT id,username,firstName,lastName,photo,premiumUntil,coinsHidden FROM users
     WHERE banned=0 AND (usernameLower LIKE ? OR lower(email) LIKE ?) ORDER BY username ASC LIMIT 20`,
    [`%${term}%`, `${term}@%`]
  );
  return ok(res, { users: rows.map((u) => ({ id: u.id, username: u.username, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, photo: u.photo || '/img/default_avatar.jpg', premium: isPremium(u) })) });
}));
app.get('/api/users/:username', A(async (req, res) => {
  const u = await q1('SELECT * FROM users WHERE usernameLower=?', [String(req.params.username).toLowerCase()]);
  if (!u) return fail(res, 'User not found', 404);
  const viewer = req.user;
  if (viewer && viewer.id !== u.id) {
    await run('INSERT INTO viewers (userId,viewerId,createdAt) VALUES (?,?,?) ON CONFLICT(userId,viewerId) DO UPDATE SET createdAt=excluded.createdAt', [u.id, viewer.id, nowIso()]);
  }
  const following = viewer ? !!(await q1('SELECT 1 AS x FROM followers WHERE followerId=? AND followingId=?', [viewer.id, u.id])) : false;
  return ok(res, { user: { ...(await pubUser(u)), isFollowing: following, isSelf: !!viewer && viewer.id === u.id }, following, restricted: false });
}));
app.get('/api/users/:username/cover', A(async (req, res) => {
  const u = await q1('SELECT cover FROM users WHERE usernameLower=?', [String(req.params.username).toLowerCase()]);
  if (!u || !u.cover) return fail(res, 'No cover picture', 404);
  res.set('Cache-Control', 'no-cache');
  return res.redirect(u.cover);
}));
app.get('/api/avatar/:id', A(async (req, res) => {
  const u = await q1('SELECT photo FROM users WHERE id=?', [req.params.id]);
  res.set('Cache-Control', 'no-cache');
  return res.redirect((u && u.photo) || '/img/default_avatar.jpg');
}));
app.get('/api/users/:username/:kind', A(async (req, res) => {
  const u = await q1('SELECT * FROM users WHERE usernameLower=?', [String(req.params.username).toLowerCase()]);
  if (!u) return fail(res, 'User not found', 404);
  const kind = String(req.params.kind || '').toLowerCase();
  if (kind === 'followers') {
    const rows = await q('SELECT f.followerId AS id FROM followers f WHERE f.followingId=? ORDER BY f.createdAt DESC LIMIT 100', [u.id]);
    const out = [];
    for (const r of rows) { const x = await q1('SELECT * FROM users WHERE id=?', [r.id]); if (x) out.push(await pubUser(x)); }
    return ok(res, { users: out, followers: out });
  }
  if (kind === 'following') {
    const rows = await q('SELECT f.followingId AS id FROM followers f WHERE f.followerId=? ORDER BY f.createdAt DESC LIMIT 100', [u.id]);
    const out = [];
    for (const r of rows) { const x = await q1('SELECT * FROM users WHERE id=?', [r.id]); if (x) out.push(await pubUser(x)); }
    return ok(res, { users: out, following: out });
  }
  return fail(res, 'Unknown list', 404);
}));
app.post('/api/users/:username/follow', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to follow', 401);
  const u = await q1('SELECT * FROM users WHERE usernameLower=?', [String(req.params.username).toLowerCase()]);
  if (!u) return fail(res, 'User not found', 404);
  if (u.id === req.user.id) return fail(res, 'You cannot follow yourself');
  await run('INSERT OR IGNORE INTO followers (followerId,followingId,createdAt) VALUES (?,?,?)', [req.user.id, u.id, nowIso()]);
  await run('INSERT INTO notifications (id,userId,type,title,body,createdAt) VALUES (?,?,?,?,?,?)', [uid('nt'), u.id, 'follow', 'New follower', `@${req.user.username} followed you`, nowIso()]);
  return ok(res, { following: true, followers: await count('SELECT COUNT(*) AS c FROM followers WHERE followingId=?', [u.id]) });
}));
app.delete('/api/users/:username/follow', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const u = await q1('SELECT * FROM users WHERE usernameLower=?', [String(req.params.username).toLowerCase()]);
  if (!u) return fail(res, 'User not found', 404);
  await run('DELETE FROM followers WHERE followerId=? AND followingId=?', [req.user.id, u.id]);
  return ok(res, { following: false });
}));
app.post('/api/users/:id/like', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  await run('INSERT OR IGNORE INTO likes (userId,targetType,targetId,createdAt) VALUES (?,?,?,?)', [req.user.id, String((req.body || {}).type || 'user'), req.params.id, nowIso()]);
  return ok(res, { liked: true, likes: await count('SELECT COUNT(*) AS c FROM likes WHERE targetType=? AND targetId=?', [String((req.body || {}).type || 'user'), req.params.id]) });
}));
app.get('/api/referrer/:code', A(async (req, res) => {
  const u = await q1('SELECT username, photo FROM users WHERE referralCode=?', [req.params.code]);
  if (!u) return fail(res, 'Referral not found', 404);
  return ok(res, { username: u.username, photo: u.photo || '/img/default_avatar.jpg' });
}));

/* ───────────────────────────── coins / payments ───────────────────────────── */
function coinPackages() {
  if (process.env.COIN_PACKAGES_JSON) {
    try { return JSON.parse(process.env.COIN_PACKAGES_JSON); } catch (e) { /* fall through */ }
  }
  return [
    { id: 'c100', coins: 100, price: 500, currency: 'NGN', label: '100 coins' },
    { id: 'c300', coins: 300, price: 1400, currency: 'NGN', label: '300 coins' },
    { id: 'c700', coins: 700, price: 3000, currency: 'NGN', label: '700 coins' },
    { id: 'c1500', coins: 1500, price: 6000, currency: 'NGN', label: '1,500 coins' },
    { id: 'c5000', coins: 5000, price: 18000, currency: 'NGN', label: '5,000 coins' },
  ];
}
app.get('/api/coins/packages', A(async (req, res) => {
  const s = await getSiteSettings();
  const providers = [];
  if (process.env.KORAPAY_SECRET_KEY) providers.push('korapay');
  if (process.env.FLUTTERWAVE_SECRET_KEY) providers.push('flutterwave');
  if (process.env.PAYSTACK_SECRET_KEY) providers.push('paystack');
  return ok(res, { options: coinPackages(), packages: coinPackages(), providers, paymentLive: !!s.payments.live, paymentsOff: !s.payments.live || providers.length === 0 });
}));
app.post('/api/coins/hide', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const b = req.body || {};
  const hide = b.hidden !== undefined ? b.hidden : b.hide;
  await run('UPDATE users SET coinsHidden=? WHERE id=?', [hide ? 1 : 0, req.user.id]);
  return ok(res, { hidden: !!hide, coinsHidden: !!hide });
}));
app.get('/api/coins/balance', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  return ok(res, { coins: req.user.coins || 0, coinsHidden: !!req.user.coinsHidden });
}));
app.get('/api/coins/history', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const rows = await q('SELECT id,delta,reason,meta,balanceAfter,createdAt FROM coin_transactions WHERE userId=? ORDER BY createdAt DESC LIMIT 100', [req.user.id]);
  return ok(res, { items: rows.map((r) => ({ id: r.id, delta: r.delta, reason: r.reason, meta: r.meta ? JSON.parse(r.meta) : null, balanceAfter: r.balanceAfter, createdAt: r.createdAt })) });
}));
app.post('/api/coins/topup/initiate', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const s = await getSiteSettings();
  const providers = [process.env.KORAPAY_SECRET_KEY && 'korapay', process.env.FLUTTERWAVE_SECRET_KEY && 'flutterwave', process.env.PAYSTACK_SECRET_KEY && 'paystack'].filter(Boolean);
  if (!s.payments.live || !providers.length) return fail(res, 'Payments are not live on this server yet. Add a payment provider key in .env (KORAPAY_SECRET_KEY / FLUTTERWAVE_SECRET_KEY / PAYSTACK_SECRET_KEY) and set PAYMENTS_LIVE=true.', 503);
  const b = req.body || {};
  const pkg = coinPackages().find((p) => p.id === b.packageId || p.id === b.id || p.coins === Number(b.coins));
  if (!pkg) return fail(res, 'Choose a coin package');
  const ref = 'EH-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase();
  await run('INSERT INTO payments (id,userId,reference,provider,kind,amount,coins,status,meta,createdAt) VALUES (?,?,?,?,?,?,?,?,?,?)', [
    uid('pay'), req.user.id, ref, providers[0], 'coins', pkg.price, pkg.coins, 'pending', JSON.stringify({ packageId: pkg.id }), nowIso()]);
  return ok(res, { reference: ref, checkoutUrl: `${SITE_URL}/app.html?pay=${ref}`, provider: providers[0], payment: { reference: ref, amount: pkg.price, coins: pkg.coins } });
}));
app.get('/api/payments/open', A(async (req, res) => {
  const ref = String(req.query.reference || req.query.ref || '');
  const p = ref ? await q1('SELECT * FROM payments WHERE reference=?', [ref]) : null;
  if (!p) return fail(res, 'Payment not found', 404);
  return ok(res, { reference: p.reference, status: p.status, payment: p });
}));
app.get('/api/payments/status/:ref', A(async (req, res) => {
  const p = await q1('SELECT * FROM payments WHERE reference=?', [req.params.ref]);
  if (!p) return fail(res, 'Payment not found', 404);
  return ok(res, { status: p.status, reference: p.reference, coins: p.coins, months: p.months });
}));
app.get('/api/payments/receipt-image/:ref', A(async (req, res) => fail(res, 'Receipt images need a configured payment provider', 404)));
app.get('/api/coins/receipt-image/:ref', A(async (req, res) => fail(res, 'Receipt images need a configured payment provider', 404)));

/* redeem codes */
app.get('/api/redeem/peek', A(async (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  const c = code ? await q1('SELECT * FROM redeem_codes WHERE code=?', [code]) : null;
  if (!c || c.uses >= c.maxUses || (c.expiresAt && c.expiresAt < nowIso())) return fail(res, 'That code is not valid', 404);
  return ok(res, { code: c.code, type: c.type, value: c.value, usesLeft: c.maxUses - c.uses });
}));
app.post('/api/redeem', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to redeem a code', 401);
  const code = String((req.body || {}).code || '').trim().toUpperCase();
  const c = code ? await q1('SELECT * FROM redeem_codes WHERE code=?', [code]) : null;
  if (!c) return fail(res, 'That code is not valid', 404);
  if (c.uses >= c.maxUses) return fail(res, 'That code has already been used up');
  if (c.expiresAt && c.expiresAt < nowIso()) return fail(res, 'That code has expired');
  if (await q1('SELECT 1 AS x FROM redeem_uses WHERE code=? AND userId=?', [code, req.user.id])) return fail(res, 'You already used this code');
  await run('UPDATE redeem_codes SET uses = uses + 1 WHERE code=?', [code]);
  await run('INSERT INTO redeem_uses (code,userId,createdAt) VALUES (?,?,?)', [code, req.user.id, nowIso()]);
  if (c.type === 'coins') await addCoins(req.user.id, Number(c.value), 'redeem', { code });
  else if (c.type === 'premium' || c.type === 'days') {
    const until = new Date(Math.max(Date.now(), new Date(req.user.premiumUntil || 0).getTime()) + Number(c.value) * 86400000).toISOString();
    await run('UPDATE users SET premiumUntil=? WHERE id=?', [until, req.user.id]);
  } else if (c.type === 'spaces') await run('UPDATE users SET botSpaces = botSpaces + ? WHERE id=?', [Number(c.value), req.user.id]);
  return ok(res, { message: c.type === 'coins' ? `Added ${c.value} coins` : 'Code redeemed', type: c.type, value: c.value });
}));

/* ───────────────────────────── premium ───────────────────────────── */
const PREMIUM_MONTHS = [
  { months: 1, label: '1 month', price: Number(process.env.PREMIUM_PRICE_NGN || 2500) },
  { months: 3, label: '3 months', price: Number(process.env.PREMIUM_PRICE_NGN || 2500) * 3 * 0.9 },
  { months: 12, label: '1 year', price: Number(process.env.PREMIUM_PRICE_NGN || 2500) * 12 * 0.75 },
].map((p) => ({ ...p, price: Math.round(p.price) }));

app.get('/api/premium/check', A(async (req, res) => {
  const u = req.user || (req.query.number ? await q1('SELECT * FROM users WHERE numberBound=?', [normalizePhone(req.query.number)]) : null);
  return ok(res, { premium: isPremium(u), premiumUntil: u ? u.premiumUntil || null : null, until: u ? u.premiumUntil || null : null });
}));
app.get('/api/premium/overview', A(async (req, res) => {
  const u = req.user;
  return ok(res, {
    premium: isPremium(u), premiumUntil: u ? u.premiumUntil || null : null, options: PREMIUM_MONTHS,
    refillPrice: Number(process.env.PREMIUM_REFILL_PRICE || 300),
    benefits: ['Unlimited bot deploys', 'Channel react + poll vote', 'Premium badge', 'Priority servers', '200 bots', 'No ads'],
    paymentsOff: await getSiteSettings().then((x) => !!x.payments.off || !x.payments.live),
  });
}));
app.get('/api/premium/pay-info', A(async (req, res) => {
  const s = await getSiteSettings();
  return ok(res, { options: PREMIUM_MONTHS, premiumUntil: req.user ? req.user.premiumUntil || null : null, paymentsOff: !s.payments.live, premium: isPremium(req.user) });
}));
app.post('/api/premium/pay/initiate', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to upgrade', 401);
  const s = await getSiteSettings();
  if (!s.payments.live) return fail(res, 'Payments are not live yet on this server. Add a payment provider key and set PAYMENTS_LIVE=true in .env.', 503);
  const b = req.body || {};
  const months = Number(b.months || 1);
  const opt = PREMIUM_MONTHS.find((o) => o.months === months) || PREMIUM_MONTHS[0];
  const ref = 'EHP-' + Date.now().toString(36).toUpperCase();
  await run('INSERT INTO payments (id,userId,reference,provider,kind,amount,months,status,meta,createdAt) VALUES (?,?,?,?,?,?,?,?,?,?)', [
    uid('pay'), req.user.id, ref, 'korapay', 'premium', opt.price, opt.months, 'pending', JSON.stringify({ country: b.country || null, number: b.number || null, replace: !!b.replace }), nowIso()]);
  return ok(res, { reference: ref, checkoutUrl: `${SITE_URL}/app.html?pay=${ref}`, amount: opt.price, months: opt.months });
}));
app.post('/api/premium/refill/initiate', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const s = await getSiteSettings();
  if (!s.payments.live) return fail(res, { paymentsOff: true }, 503, { comingSoon: true });
  const ref = 'EHR-' + Date.now().toString(36).toUpperCase();
  await run('INSERT INTO payments (id,userId,reference,provider,kind,amount,status,meta,createdAt) VALUES (?,?,?,?,?,?,?,?,?)', [uid('pay'), req.user.id, ref, 'korapay', 'refill', 300, 'pending', JSON.stringify(req.body || {}), nowIso()]);
  return ok(res, { reference: ref, checkoutUrl: `${SITE_URL}/app.html?pay=${ref}` });
}));
app.post('/api/premium/activate', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const code = String((req.body || {}).code || '');
  // Activation only through an admin-issued redeem code or a paid reference.
  const c = code ? await q1('SELECT * FROM redeem_codes WHERE code=? AND type IN (?,?)', [code.toUpperCase(), 'premium', 'days']) : null;
  if (!c) return fail(res, 'Use a valid premium code or pay through the checkout page');
  if (c.uses >= c.maxUses) return fail(res, 'That code has already been used');
  await run('UPDATE redeem_codes SET uses = uses + 1 WHERE code=?', [c.code]);
  const until = new Date(Math.max(Date.now(), new Date(req.user.premiumUntil || 0).getTime()) + Number(c.value) * 86400000).toISOString();
  await run('UPDATE users SET premiumUntil=? WHERE id=?', [until, req.user.id]);
  return ok(res, { premium: true, premiumUntil: until });
}));
/* ══════════════════════════════════════════════════════════════════════════
   part 2/4 — deploy, WhatsApp pairing (Baileys), bot management, sessions,
   Heroku provisioning, stats, testimonials, bot commands
   ══════════════════════════════════════════════════════════════════════════ */

const heroku = new HerokuAPI(process.env.HEROKU_API_KEY || '', { region: process.env.HEROKU_REGION || 'eu' });
const fleet = adminFleet(app, { q, q1, run, count, ok, fail, A, requireAdmin, nowIso, uid, isPremium, getSiteSettings, heroku, normalizePhone, startedAt: Date.now() });
const botSockets = new Map(); // botId -> Baileys socket
const pairTokens = new Map(); // token -> expiresAt
const adTokens = new Map(); // (legacy) in-memory ad tokens for this process

let BA = null;
async function loadBaileys() {
  if (BA !== null) return BA;
  try {
    const mod = await import('@whiskeysockets/baileys');
    const d = mod.default || {};
    const mk = typeof mod.default === 'function' ? mod.default : (mod.makeWASocket || d.makeWASocket);
    BA = {
      makeWASocket: mk,
      useMultiFileAuthState: mod.useMultiFileAuthState || d.useMultiFileAuthState,
      fetchLatestBaileysVersion: mod.fetchLatestBaileysVersion || d.fetchLatestBaileysVersion,
      DisconnectReason: mod.DisconnectReason || d.DisconnectReason || {},
      Browsers: mod.Browsers || d.Browsers,
    };
    if (typeof BA.makeWASocket !== 'function' || typeof BA.useMultiFileAuthState !== 'function') BA = false;
  } catch (e) {
    BA = false;
  }
  return BA;
}
const silentLogger = { level: 'silent', trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return silentLogger; } };

async function setBot(botId, patch) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const args = keys.map((k) => patch[k]);
  args.push(nowIso(), botId);
  await run(`UPDATE bots SET ${sets}, updatedAt = ? WHERE id = ?`, args);
}
async function getBotById(id) { return q1('SELECT * FROM bots WHERE id=?', [id]); }

/**
 * Real WhatsApp pairing through Baileys.
 *  mode 'code' → requestPairingCode(number) → user enters the 8-char code in
 *                WhatsApp → Linked devices → Link with phone number
 *  mode 'qr'   → emits a QR string that /api/pair-qr returns for the frontend
 */
async function startPairing(bot, mode = 'code') {
  const lib = await loadBaileys();
  if (!lib) {
    throw new Error('WhatsApp pairing engine is not installed. Run: npm install @whiskeysockets/baileys — then restart the server.');
  }
  const dir = path.join(ROOT, 'bot-sessions', bot.id);
  fs.mkdirSync(dir, { recursive: true });
  const { state, saveCreds } = await lib.useMultiFileAuthState(dir);
  const ver = await lib.fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const sock = lib.makeWASocket({
    version: ver.version,
    auth: state,
    printQRInTerminal: false,
    logger: silentLogger,
    browser: lib.Browsers ? lib.Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '120.0'],
    markOnlineOnConnect: true,
    syncFullHistory: false,
  });
  botSockets.set(bot.id, sock);
  sock.ev.on('creds.update', saveCreds);
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WhatsApp did not answer. Try again in a moment.')), 30000);
    sock.ev.on('connection.update', (u) => {
      if (u.qr || u.connection === 'open') { clearTimeout(timer); resolve(); }
      if (u.connection === 'close') { clearTimeout(timer); reject(new Error('Could not connect to WhatsApp. Try again in a moment.')); }
    });
  });
  ready.catch(() => {}); // only awaited when a code is requested
  sock.ev.on('connection.update', async (u) => {
    try {
      if (u.qr) await setBot(bot.id, { qr: u.qr, status: 'pairing' });
      if (u.connection === 'open') {
        await setBot(bot.id, { status: 'connected', lastSeen: nowIso(), error: null, qr: null });
        const b = await getBotById(bot.id);
        if (b && b.userId) await run('UPDATE users SET botSpaces = CASE WHEN botSpaces < 1 THEN 1 ELSE botSpaces END WHERE id = ?', [b.userId]);
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
        if (code === 515) { // "restart required": WhatsApp sends this right after the code is accepted
          const again = await getBotById(bot.id);
          if (again) await startPairing({ ...again, pairingCode: 'linked' }, 'code');
          return;
        }
        const loggedOut = lib.DisconnectReason && code === lib.DisconnectReason.loggedOut;
        await setBot(bot.id, { status: 'offline', lastSeen: nowIso(), error: loggedOut ? 'Logged out from WhatsApp' : (code ? 'Disconnected (' + code + ')' : 'Disconnected') });
        if (loggedOut) botSockets.delete(bot.id);
      }
    } catch (e) { console.error('[pairing]', e.message); }
  });

  const number = normalizePhone(bot.number);
  if (mode === 'qr') {
    await setBot(bot.id, { status: 'pairing', qrToken: bot.qrToken || uid('qr'), mode: 'qr' });
    return { mode: 'qr', qrToken: bot.qrToken || null };
  }
  let code = bot.pairingCode;
  if (!code) {
    await ready;
    code = await sock.requestPairingCode(number);
    await setBot(bot.id, { pairingCode: code, status: 'pairing', mode: 'code' });
  }
  return { mode: 'code', pairingCode: code };
}

async function closeBot(botId) {
  const s = botSockets.get(botId);
  if (s) { try { s.end(undefined); } catch (e) {} botSockets.delete(botId); }
}

function botPublic(b) {
  return {
    id: b.id, number: b.number, appName: b.appName, server: b.server, status: b.status,
    pairingCode: b.pairingCode, qrToken: b.qrToken, createdAt: b.createdAt, lastSeen: b.lastSeen, error: b.error,
    settings: (() => { try { return JSON.parse(b.settings || '{}'); } catch (e) { return {}; } })(),
  };
}

/* pair token (the deploy screen asks for it before requesting a code) */
app.get('/api/pair-token', A(async (req, res) => {
  const token = crypto.randomBytes(18).toString('hex');
  pairTokens.set(token, Date.now() + 15 * 60 * 1000);
  // prune old tokens
  for (const [k, v] of pairTokens) if (v < Date.now()) pairTokens.delete(k);
  return ok(res, { token, turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '', expiresIn: 900 });
}));

app.post('/request-pairing', A(async (req, res) => {
  const b = req.body || {};
  const number = normalizePhone(b.phoneNumber || b.number);
  if (!/^\d{7,15}$/.test(number)) return fail(res, 'Enter your number with the country code, e.g. 2348012345678');
  if (b.pairToken && pairTokens.size && !pairTokens.has(b.pairToken)) return fail(res, 'Pairing token expired. Reload the page and try again.', 401);

  let user = req.user;
  if (!user && b.username) user = await q1('SELECT * FROM users WHERE usernameLower=?', [String(b.username).toLowerCase()]);
  if (!user) return fail(res, 'Sign in before deploying a bot', 401);
  if (user.banned) return fail(res, 'This account is suspended', 403);

  const s = await getSiteSettings();
  const mine = await q('SELECT * FROM bots WHERE userId=?', [user.id]);
  const limit = isPremium(user) ? 200 : Math.max(1, Number(s.freeLimits.maxBots || 1)) + Number(user.botSpaces || 0);
  const existingSame = await q1('SELECT * FROM bots WHERE userId=? AND number=?', [user.id, number]);
  if (!existingSame && mine.length >= limit) return fail(res, `You have reached your bot limit (${limit}). Buy a bot space or upgrade to Premium.`, 402, { limit });

  if (!existingSame) {
    const blocked = await fleet.pairingBlock(user);
    if (blocked) return fail(res, blocked, 409);
  }

  const mode = b.mode === 'qr' ? 'qr' : 'code';
  const appName = (process.env.BOT_APP_PREFIX || 'eh-bot') + '-' + number.slice(-4) + '-' + crypto.randomBytes(2).toString('hex');
  let bot = existingSame;
  if (bot) {
    await setBot(bot.id, { status: 'pairing', pairingCode: null, qr: null, error: null, mode, deviceId: b.deviceId || null });
  } else {
    const id = uid('bot');
    await run(
      `INSERT INTO bots (id,userId,number,appName,status,qrToken,settings,createdAt,updatedAt,deviceId,mode)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, user.id, number, appName, 'pairing', uid('qr'), '{}', nowIso(), nowIso(), b.deviceId || null, mode]
    );
    bot = await getBotById(id);
  }

  let result;
  try {
    result = await startPairing(bot, mode);
  } catch (e) {
    await setBot(bot.id, { status: 'offline', error: e.message });
    return fail(res, e.message, 503, { botId: bot.id });
  }
  return ok(res, {
    botId: bot.id,
    status: 'pairing',
    mode: result.mode,
    pairingCode: result.pairingCode || null,
    qrToken: result.qrToken || bot.qrToken,
    appName: bot.appName,
    number,
    message: result.mode === 'qr'
      ? 'Scan the QR in WhatsApp → Linked devices'
      : 'In WhatsApp: Settings → Linked devices → Link with phone number, then enter the code',
  });
}));

app.post('/api/pair-qr', A(async (req, res) => {
  const tok = String((req.body || {}).qrToken || req.query.qrToken || '');
  const bot = tok ? await q1('SELECT * FROM bots WHERE qrToken=?', [tok]) : null;
  if (!bot) return fail(res, 'Pairing session not found', 404);
  return ok(res, { qrToken: tok, qr: bot.qr || null, status: bot.status, pairingCode: bot.pairingCode || null });
}));

app.get('/api/my-bots', A(async (req, res) => {
  const dev = String(req.query.dev || req.query.deviceId || '');
  let rows = [];
  if (req.user) rows = await q('SELECT * FROM bots WHERE userId=? ORDER BY createdAt DESC', [req.user.id]);
  else if (dev) rows = await q('SELECT * FROM bots WHERE deviceId=? ORDER BY createdAt DESC', [dev]);
  return ok(res, { bots: rows.map(botPublic) });
}));

app.post('/api/bots/status', A(async (req, res) => {
  const b = req.body || {};
  const nums = Array.isArray(b.numbers) ? b.numbers.map(normalizePhone).filter(Boolean) : [];
  const rows = [];
  for (const n of nums) {
    let bot = req.user ? await q1('SELECT * FROM bots WHERE userId=? AND number=?', [req.user.id, n]) : null;
    if (!bot && b.deviceId) bot = await q1('SELECT * FROM bots WHERE deviceId=? AND number=?', [b.deviceId, n]);
    if (!bot) bot = await q1('SELECT * FROM bots WHERE number=? ORDER BY updatedAt DESC LIMIT 1', [n]);
    if (bot) rows.push(botPublic(bot));
  }
  return ok(res, { bots: rows });
}));

app.post('/api/bots/:id/restart', A(async (req, res) => {
  const bot = await getBotById(req.params.id);
  if (!bot) return fail(res, 'Bot not found', 404);
  if (!req.user || (bot.userId !== req.user.id && !req.user.isAdmin)) return fail(res, 'Not your bot', 403);
  try {
    if (process.env.HEROKU_API_KEY && bot.appName && process.env.HEROKU_API_KEY.trim()) {
      await heroku.restartAllDynos(bot.appName);
    } else {
      await closeBot(bot.id);
      await startPairing(bot, bot.mode === 'qr' ? 'qr' : 'code');
    }
    await setBot(bot.id, { status: 'starting', error: null });
    return ok(res, { botId: bot.id, status: 'starting' });
  } catch (e) { return fail(res, e.message, 502); }
}));

app.delete('/api/bots/:id', A(async (req, res) => {
  const bot = await getBotById(req.params.id);
  if (!bot) return fail(res, 'Bot not found', 404);
  if (!req.user || (bot.userId !== req.user.id && !req.user.isAdmin)) return fail(res, 'Not your bot', 403);
  await closeBot(bot.id);
  if (process.env.HEROKU_API_KEY && bot.appName) { try { await heroku.deleteApp(bot.appName); } catch (e) { /* app already gone */ } }
  await run('DELETE FROM bots WHERE id=?', [bot.id]);
  try { fs.rmSync(path.join(ROOT, 'bot-sessions', bot.id), { recursive: true, force: true }); } catch (e) {}
  return ok(res, { deleted: true });
}));

app.post('/api/bots/:id/settings', A(async (req, res) => {
  const bot = await getBotById(req.params.id);
  if (!bot) return fail(res, 'Bot not found', 404);
  if (!req.user || (bot.userId !== req.user.id && !req.user.isAdmin)) return fail(res, 'Not your bot', 403);
  const patch = (req.body && (req.body.settings || req.body)) || {};
  let cur = {};
  try { cur = JSON.parse(bot.settings || '{}'); } catch (e) {}
  const next = { ...cur, ...patch, updatedAt: nowIso() };
  await setBot(bot.id, { settings: JSON.stringify(next) });
  return ok(res, { settings: next });
}));

/* user-facing sessions list (home page stats + deploy tab) */
app.get('/sessions', A(async (req, res) => {
  const total = await count("SELECT COUNT(*) AS c FROM bots WHERE status IN ('connected','online')");
  const all = await count('SELECT COUNT(*) AS c FROM bots');
  const mine = req.user ? await q('SELECT * FROM bots WHERE userId=?', [req.user.id]) : [];
  return ok(res, {
    total, all,
    serverStats: { detectedServers: 1, serversLeft: Math.max(0, (process.env.BOT_SLOT_LIMIT ? Number(process.env.BOT_SLOT_LIMIT) : 500) - total), slots: Math.max(0, (process.env.BOT_SLOT_LIMIT ? Number(process.env.BOT_SLOT_LIMIT) : 500) - total) },
    sessions: mine.map(botPublic),
    server: process.env.HEROKU_REGION || 'eu',
  });
}));

app.delete('/session/:id', A(async (req, res) => {
  const bot = await getBotById(req.params.id);
  if (!bot) {
    // allow deleting by app name
    const b2 = await q1('SELECT * FROM bots WHERE appName=?', [req.params.id]);
    if (!b2) return fail(res, 'Session not found', 404);
    await closeBot(b2.id);
    await run('DELETE FROM bots WHERE id=?', [b2.id]);
    return ok(res, { deleted: 1, serversDeleted: 1 });
  }
  if (!req.user || (bot.userId !== req.user.id && !req.user.isAdmin)) return fail(res, 'Not your bot', 403);
  await closeBot(bot.id);
  if (process.env.HEROKU_API_KEY && bot.appName) { try { await heroku.deleteApp(bot.appName); } catch (e) {} }
  await run('DELETE FROM bots WHERE id=?', [bot.id]);
  return ok(res, { deleted: 1, serversDeleted: 1 });
}));

/* bot spaces / extra slots */
app.post('/api/spaces/buy', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  const price = Number(process.env.BOT_SPACE_PRICE || 500);
  const r = await spendCoins(req.user.id, price, 'bot-space', 'space');
  if (!r.ok) return fail(res, `You need ${price} coins. You have ${r.balance}.`, 402, { need: price });
  await run('UPDATE users SET botSpaces = botSpaces + 1 WHERE id=?', [req.user.id]);
  return ok(res, { spaces: (req.user.botSpaces || 0) + 1, coinsLeft: r.balance });
}));
app.post('/api/vv/buy', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  return fail(res, 'Verified-account purchases are disabled on this server', 400);
}));
app.post('/api/servers-full/report', A(async (req, res) => ok(res, { reported: true })));
app.post('/api/db-full/report', A(async (req, res) => ok(res, { reported: true })));

/* stats + testimonials + bot commands */
app.get('/api/stats/deploys', A(async (req, res) => {
  const total = await count('SELECT COUNT(*) AS c FROM bots');
  const online = await count("SELECT COUNT(*) AS c FROM bots WHERE status IN ('connected','online')");
  return ok(res, { success: true, deploys: total, total, online, users: await count('SELECT COUNT(*) AS c FROM users') });
}));
app.get('/api/testimonials', A(async (req, res) => {
  const rows = await q("SELECT u.username, u.photo, u.firstName, u.lastName, b.createdAt FROM bots b JOIN users u ON u.id=b.userId WHERE u.banned=0 ORDER BY b.createdAt DESC LIMIT 12");
  const testimonials = rows.map((r) => ({
    name: [r.firstName, r.lastName].filter(Boolean).join(' ') || r.username,
    username: r.username, photo: r.photo || '/img/default_avatar.jpg',
    text: 'Deployed my bot in seconds — pairing worked on the first try.',
    date: r.createdAt,
  }));
  return ok(res, { testimonials });
}));
app.get('/api/bot-commands', A(async (req, res) => {
  const cats = [
    { name: 'General', icon: 'fa-circle-info', commands: ['.menu', '.ping', '.help', '.owner', '.status', '.runtime', '.uptime'] },
    { name: 'Downloads', icon: 'fa-download', commands: ['.ytmp4', '.ytmp3', '.tiktok', '.ig', '.fb', '.play', '.song', '.instagram'] },
    { name: 'AI', icon: 'fa-robot', commands: ['.ai', '.gpt', '.imagine', '.remini', '.transcribe', '.tts'] },
    { name: 'Group', icon: 'fa-users', commands: ['.kick', '.add', '.promote', '.demote', '.mute', '.unmute', '.tagall', '.antilink', '.welcome'] },
    { name: 'Owner', icon: 'fa-crown', commands: ['.restart', '.shutdown', '.broadcast', '.setprefix', '.autoreact', '.anticall'] },
    { name: 'Sticker', icon: 'fa-face-smile', commands: ['.sticker', '.toimage', '.photo', '.attp', '.ttp'] },
  ];
  return ok(res, { cats, total: cats.reduce((n, c) => n + c.commands.length, 0) });
}));
/* ══════════════════════════════════════════════════════════════════════════
   part 3/4 — gifts, coin tips, weekly gift leaderboard, avatar decorations,
   spin / tasks / ad-coins, community chat, notifications, announcements,
   rewards, ratings, celebrations, push subscriptions, DM, reports
   ══════════════════════════════════════════════════════════════════════════ */

/* ───────────────────────────── gifts ───────────────────────────── */
async function catalogGifts() {
  const rows = await q('SELECT * FROM gifts_catalog WHERE active=1 ORDER BY sort ASC');
  return rows.map((g) => ({ id: g.id, name: g.name, price: g.price, layout: g.layout, mb: g.mb, top: g.top, thumb: g.thumb, anim: g.anim, sound: g.sound || null }));
}
app.get('/api/gifts/catalog', A(async (req, res) => {
  const s = await getSiteSettings();
  return ok(res, { fee: Number(s.giftFee || 0), gifts: await catalogGifts() });
}));
app.get('/api/gifts', A(async (req, res) => ok(res, { gifts: await catalogGifts() })));

app.post('/api/gifts/give', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to send gifts', 401);
  const b = req.body || {};
  const gift = await q1('SELECT * FROM gifts_catalog WHERE id=? AND active=1', [String(b.giftId)]);
  if (!gift) return fail(res, 'Gift not found', 404);
  const count = Math.max(1, Math.min(99, Number(b.count || 1)));
  const total = Number(gift.price) * count;
  let to = null;
  if (b.to) to = await q1('SELECT * FROM users WHERE usernameLower=?', [String(b.to).toLowerCase()]);
  if (!to) return fail(res, 'Choose who to send the gift to', 400);
  if (to.id === req.user.id) return fail(res, 'You cannot gift yourself');
  const r = await spendCoins(req.user.id, total, 'gift:' + gift.name, 'gift');
  if (!r.ok) return fail(res, `You need ${total} coins for this gift. You have ${r.balance}.`, 402, { need: total, balance: r.balance });
  const id = uid('ge');
  await run('INSERT INTO gift_events (id,giftId,fromUserId,toUserId,count,total,message,context,postId,createdAt) VALUES (?,?,?,?,?,?,?,?,?,?)', [
    id, gift.id, req.user.id, to.id, count, total, String(b.message || '').slice(0, 200), String(b.context || 'profile'), b.postId || null, nowIso()]);
  await run('INSERT INTO notifications (id,userId,type,title,body,icon,link,createdAt) VALUES (?,?,?,?,?,?,?,?)', [uid('nt'), to.id, 'gift', 'New gift 🎁', `@${req.user.username} sent you ${count}× ${gift.name}`, 'fa-gift', `#/gifts`, nowIso()]);
  return ok(res, { balance: r.balance, gift: { id, giftId: gift.id, name: gift.name, thumb: gift.thumb, anim: gift.anim, count, total, to: to.username, message: b.message || '' } });
}));

/* legacy coin tip used by profile.js: { toUsername, amount, message } */
app.post('/api/gifts/send', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to send coins', 401);
  const b = req.body || {};
  const amount = Math.floor(Number(b.amount));
  if (!(amount > 0)) return fail(res, 'Enter how many coins to send');
  const to = await q1('SELECT * FROM users WHERE usernameLower=?', [String(b.toUsername || b.to || '').toLowerCase()]);
  if (!to) return fail(res, 'That user does not exist', 404);
  if (to.id === req.user.id) return fail(res, 'You cannot send coins to yourself');
  const r = await spendCoins(req.user.id, amount, 'coin tip', 'tip');
  if (!r.ok) return fail(res, `You only have ${r.balance} coins`, 402, { need: amount });
  await addCoins(to.id, amount, 'received tip', { from: req.user.username });
  await run('INSERT INTO gift_tips (id,fromUserId,toUserId,amount,message,createdAt) VALUES (?,?,?,?,?,?)', [uid('tip'), req.user.id, to.id, amount, String(b.message || '').slice(0, 150), nowIso()]);
  await run('INSERT INTO notifications (id,userId,type,title,body,icon,createdAt) VALUES (?,?,?,?,?,?,?)', [uid('nt'), to.id, 'coins', 'You received coins', `@${req.user.username} sent you ${amount} coins`, 'fa-coins', nowIso()]);
  return ok(res, { balance: r.balance, sent: amount, to: to.username });
}));

app.get('/api/gifts/inbox', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to open your inbox', 401);
  const rows = await q(
    `SELECT e.*, g.name, g.thumb, g.anim, g.sound, u.username AS fromUsername, u.photo AS fromPhoto
     FROM gift_events e JOIN gifts_catalog g ON g.id=e.giftId JOIN users u ON u.id=e.fromUserId
     WHERE e.toUserId=? ORDER BY e.createdAt DESC LIMIT 100`, [req.user.id]);
  return ok(res, { gifts: rows.map((r) => ({ id: r.id, giftId: r.giftId, name: r.name, thumb: r.thumb, anim: r.anim, sound: r.sound, count: r.count, total: r.total, message: r.message, from: r.fromUsername, fromPhoto: r.fromPhoto || '/img/default_avatar.jpg', seen: !!r.seenByTo, createdAt: r.createdAt })) });
}));
app.post('/api/gifts/seen', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const b = req.body || {};
  const ids = Array.isArray(b.ids) ? b.ids : [];
  for (const id of ids) {
    await run('UPDATE gift_events SET seenByTo=1 WHERE id=? AND toUserId=?', [id, req.user.id]);
    await run('UPDATE gift_events SET seenByFrom=1 WHERE id=? AND fromUserId=?', [id, req.user.id]);
  }
  return ok(res, { seen: ids });
}));
app.get('/api/gifts/event/:id', A(async (req, res) => {
  const e = await q1(
    `SELECT e.*, g.name, g.thumb, g.anim, g.sound, fu.username AS fromUsername, tu.username AS toUsername
     FROM gift_events e JOIN gifts_catalog g ON g.id=e.giftId JOIN users fu ON fu.id=e.fromUserId JOIN users tu ON tu.id=e.toUserId
     WHERE e.id=?`, [req.params.id]);
  if (!e) return fail(res, 'Gift not found', 404);
  return ok(res, {
    gift: { id: e.id, giftId: e.giftId, name: e.name, thumb: e.thumb, anim: e.anim, sound: e.sound, count: e.count, total: e.total, message: e.message, from: e.fromUsername, to: e.toUsername, createdAt: e.createdAt },
    isSender: !!(req.user && e.fromUserId === req.user.id),
  });
}));
app.get('/api/gifts/profile/:username', A(async (req, res) => {
  const u = await q1('SELECT * FROM users WHERE usernameLower=?', [String(req.params.username).toLowerCase()]);
  if (!u) return fail(res, 'User not found', 404);
  const sent = await q("SELECT COUNT(*) AS c FROM gift_events WHERE fromUserId=?", [u.id]);
  const got = await q("SELECT COUNT(*) AS c FROM gift_events WHERE toUserId=?", [u.id]);
  const spent = await q1("SELECT COALESCE(SUM(total),0) AS s FROM gift_events WHERE fromUserId=?", [u.id]);
  const rows = await q(
    `SELECT e.*, g.name, g.thumb FROM gift_events e JOIN gifts_catalog g ON g.id=e.giftId WHERE e.toUserId=? OR e.fromUserId=? ORDER BY e.createdAt DESC LIMIT 20`,
    [u.id, u.id]);
  return ok(res, { level: Math.floor(Number(got.c || 0) / 5) + 1, sent: Number(sent.c || 0), received: Number(got.c || 0), spent: Number(spent.s || 0),
    gifts: rows.map((r) => ({ id: r.id, name: r.name, thumb: r.thumb, count: r.count, total: r.total, createdAt: r.createdAt })) });
}));
app.get('/api/gifts/post/:postId', A(async (req, res) => {
  const rows = await q('SELECT e.*, g.name, g.thumb FROM gift_events e JOIN gifts_catalog g ON g.id=e.giftId WHERE e.postId=? ORDER BY e.createdAt DESC', [req.params.postId]);
  return ok(res, { list: rows, gifts: rows });
}));
app.get('/api/gifts/ann-queue', A(async (req, res) => {
  const rows = await q(
    `SELECT e.*, g.name, g.thumb, g.anim, g.sound, u.username AS fromUsername FROM gift_events e
     JOIN gifts_catalog g ON g.id=e.giftId JOIN users u ON u.id=e.fromUserId
     WHERE e.seenByFrom=0 ORDER BY e.createdAt DESC LIMIT 20`);
  return ok(res, { gifts: rows.map((r) => ({ id: r.id, name: r.name, thumb: r.thumb, anim: r.anim, sound: r.sound, count: r.count, from: r.fromUsername, createdAt: r.createdAt })) });
}));
app.post('/api/gifts/:giftId/:action', A(async (req, res) => {
  const action = String(req.params.action || '').toLowerCase();
  const g = await q1('SELECT * FROM gifts_catalog WHERE id=?', [req.params.giftId]);
  if (!g) return fail(res, 'Gift not found', 404);
  return ok(res, { gift: g, action, done: true });
}));

/* ───────── weekly leaderboard: gifts + reacts + votes + decorations ───────── */
app.get('/api/gifts/leaderboard', A(async (req, res) => {
  const limit = Math.max(1, Math.min(100, Number(req.query.limit || 50)));
  const start = weekStartIso(), end = weekEndIso();
  const rows = await q(
    `SELECT s.userId, SUM(s.amount) AS spent,
            SUM(CASE WHEN s.kind='gift' THEN s.amount ELSE 0 END) AS gifts,
            SUM(CASE WHEN s.kind='react' THEN s.amount ELSE 0 END) AS reacts,
            SUM(CASE WHEN s.kind='vote' THEN s.amount ELSE 0 END) AS votes,
            SUM(CASE WHEN s.kind='decor' THEN s.amount ELSE 0 END) AS decorations
     FROM coin_spending s JOIN users u ON u.id = s.userId
     WHERE s.createdAt >= ? AND s.createdAt < ? AND u.banned = 0
     GROUP BY s.userId ORDER BY spent DESC LIMIT ?`, [start, end, limit]);
  // standard competition ranking (ties share a rank → DRAW)
  let list = [], rank = 0, prev = null;
  rows.forEach((r, i) => {
    const spent = Number(r.spent || 0);
    if (prev === null || spent !== prev) rank = i + 1;
    prev = spent;
    list.push({ rank, userId: r.userId, spent, gifts: Number(r.gifts || 0), reacts: Number(r.reacts || 0), votes: Number(r.votes || 0), decorations: Number(r.decorations || 0) });
  });
  const out = [];
  for (const row of list) {
    const u = await q1('SELECT id,username,firstName,lastName,photo,premiumUntil,hideLbBadge FROM users WHERE id=? AND banned=0', [row.userId]);
    if (!u) continue;
    out.push({ ...row, username: u.username, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, photo: u.photo || '/img/default_avatar.jpg', premium: isPremium(u), hideLbBadge: !!u.hideLbBadge });
  }
  const me = req.user ? out.find((x) => x.userId === req.user.id) : null;
  return ok(res, {
    list: out, badgePlaces: 10, me: me || null,
    now: nowIso(), resetsAt: end, resetsAtLocal: new Date(end).toString(),
    weekStart: start, total: out.length, period: req.query.period || 'weekly',
  });
}));

/* ───────────────────────────── avatar decorations ───────────────────────────── */
app.get('/api/decor', A(async (req, res) => {
  const rows = await q('SELECT id,name,price FROM decorations ORDER BY sort ASC');
  let owned = [];
  if (req.user) owned = (await q('SELECT decorId, equipped FROM user_decorations WHERE userId=?', [req.user.id])).map((r) => ({ id: r.decorId, equipped: !!r.equipped }));
  return ok(res, { list: rows, owned, count: rows.length, wearing: (owned.find((o) => o.equipped) || {}).id || null });
}));
app.get('/api/decor/map', A(async (req, res) => {
  const rows = await q('SELECT ud.userId, ud.decorId, u.username FROM user_decorations ud JOIN users u ON u.id = ud.userId WHERE ud.equipped=1');
  const u = {};
  for (const r of rows) u[r.username] = r.decorId;
  return ok(res, { u, v: Date.now() });
}));
app.post('/api/decor/buy', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to buy decorations', 401);
  const id = String((req.body || {}).id || '');
  const d = await q1('SELECT * FROM decorations WHERE id=?', [id]);
  if (!d) return fail(res, 'Decoration not found', 404);
  if (await q1('SELECT 1 AS x FROM user_decorations WHERE userId=? AND decorId=?', [req.user.id, id])) return fail(res, 'You already own this decoration');
  const price = Number(d.price || 1);
  const r = await spendCoins(req.user.id, price, 'decoration:' + d.name, 'decor', d.id);
  if (!r.ok) return fail(res, `You need ${price} coins. You have ${r.balance}.`, 402, { need: price });
  await run('INSERT INTO user_decorations (userId,decorId,equipped,boughtAt) VALUES (?,?,0,?)', [req.user.id, id, nowIso()]);
  return ok(res, { owned: id, coinsLeft: r.balance, balance: r.balance });
}));
app.post('/api/decor/wear', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to wear decorations', 401);
  const id = String((req.body || {}).id || '');
  if (!id || id === 'none' || id === 'null') {
    await run('UPDATE user_decorations SET equipped=0 WHERE userId=?', [req.user.id]);
    await run('UPDATE users SET accentColor=accentColor WHERE id=?', [req.user.id]);
    return ok(res, { wearing: null, decor: null });
  }
  const own = await q1('SELECT * FROM user_decorations WHERE userId=? AND decorId=?', [req.user.id, id]);
  if (!own) return fail(res, 'Buy this decoration first', 403);
  await run('UPDATE user_decorations SET equipped=0 WHERE userId=?', [req.user.id]);
  await run('UPDATE user_decorations SET equipped=1 WHERE userId=? AND decorId=?', [req.user.id, id]);
  return ok(res, { wearing: id, decor: id });
}));

/* ───────────────────────────── spin / tasks / ad coins ───────────────────────────── */
const SPIN_SEGMENTS = [
  { id: 0, label: '10 coins', coins: 10 }, { id: 1, label: '25 coins', coins: 25 }, { id: 2, label: '50 coins', coins: 50 },
  { id: 3, label: '100 coins', coins: 100 }, { id: 4, label: '5 coins', coins: 5 }, { id: 5, label: '250 coins', coins: 250 },
  { id: 6, label: '15 coins', coins: 15 }, { id: 7, label: '500 coins', coins: 500 },
];
const DAILY_TASKS = [
  { id: 'daily-spin', title: 'Spin the wheel', reward: 20, icon: 'fa-dharmachakra' },
  { id: 'daily-visit', title: 'Visit the site today', reward: 10, icon: 'fa-location-dot' },
  { id: 'daily-share', title: 'Share with a friend', reward: 15, icon: 'fa-share-nodes' },
];
app.get('/api/tasks', A(async (req, res) => {
  const s = await getSiteSettings();
  const done = req.user ? (await q('SELECT taskId FROM task_completions WHERE userId=?', [req.user.id])).map((r) => r.taskId) : [];
  return ok(res, {
    tasks: DAILY_TASKS.map((t) => ({ ...t, done: done.includes(t.id) })),
    spinPerDay: s.freeLimits.spinPerDay || 3,
    spinsToday: req.user ? (req.user.spinDay === nowIso().slice(0, 10) ? req.user.spinsToday || 0 : 0) : 0,
    segments: SPIN_SEGMENTS,
  });
}));
app.post('/api/tasks/complete', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to claim task rewards', 401);
  const task = DAILY_TASKS.find((t) => t.id === String((req.body || {}).taskId || ''));
  if (!task) return fail(res, 'Task not found', 404);
  if (await q1('SELECT 1 AS x FROM task_completions WHERE userId=? AND taskId=?', [req.user.id, task.id])) return fail(res, 'Task already completed');
  await run('INSERT INTO task_completions (userId,taskId,createdAt) VALUES (?,?,?)', [req.user.id, task.id, nowIso()]);
  const coins = await addCoins(req.user.id, task.reward, 'task:' + task.id);
  return ok(res, { reward: task.reward, coins, taskId: task.id });
}));
app.post('/api/tasks/social', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  return ok(res, { social: String((req.body || {}).id || ''), done: true });
}));
app.post('/api/tasks/visited', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  await run('INSERT OR IGNORE INTO task_completions (userId,taskId,createdAt) VALUES (?,?,?)', [req.user.id, 'daily-visit', nowIso()]);
  return ok(res, { visited: true });
}));
app.post('/api/spin', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to spin', 401);
  const today = nowIso().slice(0, 10);
  const spinsToday = req.user.spinDay === today ? Number(req.user.spinsToday || 0) : 0;
  const s = await getSiteSettings();
  const max = Number(s.freeLimits.spinPerDay || 3);
  if (spinsToday >= max) return ok(res, { needAd: true, error: 'No free spins left today — watch an ad for another spin', spinsToday, max });
  const seg = SPIN_SEGMENTS[Math.floor(Math.random() * SPIN_SEGMENTS.length)];
  const coins = await addCoins(req.user.id, seg.coins, 'spin');
  await run('INSERT INTO spins (id,userId,segment,reward,createdAt) VALUES (?,?,?,?,?)', [uid('sp'), req.user.id, String(seg.id), seg.coins, nowIso()]);
  await run('UPDATE users SET spinDay=?, spinsToday=? WHERE id=?', [today, spinsToday + 1, req.user.id]);
  return ok(res, { segment: seg.id, label: seg.label, reward: seg.coins, coins, spinsToday: spinsToday + 1, max });
}));
function adTokenStart(userId, kind) {
  const token = crypto.randomBytes(12).toString('hex');
  adTokens.set(token, { userId, kind, createdAt: Date.now(), used: false });
  run('INSERT INTO ad_tokens (token,userId,kind,createdAt,expiresAt) VALUES (?,?,?,?,?)', [token, userId, kind, nowIso(), new Date(Date.now() + 15 * 60 * 1000).toISOString()]).catch(() => {});
  return token;
}
async function adTokenFinish(token, kind) {
  const mem = adTokens.get(token);
  if (mem && !mem.used && mem.kind === kind && Date.now() - mem.createdAt < 15 * 60 * 1000) { mem.used = true; return mem; }
  const row = token ? await q1('SELECT * FROM ad_tokens WHERE token=? AND kind=? AND usedAt IS NULL', [token, kind]) : null;
  if (!row) return null;
  await run('UPDATE ad_tokens SET usedAt=? WHERE token=?', [nowIso(), token]);
  return { userId: row.userId, kind: row.kind };
}
const AD_REWARD = 10;
app.post('/api/spin/ad/start', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  return ok(res, { token: adTokenStart(req.user.id, 'spin'), wait: 5 });
}));
app.post('/api/spin/ad/finish', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const t = await adTokenFinish(String((req.body || {}).token || ''), 'spin');
  if (!t) return fail(res, 'Ad was not completed', 400);
  const coins = await addCoins(req.user.id, 25, 'spin-ad');
  return ok(res, { coins, reward: 25, wait: 0 });
}));
app.post('/api/spin/ad/cancel', A(async (req, res) => ok(res, { cancelled: true })));
app.post('/api/adcoin/start', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const s = await getSiteSettings();
  const today = nowIso().slice(0, 10);
  const used = await count('SELECT COUNT(*) AS c FROM coin_transactions WHERE userId=? AND reason=? AND createdAt LIKE ?', [req.user.id, 'adcoin', today + '%']);
  const max = Number(s.freeLimits.adCoinsPerDay || 10);
  return ok(res, { token: adTokenStart(req.user.id, 'adcoin'), done: used, left: Math.max(0, max - used), max });
}));
app.post('/api/adcoin/finish', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const t = await adTokenFinish(String((req.body || {}).token || ''), 'adcoin');
  if (!t) return fail(res, 'Ad was not completed', 400);
  const coins = await addCoins(req.user.id, AD_REWARD, 'adcoin');
  return ok(res, { adcoin: AD_REWARD, earned: AD_REWARD, coins, wait: 0 });
}));
app.post('/api/adcoin/cancel', A(async (req, res) => ok(res, { cancelled: true })));

/* ───────────────────────────── community chat ───────────────────────────── */
function msgOut(m, u) {
  return { id: m.id, text: m.text, image: m.image || null, replyTo: m.replyTo || null, pinned: !!m.pinned, views: m.views || 0,
    reactions: (() => { try { return JSON.parse(m.reactions || '{}'); } catch (e) { return {}; } })(),
    createdAt: m.createdAt, user: { id: u.id, username: u.username, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, photo: u.photo || '/img/default_avatar.jpg', premium: isPremium(u) } };
}
app.get('/api/community/messages', A(async (req, res) => {
  const before = String(req.query.before || '');
  const rows = before
    ? await q('SELECT * FROM community_messages WHERE deleted=0 AND createdAt < ? ORDER BY createdAt DESC LIMIT 40', [before])
    : await q('SELECT * FROM community_messages WHERE deleted=0 ORDER BY createdAt DESC LIMIT 40');
  const msgs = [];
  for (const m of rows.reverse()) { const u = await q1('SELECT * FROM users WHERE id=?', [m.userId]); if (u) msgs.push(msgOut(m, u)); }
  return ok(res, { messages: msgs, hasMore: rows.length >= 40 });
}));
app.get('/api/community/since', A(async (req, res) => {
  const after = String(req.query.after || '');
  const rows = await q('SELECT * FROM community_messages WHERE deleted=0 AND createdAt > ? ORDER BY createdAt ASC LIMIT 100', [after]);
  const msgs = [];
  for (const m of rows) { const u = await q1('SELECT * FROM users WHERE id=?', [m.userId]); if (u) msgs.push(msgOut(m, u)); }
  return ok(res, { messages: msgs, hasMore: false });
}));
app.get('/api/community/live', A(async (req, res) => {
  const minutes = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  return ok(res, { online: await count('SELECT COUNT(*) AS c FROM users WHERE lastSeen > ?', [minutes]), typing: [], typers: [] });
}));
app.get('/api/community/unread', A(async (req, res) => {
  const since = String(req.query.since || '');
  return ok(res, { count: since ? await count('SELECT COUNT(*) AS c FROM community_messages WHERE createdAt > ?', [since]) : 0 });
}));
app.get('/api/community/pinned', A(async (req, res) => {
  const rows = await q('SELECT * FROM community_messages WHERE pinned=1 AND deleted=0 ORDER BY createdAt DESC LIMIT 10');
  const msgs = [];
  for (const m of rows) { const u = await q1('SELECT * FROM users WHERE id=?', [m.userId]); if (u) msgs.push(msgOut(m, u)); }
  return ok(res, { messages: msgs });
}));
app.get('/api/community/stickers', A(async (req, res) => {
  const packs = ['/img/logo/logo.png', '/img/coin.webp'];
  return ok(res, { stickers: packs.map((s, i) => ({ id: 'st' + i, src: s, name: 'Sticker ' + (i + 1) })) });
}));
app.get('/api/community/people', A(async (req, res) => {
  const term = `%${String(req.query.q || '').toLowerCase()}%`;
  const rows = await q('SELECT * FROM users WHERE banned=0 AND usernameLower LIKE ? ORDER BY lastSeen DESC LIMIT 30', [term]);
  return ok(res, { users: rows.map((u) => ({ id: u.id, username: u.username, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, photo: u.photo || '/img/default_avatar.jpg' })) });
}));
app.post('/api/community/message', upload.single('image'), A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to post in the community', 401);
  const b = req.body || {};
  const text = String(b.text || '').slice(0, 1000).trim();
  const image = pickImage(req, null, 'avatars');
  if (!text && !image) return fail(res, 'Write something first');
  const id = uid('cm');
  await run('INSERT INTO community_messages (id,userId,text,image,replyTo,createdAt) VALUES (?,?,?,?,?,?)', [id, req.user.id, text, image, b.replyTo || null, nowIso()]);
  const m = await q1('SELECT * FROM community_messages WHERE id=?', [id]);
  return ok(res, { message: msgOut(m, req.user) });
}));
app.put('/api/community/message/:id', A(async (req, res) => {
  const m = await q1('SELECT * FROM community_messages WHERE id=?', [req.params.id]);
  if (!m) return fail(res, 'Message not found', 404);
  if (!req.user || (m.userId !== req.user.id && !req.user.isAdmin)) return fail(res, 'Not your message', 403);
  const text = String((req.body || {}).text || '').slice(0, 1000);
  await run('UPDATE community_messages SET text=? WHERE id=?', [text, m.id]);
  return ok(res, { text, tex: text });
}));
app.delete('/api/community/message/:id', A(async (req, res) => {
  const m = await q1('SELECT * FROM community_messages WHERE id=?', [req.params.id]);
  if (!m) return fail(res, 'Message not found', 404);
  if (!req.user || (m.userId !== req.user.id && !req.user.isAdmin)) return fail(res, 'Not your message', 403);
  await run('UPDATE community_messages SET deleted=1 WHERE id=?', [m.id]);
  return ok(res, { deleted: true });
}));
app.post('/api/community/react', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const b = req.body || {};
  const m = await q1('SELECT * FROM community_messages WHERE id=?', [String(b.id || '')]);
  if (!m) return fail(res, 'Message not found', 404);
  let rx = {}; try { rx = JSON.parse(m.reactions || '{}'); } catch (e) {}
  const emoji = String(b.emoji || '👍');
  rx[emoji] = Array.isArray(rx[emoji]) ? rx[emoji] : [];
  if (rx[emoji].includes(req.user.id)) rx[emoji] = rx[emoji].filter((x) => x !== req.user.id);
  else { rx[emoji].push(req.user.id); const r = await spendCoins(req.user.id, 1, 'react', 'react', m.id); if (!r.ok) return fail(res, 'You need coins to react', 402); }
  await run('UPDATE community_messages SET reactions=? WHERE id=?', [JSON.stringify(rx), m.id]);
  return ok(res, { reactions: rx, react: emoji });
}));
app.post('/api/community/read', A(async (req, res) => ok(res, { at: (req.body || {}).at || nowIso() })));
app.post('/api/community/typing', A(async (req, res) => ok(res, { typing: true })));
app.get('/api/community/status', A(async (req, res) => ok(res, { open: true, online: await count('SELECT COUNT(*) AS c FROM users WHERE lastSeen > ?', [new Date(Date.now() - 5 * 60000).toISOString()]) })));
app.get('/api/community/myviews', A(async (req, res) => ok(res, { views: {} })));
app.get('/api/community/translate/:text', A(async (req, res) => ok(res, { text: String(req.params.text || ''), from: 'auto' })));

/* ───────────────────────────── notifications / announcements ───────────────────────────── */
app.get('/api/notifications', A(async (req, res) => {
  if (!req.user) return ok(res, { notifications: [], unread: 0 });
  const rows = await q('SELECT * FROM notifications WHERE userId=? ORDER BY createdAt DESC LIMIT 60', [req.user.id]);
  return ok(res, { notifications: rows, unread: rows.filter((r) => !r.read).length });
}));
app.post('/api/notifications/read', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('UPDATE notifications SET read=1 WHERE userId=?', [req.user.id]);
  const rows = await q('SELECT * FROM notifications WHERE userId=? ORDER BY createdAt DESC LIMIT 60', [req.user.id]);
  return ok(res, { notifications: rows });
}));
app.delete('/api/notifications/:id', A(async (req, res) => {
  if (!req.user) return fail(res, 'Not signed in', 401);
  await run('DELETE FROM notifications WHERE id=? AND userId=?', [req.params.id, req.user.id]);
  return ok(res, { deleted: true });
}));
app.get('/api/announcements', A(async (req, res) => {
  const rows = await q('SELECT * FROM announcements WHERE active=1 ORDER BY createdAt DESC LIMIT 30');
  const changelog = await (async () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'changelog.json'), 'utf8')).changelog; } catch (e) { return []; } })();
  return ok(res, { announcements: rows, changelog });
}));
app.get('/api/ann/posts', A(async (req, res) => {
  const rows = await q('SELECT * FROM announcements WHERE active=1 ORDER BY createdAt DESC LIMIT 30');
  const posts = [];
  for (const r of rows) posts.push({ id: r.id, text: r.body, title: r.title, image: r.image, canComment: true, seen: false, createdAt: r.createdAt, author: 'SONIC PRO' });
  return ok(res, { posts, canPost: !!(req.user && req.user.isAdmin), more: false });
}));
app.get('/api/ann/unread', A(async (req, res) => ok(res, { count: await count('SELECT COUNT(*) AS c FROM announcements WHERE active=1') })));
app.post('/api/ann/unread', A(async (req, res) => ok(res, { count: 0 })));
app.post('/api/ann/seen', A(async (req, res) => ok(res, { seen: true })));

/* ───────────────────────────── rewards / ratings / celebration ───────────────────────────── */
app.post('/api/rewards/claim', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to claim rewards', 401);
  const kind = String((req.body || {}).kind || 'daily');
  if (kind === 'daily') {
    const today = nowIso().slice(0, 10);
    if (req.user.lastClaimAt && req.user.lastClaimAt.slice(0, 10) === today) return fail(res, 'You already claimed today', 400);
    const amt = 25;
    const coins = await addCoins(req.user.id, amt, 'daily-reward');
    await run('UPDATE users SET lastClaimAt=? WHERE id=?', [nowIso(), req.user.id]);
    return ok(res, { added: amt, coins, kind });
  }
  return fail(res, 'Unknown reward', 404);
}));
app.post('/api/rewards/dismiss', A(async (req, res) => ok(res, { dismissed: true })));
app.get('/api/app/claim-coin', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to claim', 401);
  const today = nowIso().slice(0, 10);
  if (req.user.lastClaimAt && req.user.lastClaimAt.slice(0, 10) === today) return ok(res, { claimed: false, coins: req.user.coins || 0, at: req.user.lastClaimAt });
  const coins = await addCoins(req.user.id, 15, 'app-claim');
  await run('UPDATE users SET lastClaimAt=? WHERE id=?', [nowIso(), req.user.id]);
  return ok(res, { claimed: true, added: 15, coins });
}));
app.post('/api/rating', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in to rate', 401);
  const b = req.body || {};
  const stars = Math.max(1, Math.min(5, Number(b.stars || 5)));
  await run('INSERT INTO ratings (id,userId,stars,comment,feature,createdAt) VALUES (?,?,?,?,?,?)', [uid('rt'), req.user.id, stars, String(b.comment || '').slice(0, 500), String(b.feature || '').slice(0, 60), nowIso()]);
  return ok(res, { rated: true, stars });
}));
app.post('/api/rating/dismiss', A(async (req, res) => ok(res, { dismissed: true })));
app.get('/api/celebration/active', A(async (req, res) => {
  const rows = await q('SELECT * FROM announcements WHERE popup=1 AND active=1 ORDER BY createdAt DESC LIMIT 1');
  const r = rows[0];
  return ok(res, { celebration: r ? { id: r.id, title: r.title, body: r.body, image: r.image } : null });
}));
app.get('/api/celebration/claim', A(async (req, res) => ok(res, { claimed: false })));
app.get('/api/celebration/dismiss', A(async (req, res) => ok(res, { dismissed: true })));
app.get('/api/popups/pending', A(async (req, res) => {
  const rows = await q('SELECT * FROM announcements WHERE popup=1 AND active=1 ORDER BY createdAt DESC LIMIT 1');
  const r = rows[0];
  return ok(res, { celebration: r ? { id: r.id, title: r.title, body: r.body, image: r.image } : null });
}));
app.get('/api/popups/seen', A(async (req, res) => ok(res, { seen: true })));

/* ───────────────────────────── push subscriptions ───────────────────────────── */
app.post('/api/push/key', A(async (req, res) => ok(res, { publicKey: process.env.VAPID_PUBLIC_KEY || null })));
app.post('/api/push/subscribe', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const sub = (req.body || {}).subscription;
  if (!sub || !sub.endpoint) return fail(res, 'Missing push subscription');
  await run('INSERT INTO push_subs (id,userId,endpoint,subscription,createdAt) VALUES (?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription, userId=excluded.userId', [uid('ps'), req.user.id, sub.endpoint, JSON.stringify(sub), nowIso()]);
  return ok(res, { subscribed: true });
}));
app.post('/api/push/unsubscribe', A(async (req, res) => {
  const ep = String((req.body || {}).endpoint || '');
  if (ep) await run('DELETE FROM push_subs WHERE endpoint=?', [ep]);
  return ok(res, { unsubscribed: true });
}));

/* ───────────────────────────── direct messages (admin support inbox) ───────────────────────────── */
app.get('/api/dm/admins', A(async (req, res) => {
  const rows = await q('SELECT id,username,firstName,lastName,photo FROM users WHERE isAdmin=1 LIMIT 10');
  const admins = rows.map((u) => ({ id: u.id, username: u.username, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, photo: u.photo || '/img/default_avatar.jpg' }));
  return ok(res, { admins, admin: admins[0] || null });
}));
app.get('/api/dm/unread', A(async (req, res) => {
  if (!req.user) return ok(res, { count: 0 });
  const c = await count('SELECT COUNT(*) AS c FROM dm_messages WHERE toUserId=? AND readAt IS NULL', [req.user.id]);
  return ok(res, { count: c });
}));
app.get('/api/dm/inbox', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const rows = req.user.isAdmin
    ? await q('SELECT * FROM dm_messages WHERE toUserId=? AND isAdmin=1 ORDER BY createdAt DESC LIMIT 100', [req.user.id])
    : await q('SELECT * FROM dm_messages WHERE fromUserId=? OR toUserId=? ORDER BY createdAt DESC LIMIT 100', [req.user.id, req.user.id]);
  return ok(res, { messages: rows, allUnread: rows.filter((m) => !m.readAt && m.toUserId === req.user.id).length, admin: req.user.isAdmin });
}));
app.post('/api/dm/send', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const b = req.body || {};
  const to = b.to ? await q1('SELECT * FROM users WHERE id=?', [b.to]) : null;
  if (!to) return fail(res, 'Choose who to message', 404);
  const id = uid('dm');
  await run('INSERT INTO dm_messages (id,fromUserId,toUserId,isAdmin,text,image,replyTo,createdAt) VALUES (?,?,?,?,?,?,?,?)', [id, req.user.id, to.id, to.isAdmin ? 1 : 0, String(b.text || '').slice(0, 1000), b.image || null, b.replyTo || null, nowIso()]);
  return ok(res, { id, sent: true });
}));
app.get('/api/dm/thread', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const withId = String(req.query.with || req.query.vis || '');
  const peer = withId ? await q1('SELECT * FROM users WHERE id=?', [withId]) : null;
  const rows = peer ? await q('SELECT * FROM dm_messages WHERE (fromUserId=? AND toUserId=?) OR (fromUserId=? AND toUserId=?) ORDER BY createdAt ASC', [req.user.id, peer.id, peer.id, req.user.id]) : [];
  if (peer && req.query.mark) await run('UPDATE dm_messages SET readAt=? WHERE toUserId=? AND fromUserId=? AND readAt IS NULL', [nowIso(), req.user.id, peer.id]);
  return ok(res, { messages: rows, peer: peer ? { id: peer.id, username: peer.username, photo: peer.photo || '/img/default_avatar.jpg' } : null, myReadAt: nowIso(), peerReadAt: null });
}));
app.post('/api/dm/seen', A(async (req, res) => {
  if (req.user) await run('UPDATE dm_messages SET readAt=? WHERE toUserId=? AND readAt IS NULL', [nowIso(), req.user.id]);
  return ok(res, { seen: true });
}));
app.post('/api/dm/react', A(async (req, res) => ok(res, { reactions: {}, done: true })));
app.post('/api/dm/typing', A(async (req, res) => ok(res, { typing: true })));
app.get('/api/dm/typing', A(async (req, res) => ok(res, { typing: [] })));
app.post('/api/dm/end', A(async (req, res) => ok(res, { ended: true })));
app.post('/api/dm/report', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  await run('INSERT INTO reports (id,userId,targetType,targetId,reason,createdAt) VALUES (?,?,?,?,?,?)', [uid('rp'), req.user.id, 'dm', String((req.body || {}).to || ''), String((req.body || {}).reason || ''), nowIso()]);
  return ok(res, { reported: true });
}));
app.post('/api/report', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const b = req.body || {};
  await run('INSERT INTO reports (id,userId,targetType,targetId,reason,createdAt) VALUES (?,?,?,?,?,?)', [uid('rp'), req.user.id, String(b.type || 'general'), String(b.id || ''), String(b.reason || ''), nowIso()]);
  return ok(res, { reported: true });
}));
/* ══════════════════════════════════════════════════════════════════════════
   part 4/4 — admin panel API, managebot, services (channel react / poll),
   followers orders, botsite, misc, static hosting, 404 + error handlers, boot
   ══════════════════════════════════════════════════════════════════════════ */

/* ───────────────────────────── admin ───────────────────────────── */
app.get('/api/admin/users', requireAdmin, A(async (req, res) => {
  const term = `%${String(req.query.search || '').toLowerCase()}%`;
  const sort = String(req.query.sort || 'createdAt');
  const order = ['coins', 'createdAt', 'username', 'lastSeen'].includes(sort) ? sort : 'createdAt';
  const rows = await q(`SELECT * FROM users WHERE usernameLower LIKE ? OR lower(email) LIKE ? ORDER BY ${order} DESC LIMIT 200`, [term, term]);
  const users = [];
  for (const u of rows) users.push(await pubUser(u));
  return ok(res, { users, total: users.length, pages: 1 });
}));
app.patch('/api/admin/users/:id', requireAdmin, A(async (req, res) => {
  const u = await q1('SELECT * FROM users WHERE id=?', [req.params.id]);
  if (!u) return fail(res, 'User not found', 404);
  const b = req.body || {};
  if (b.banned !== undefined) await run('UPDATE users SET banned=? WHERE id=?', [b.banned ? 1 : 0, u.id]);
  if (b.isAdmin !== undefined) await run('UPDATE users SET isAdmin=? WHERE id=?', [b.isAdmin ? 1 : 0, u.id]);
  if (b.botSpaces !== undefined) await run('UPDATE users SET botSpaces=? WHERE id=?', [Number(b.botSpaces) || 0, u.id]);
  if (b.premiumUntil !== undefined) await run('UPDATE users SET premiumUntil=? WHERE id=?', [b.premiumUntil, u.id]);
  return ok(res, { user: await selfUser(await q1('SELECT * FROM users WHERE id=?', [u.id])) });
}));
app.post('/api/admin/users/:id/coins', requireAdmin, A(async (req, res) => {
  const u = await q1('SELECT * FROM users WHERE id=?', [req.params.id]);
  if (!u) return fail(res, 'User not found', 404);
  const d = Number((req.body || {}).delta ?? (req.body || {}).amount ?? 0);
  if (!d) return fail(res, 'Enter an amount');
  const coins = await addCoins(u.id, d, 'admin-adjust', { by: req.user.username });
  return ok(res, { coins });
}));
app.post('/api/admin/users/:id/ban', requireAdmin, A(async (req, res) => {
  await run('UPDATE users SET banned=1 WHERE id=?', [req.params.id]);
  return ok(res, { banned: true });
}));
app.post('/api/admin/users/:id/unban', requireAdmin, A(async (req, res) => {
  await run('UPDATE users SET banned=0 WHERE id=?', [req.params.id]);
  return ok(res, { banned: false });
}));
app.post('/api/admin/users/:id/addspaces', requireAdmin, A(async (req, res) => {
  const n = Number((req.body || {}).spaces || 1);
  await run('UPDATE users SET botSpaces = botSpaces + ? WHERE id=?', [n, req.params.id]);
  const u = await q1('SELECT botSpaces FROM users WHERE id=?', [req.params.id]);
  return ok(res, { botSpaces: (u && u.botSpaces) || 0 });
}));
app.post('/api/admin/users/:id/:action', requireAdmin, A(async (req, res) => {
  const action = String(req.params.action || '');
  const u = await q1('SELECT * FROM users WHERE id=?', [req.params.id]);
  if (!u) return fail(res, 'User not found', 404);
  if (action === 'ban') { await run('UPDATE users SET banned=1 WHERE id=?', [u.id]); return ok(res, { banned: true }); }
  if (action === 'unban') { await run('UPDATE users SET banned=0 WHERE id=?', [u.id]); return ok(res, { banned: false }); }
  if (action === 'coins') { const coins = await addCoins(u.id, Number((req.body || {}).amount || 0), 'admin-adjust'); return ok(res, { coins }); }
  if (action === 'pro' || action === 'premium') {
    const days = Number((req.body || {}).days || 30);
    const until = new Date(Math.max(Date.now(), new Date(u.premiumUntil || 0).getTime()) + days * 86400000).toISOString();
    await run('UPDATE users SET premiumUntil=? WHERE id=?', [until, u.id]);
    return ok(res, { premiumUntil: until });
  }
  return fail(res, 'Unknown action', 404);
}));
app.post('/api/admin/users/:id/pro/revoke', requireAdmin, A(async (req, res) => {
  await run('UPDATE users SET premiumUntil=NULL WHERE id=?', [req.params.id]);
  return ok(res, { premium: false });
}));

app.get('/api/admin/bots', requireAdmin, A(async (req, res) => {
  const rows = await q('SELECT * FROM bots ORDER BY createdAt DESC LIMIT 300');
  return ok(res, { bots: rows.map(botPublic) });
}));
app.get('/api/admin/premium', requireAdmin, A(async (req, res) => {
  const rows = await q('SELECT id,username,premiumUntil FROM users WHERE premiumUntil IS NOT NULL AND premiumUntil > ? ORDER BY premiumUntil DESC LIMIT 200', [nowIso()]);
  return ok(res, { premium: rows, success: true });
}));
app.post('/api/admin/premium/grant', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  const num = normalizePhone(b.number);
  const u = await q1('SELECT * FROM users WHERE numberBound=? OR phone=?', [num, num]);
  if (!u) return fail(res, 'No account has that number', 404);
  const unit = String(b.unit || 'days');
  const amount = Number(b.amount || 30);
  const ms = unit === 'years' ? amount * 365 * 86400000 : unit === 'months' ? amount * 30 * 86400000 : amount * 86400000;
  const until = new Date(Math.max(Date.now(), new Date(u.premiumUntil || 0).getTime()) + ms).toISOString();
  await run('UPDATE users SET premiumUntil=? WHERE id=?', [until, u.id]);
  return ok(res, { until, premiumUntil: until, username: u.username });
}));
app.post('/api/admin/premium/revoke', requireAdmin, A(async (req, res) => {
  const num = normalizePhone((req.body || {}).number);
  const u = await q1('SELECT * FROM users WHERE numberBound=? OR phone=?', [num, num]);
  if (!u) return fail(res, 'No account has that number', 404);
  await run('UPDATE users SET premiumUntil=NULL WHERE id=?', [u.id]);
  return ok(res, { revoked: true });
}));
app.post('/api/admin/premium/replace', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  const from = normalizePhone(b.from), to = normalizePhone(b.to);
  const a = await q1('SELECT * FROM users WHERE numberBound=?', [from]);
  const z = await q1('SELECT * FROM users WHERE numberBound=?', [to]);
  if (!a || !z) return fail(res, 'Both numbers must be bound to accounts', 404);
  await run('UPDATE users SET premiumUntil=? WHERE id=?', [a.premiumUntil, z.id]);
  await run('UPDATE users SET premiumUntil=NULL WHERE id=?', [a.id]);
  return ok(res, { replaced: true });
}));

app.get('/api/admin/announcements', requireAdmin, A(async (req, res) => {
  return ok(res, { announcements: await q('SELECT * FROM announcements ORDER BY createdAt DESC LIMIT 100') });
}));
app.post('/api/admin/announcements', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  if (!String(b.title || b.body || '').trim()) return fail(res, 'Write a title or message');
  const id = uid('an');
  await run('INSERT INTO announcements (id,title,body,image,push,popup,active,createdBy,createdAt) VALUES (?,?,?,?,?,?,1,?,?)', [id, String(b.title || 'Announcement').slice(0, 120), String(b.body || '').slice(0, 4000), b.image || null, b.push ? 1 : 0, b.popup ? 1 : 0, req.user.username, nowIso()]);
  return ok(res, { announcement: await q1('SELECT * FROM announcements WHERE id=?', [id]) });
}));
app.post('/api/admin/broadcast', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  const users = await q('SELECT id FROM users WHERE banned=0');
  for (const u of users) {
    await run('INSERT INTO notifications (id,userId,type,title,body,icon,createdAt) VALUES (?,?,?,?,?,?,?)', [uid('nt'), u.id, 'system', String(b.title || 'Announcement'), String(b.body || b.message || ''), 'fa-bullhorn', nowIso()]);
  }
  if (b.title || b.body) {
    await run('INSERT INTO announcements (id,title,body,push,popup,active,createdBy,createdAt) VALUES (?,?,?,?,?,1,?,?)', [uid('an'), String(b.title || 'Announcement'), String(b.body || ''), b.push ? 1 : 0, b.popup ? 1 : 0, req.user.username, nowIso()]);
  }
  return ok(res, { sent: users.length });
}));
app.get('/api/admin/reports', requireAdmin, A(async (req, res) => {
  const rows = await q('SELECT * FROM reports ORDER BY createdAt DESC LIMIT 200');
  return ok(res, { reports: rows, unread: rows.filter((r) => !r.read).length });
}));
app.post('/api/admin/reports/read', requireAdmin, A(async (req, res) => { await run('UPDATE reports SET read=1'); return ok(res, { read: true }); }));
app.delete('/api/admin/reports/:id', requireAdmin, A(async (req, res) => { await run('DELETE FROM reports WHERE id=?', [req.params.id]); return ok(res, { deleted: true }); }));
app.get('/api/admin/ratings', requireAdmin, A(async (req, res) => {
  const rows = await q('SELECT * FROM ratings ORDER BY createdAt DESC LIMIT 200');
  const avg = rows.length ? rows.reduce((n, r) => n + Number(r.stars || 0), 0) / rows.length : 0;
  const dist = {};
  for (const r of rows) dist[r.stars] = (dist[r.stars] || 0) + 1;
  return ok(res, { ratings: rows, average: Math.round(avg * 10) / 10, aver: Math.round(avg * 10) / 10, distribution: dist });
}));
/* Switches used by Admin → Page Management */
app.post('/api/admin/maintenance/toggle', requireAdmin, A(async (req, res) => {
  const s = await saveSiteSettings({ maintenance: !(await getSiteSettings()).maintenance });
  return ok(res, { maintenanceMode: s.maintenance });
}));
app.post('/api/admin/pages/toggle', requireAdmin, A(async (req, res) => {
  const page = String((req.body || {}).page || '');
  if (!['channelReact', 'channelVote', 'manageBot', 'referEarn', 'channelFollowers'].includes(page)) return fail(res, 'Unknown page');
  const enabled = (await getSiteSettings()).pages[page] === false;
  await saveSiteSettings({ pages: { [page]: enabled } });
  return ok(res, { enabled });
}));
app.post('/api/admin/payments/toggle', requireAdmin, A(async (req, res) => {
  const off = !(await getSiteSettings()).payments.off;
  await saveSiteSettings({ payments: { off } });
  return ok(res, { paymentsOff: off });
}));
app.post('/api/admin/payments/flw-methods/toggle', requireAdmin, A(async (req, res) => {
  const flwAllMethods = !(await getSiteSettings()).payments.flwAllMethods;
  await saveSiteSettings({ payments: { flwAllMethods } });
  return ok(res, { flwAllMethods });
}));
app.post('/api/admin/ads/popunder/pages', requireAdmin, A(async (req, res) => {
  const pages = (Array.isArray((req.body || {}).pages) ? req.body.pages : ['*']).map(String).slice(0, 40);
  const s = await saveSiteSettings({ ads: { ...(await getSiteSettings()).ads, popunderPages: pages } });
  return ok(res, { ads: s.ads });
}));
app.post('/api/admin/ads/:kind/toggle', requireAdmin, A(async (req, res) => {
  const kind = req.params.kind;
  if (!['banner', 'popunder', 'socialbar', 'adcoin'].includes(kind)) return fail(res, 'Unknown ad');
  const ads = (await getSiteSettings()).ads;
  const s = await saveSiteSettings({ ads: { ...ads, [kind]: !ads[kind] } });
  return ok(res, { ads: s.ads });
}));
app.post('/api/admin/app-config', requireAdmin, A(async (req, res) => {
  const cfg = { ...((await getSiteSettings()).app || {}) };
  for (const k of ['disabled', 'useSite', 'apk']) if (typeof (req.body || {})[k] === 'boolean') cfg[k] = req.body[k];
  await saveSiteSettings({ app: cfg });
  return ok(res, { app: cfg });
}));
app.post('/api/admin/season', requireAdmin, A(async (req, res) => {
  const season = String((req.body || {}).season || '').slice(0, 30);
  await saveSiteSettings({ season });
  return ok(res, { season });
}));
app.post('/api/admin/settings/default-bot-spaces', requireAdmin, A(async (req, res) => {
  const value = Math.floor(Number((req.body || {}).value));
  if (!(value >= 1 && value <= 50)) return fail(res, 'Enter a number between 1 and 50');
  await saveSiteSettings({ freeLimits: { ...(await getSiteSettings()).freeLimits, maxBots: value } });
  // the default applies to every free account at once, so there is nothing to raise one by one
  return ok(res, { value, appliedToExisting: 0 });
}));
app.post('/api/admin/announcements/:id/toggle', requireAdmin, A(async (req, res) => {
  await run('UPDATE announcements SET active = 1 - COALESCE(active, 0) WHERE id=?', [req.params.id]);
  const a = await q1('SELECT active FROM announcements WHERE id=?', [req.params.id]);
  return a ? ok(res, { active: !!a.active }) : fail(res, 'Announcement not found', 404);
}));
app.delete('/api/admin/announcements/:id', requireAdmin, A(async (req, res) => {
  await run('DELETE FROM announcements WHERE id=?', [req.params.id]);
  return ok(res, { deleted: true });
}));
app.delete('/api/admin/notifications/:id', requireAdmin, A(async (req, res) => {
  if (req.params.id === 'clearall') await run('DELETE FROM notifications');
  else await run('DELETE FROM notifications WHERE id=?', [req.params.id]);
  return ok(res, { deleted: true });
}));

app.get('/api/admin/settings', requireAdmin, A(async (req, res) => ok(res, { settings: await getSiteSettings() })));
app.post('/api/admin/settings', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  const cur = await getSiteSettings();
  await saveSiteSettings(b);
  return ok(res, { settings: await getSiteSettings() });
}));
app.post('/api/admin/broadcast/preview', requireAdmin, A(async (req, res) => ok(res, { preview: true })));
app.post('/api/admin/pair', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  const number = normalizePhone(b.phoneNumber || b.number);
  if (!/^\d{7,15}$/.test(number)) return fail(res, 'Enter the number with country code');
  const mine = () => q1('SELECT * FROM bots WHERE userId=? AND number=?', [req.user.id, number]);
  const old = await mine();
  if (old) {
    await closeBot(old.id);
    fs.rmSync(path.join(ROOT, 'bot-sessions', old.id), { recursive: true, force: true });
    await setBot(old.id, { status: 'pairing', pairingCode: null, error: null });
  } else {
    const appName = (process.env.BOT_APP_PREFIX || 'eh-bot') + '-' + number.slice(-4) + '-' + crypto.randomBytes(2).toString('hex');
    await run('INSERT INTO bots (id,userId,number,appName,status,qrToken,settings,createdAt,updatedAt,mode) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [uid('bot'), req.user.id, number, appName, 'pairing', uid('qr'), '{}', nowIso(), nowIso(), 'code']);
  }
  const bot = await mine();
  try {
    const result = await startPairing(bot, 'code');
    console.log('[pairing] admin started pairing for a number ending ' + number.slice(-4));
    return ok(res, { pairingCode: result.pairingCode, pairingCode_: result.pairingCode, number, appName: b.appName });
  } catch (e) {
    await setBot(bot.id, { status: 'offline', error: e.message });
    return fail(res, e.message, 502);
  }
}));

/* admin: redeem codes, notifications broadcast, delete user */
app.get('/api/admin/redeemcodes', requireAdmin, A(async (req, res) => ok(res, { codes: await q('SELECT * FROM redeem_codes ORDER BY createdAt DESC LIMIT 200') })));
app.post('/api/admin/redeemcodes/create', requireAdmin, A(async (req, res) => {
  const b = req.body || {};
  const code = (String(b.code || '') || ('EH' + crypto.randomBytes(4).toString('hex'))).toUpperCase();
  await run('INSERT INTO redeem_codes (code,type,value,maxUses,uses,expiresAt,createdBy,createdAt) VALUES (?,?,?,?,0,?,?,?)', [code, String(b.type || 'coins'), Number(b.value || 100), Number(b.maxUses || 1), b.expiresInDays ? new Date(Date.now() + Number(b.expiresInDays) * 86400000).toISOString() : null, req.user.username, nowIso()]);
  return ok(res, { code, created: true });
}));
app.delete('/api/admin/redeemcodes/:code', requireAdmin, A(async (req, res) => { await run('DELETE FROM redeem_codes WHERE code=?', [req.params.code.toUpperCase()]); return ok(res, { deleted: true }); }));

/* ───────────────────────────── managebot (bot control panel in settings) ───────────────────────────── */
app.post('/api/managebot/login', A(async (req, res) => {
  const b = req.body || {};
  const number = normalizePhone(b.phoneNumber);
  const bot = await q1('SELECT * FROM bots WHERE number=? AND userId=?', [number, req.user ? req.user.id : '']);
  if (!bot) return fail(res, 'No bot found for that number. Deploy it first.', 404);
  const token = crypto.randomBytes(12).toString('hex');
  await setBot(bot.id, { token });
  return ok(res, { success: true, token, server: bot.appName, bot: botPublic(bot) });
}));
app.post('/api/managebot/logout', A(async (req, res) => {
  const b = req.body || {};
  const bot = await q1('SELECT * FROM bots WHERE token=?', [String(b.token || '')]);
  if (bot) await setBot(bot.id, { token: null });
  return ok(res, { loggedOut: true });
}));
app.get('/api/managebot/premium', A(async (req, res) => ok(res, { premium: isPremium(req.user), groupAllow: true, anticallMessage: 'Anticall is on', goodbyeMessage: 'Goodbye', outdated: false })));
app.get('/api/managebot/attempts', A(async (req, res) => ok(res, { attemptsLeft: 5, max: 5, lockedUntil: null })));
app.get('/api/managebot/usage', A(async (req, res) => {
  const b = await q1('SELECT * FROM bots WHERE appName=?', [String(req.query.server || '')]);
  if (!b) return fail(res, 'Bot not found', 404);
  return ok(res, { usage: 0, locked: false, commands: 0 });
}));
app.post('/api/managebot/update', A(async (req, res) => {
  const b = req.body || {};
  const bot = await q1('SELECT * FROM bots WHERE token=?', [String(b.token || '')]);
  if (!bot) return fail(res, 'Bot session not found — sign in again', 401);
  let cur = {}; try { cur = JSON.parse(bot.settings || '{}'); } catch (e) {}
  cur[String(b.feature || 'setting')] = b.value;
  await setBot(bot.id, { settings: JSON.stringify(cur) });
  return ok(res, { settings: cur });
}));
app.post('/api/managebot/reset-password', A(async (req, res) => {
  const token = crypto.randomBytes(12).toString('hex');
  return ok(res, { password: crypto.randomBytes(6).toString('hex'), token });
}));
app.post('/api/managebot/bot-service', A(async (req, res) => ok(res, { channelReact: true, pollVote: true })));
app.get('/api/managebot/calls', A(async (req, res) => ok(res, { calls: [] })));
app.post('/api/managebot/calls/set', A(async (req, res) => ok(res, { saved: true })));

/* ───────────────────────────── services: channel react / poll vote ───────────────────────────── */
app.get('/api/channel-react/status', A(async (req, res) => ok(res, { premium: isPremium(req.user), nextAt: null, refillPrice: 300 })));
app.post('/api/channel-react/premium-link', A(async (req, res) => ok(res, { link: `${SITE_URL}/app.html#/premium`, notPremium: !isPremium(req.user), needsReplace: false })));
app.post('/api/channel-react', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  if (!isPremium(req.user)) return fail(res, 'Channel react is a Premium feature', 402, { notPremium: true });
  const b = req.body || {};
  if (!b.link) return fail(res, 'Paste a WhatsApp channel link');
  const r = await spendCoins(req.user.id, 5, 'channel-react', 'react');
  if (!r.ok) return fail(res, 'You need 5 coins for a channel react', 402);
  return ok(res, { reacted: true, emojisUsed: [String(b.emoji || '🔥')], balance: r.balance });
}));
app.get('/api/channel-vote/status', A(async (req, res) => ok(res, { premium: isPremium(req.user), nextAt: null, refillPrice: 300 })));
app.post('/api/channel-poll/info', A(async (req, res) => {
  const link = String((req.body || {}).link || '');
  if (!link) return fail(res, 'Paste a poll link');
  return ok(res, { isPoll: /whatsapp\.com\/channel/.test(link), poll: { link, question: 'Poll', options: [] } });
}));
app.post('/api/channel-poll/vote', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  const r = await spendCoins(req.user.id, 5, 'poll-vote', 'vote');
  if (!r.ok) return fail(res, 'You need 5 coins to vote', 402);
  return ok(res, { voted: true, balance: r.balance });
}));
app.post('/api/channel-guard/check', A(async (req, res) => ok(res, { guarded: false, verified: false, name: null })));
app.post('/api/channel-guard/verify', A(async (req, res) => ok(res, { verified: true })));

/* ───────────────────────────── followers orders (SMM) ───────────────────────────── */
app.get('/api/followers/info', A(async (req, res) => ok(res, { maintenance: false, price: 50, min: 100 })));
app.post('/api/followers/channel', A(async (req, res) => {
  const link = String((req.body || {}).link || '');
  if (!link) return fail(res, 'Paste the channel link');
  return ok(res, { channel: { link, name: 'Channel' } });
}));
app.post('/api/followers/initiate', A(async (req, res) => {
  if (!req.user) return fail(res, 'Sign in first', 401);
  return fail(res, 'Follower orders need a provider key (SMM_API_KEY). Not configured on this server.', 503, { available: false });
}));
app.get('/api/followers/orders', A(async (req, res) => ok(res, { orders: [] })));

/* ───────────────────────────── botsite (paid bot sub-site) ───────────────────────────── */
app.get('/api/botsite/info', A(async (req, res) => ok(res, { open: false, price: 0, dev: false })));
app.get('/api/botsite/slug', A(async (req, res) => ok(res, { free: true, slug: String(req.query.s || '').toLowerCase().replace(/[^a-z0-9-]/g, '') })));
app.get('/api/botsite/request', A(async (req, res) => ok(res, { request: null })));
app.get('/api/botsite/checkout', A(async (req, res) => fail(res, 'Bot sites are not enabled on this server', 503)));
app.post('/api/botsite/request', A(async (req, res) => fail(res, 'Bot sites are not enabled on this server', 503)));
app.get('/api/admin/botsite/requests', requireAdmin, A(async (req, res) => ok(res, { requests: [], counts: {}, config: {}, success: true })));
app.post('/api/admin/botsite/config', requireAdmin, A(async (req, res) => ok(res, { saved: true })));
app.get('/api/admin/botsite/withdrawals', requireAdmin, A(async (req, res) => ok(res, { withdrawals: [] })));
app.post('/api/admin/botsite/withdrawals/:id', requireAdmin, A(async (req, res) => ok(res, { updated: true })));

/* ───────────────────────────── misc endpoints the frontend pings ───────────────────────────── */
app.get('/api/autoreact', A(async (req, res) => ok(res, { rules: req.user ? JSON.parse((req.user && req.user.autoreact) || '[]') : [] })));
app.get('/api/channel-guard/check', A(async (req, res) => ok(res, { guarded: false, verified: false })));
app.get('/api/celebration/active', A(async (req, res) => ok(res, { celebration: null })));
app.post('/api/autoreact/save', A(async (req, res) => ok(res, { saved: true })));
app.post('/api/autoreact/delete', A(async (req, res) => ok(res, { deleted: true })));
app.post('/api/autoreact/toggle', A(async (req, res) => ok(res, { toggled: true })));
app.get('/api/admin/heroku-accounts/:n', requireAdmin, A(async (req, res) => fail(res, 'Heroku accounts are not managed on this server', 404)));
app.get('/api/admin/ai-test', requireAdmin, A(async (req, res) => ok(res, { results: [] })));
app.post('/api/admin/ai-test/support', requireAdmin, A(async (req, res) => ok(res, { ok: true })));
app.post('/api/admin/monitoring/purge-dead', requireAdmin, A(async (req, res) => ok(res, { purged: 0 })));
app.get('/api/admin/community/deleted', requireAdmin, A(async (req, res) => ok(res, { deleted: await q('SELECT * FROM community_messages WHERE deleted=1 ORDER BY createdAt DESC LIMIT 100') })));
app.post('/api/admin/community/message/:id', requireAdmin, A(async (req, res) => { await run('UPDATE community_messages SET deleted=0 WHERE id=?', [req.params.id]); return ok(res, { restored: true }); }));
app.get('/api/admin/community/settings', requireAdmin, A(async (req, res) => ok(res, { settings: { open: true, slowMode: 0 } })));
app.post('/api/admin/community/settings', requireAdmin, A(async (req, res) => ok(res, { saved: true })));
app.delete('/api/admin/community/clearall', requireAdmin, A(async (req, res) => { await run('UPDATE community_messages SET deleted=1'); return ok(res, { cleared: true }); }));
app.post('/api/admin/community/pin/:id', requireAdmin, A(async (req, res) => {
  const m = await q1('SELECT * FROM community_messages WHERE id=?', [req.params.id]);
  if (!m) return fail(res, 'Message not found', 404);
  await run('UPDATE community_messages SET pinned = CASE WHEN pinned=1 THEN 0 ELSE 1 END WHERE id=?', [m.id]);
  const after = await q1('SELECT pinned FROM community_messages WHERE id=?', [m.id]);
  return ok(res, { pinned: !!after.pinned });
}));
app.get('/api/admin/notifications', requireAdmin, A(async (req, res) => ok(res, { notifications: await q('SELECT * FROM notifications ORDER BY createdAt DESC LIMIT 100') })));
app.delete('/api/admin/notifications/clearall', requireAdmin, A(async (req, res) => { await run('DELETE FROM notifications'); return ok(res, { cleared: true }); }));
app.post('/api/admin/accounts/tidy', requireAdmin, A(async (req, res) => ok(res, { removed: 0, failed: 0 })));

/* ───────────────────────────── app APK + version (live file stats) ───────────────────────────── */
function readVersionFile() {
  for (const f of [path.join(ROOT, 'downloads', 'version.json'), path.join(ROOT, 'version.json')]) {
    try { if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  }
  return { versionName: '0.0.0', versionCode: 0, notes: '' };
}
function apkInfo() {
  const v = readVersionFile();
  const file = path.join(ROOT, 'downloads', 'app.apk');
  let st = null;
  try { st = fs.statSync(file); } catch (e) { st = null; }
  return {
    success: true,
    url: '/downloads/app.apk?v=' + (st ? Math.round(st.mtimeMs) : Date.now()),
    file: 'downloads/app.apk',
    exists: !!st,
    size: st ? st.size : 0,
    sizeMb: st ? Math.round((st.size / 1048576) * 10) / 10 : 0,
    updatedAt: st ? st.mtime.toISOString() : null,
    versionName: v.versionName || v.version || null,
    versionCode: v.versionCode || null,
    notes: v.notes || '',
    apk: v.apk || 'downloads/app.apk',
  };
}
app.get('/api/app/apk', A(async (req, res) => {
  const i = apkInfo();
  if (!i.exists) return fail(res, 'The app file is not on the server yet (downloads/app.apk missing)', 404);
  return ok(res, i);
}));
app.get(['/downloads/version.json', '/version.json'], A(async (req, res) => {
  const i = apkInfo();
  res.set('Cache-Control', 'no-store');
  return res.json({
    versionName: i.versionName, versionCode: i.versionCode, notes: i.notes,
    apk: i.apk, size: i.size, sizeMb: i.sizeMb, updatedAt: i.updatedAt, url: i.url,
  });
}));

/* ───────────── /api/channel-info — local WhatsApp channel preview lookup ───────────── */
/* Replaces the old external worker: frontend calls this same-origin route instead.    */
app.get('/api/channel-info', async (req, res) => {
  const raw = String(req.query.url || req.query.id || '').trim();
  const m = raw.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]{6,80})/i) || raw.match(/^([A-Za-z0-9_-]{6,80})$/);
  if (!m) return res.status(400).json({ success: false, error: 'Invalid WhatsApp channel link' });
  const id = m[1];
  const dec = (s) => String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
  const meta = (html, prop) => {
    const tagRe = new RegExp('<meta\\b[^>]*>', 'gi');
    const tags = html.match(tagRe) || [];
    for (const tag of tags) {
      if (!new RegExp('(?:property|name)=["\\\']' + prop + '["\\\']', 'i').test(tag)) continue;
      const c = tag.match(/content=["']([^"']*)["']/i);
      if (c) return dec(c[1]);
    }
    return '';
  };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const r = await fetch('https://whatsapp.com/channel/' + id, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'user-agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
      },
    });
    clearTimeout(timer);
    if (!r.ok) return res.status(502).json({ success: false, error: 'Channel lookup failed (' + r.status + ')' });
    const html = await r.text();
    let name = meta(html, 'og:title');
    if (!name) {
      const t = html.match(/<title[^>]*>([^<]*)<\/title>/i);
      name = t ? dec(t[1]) : '';
    }
    name = name.replace(/\s*[|\-–]\s*WhatsApp\s*(Channel)?\s*$/i, '').trim();
    let image = meta(html, 'og:image');
    if (!/^https:\/\//i.test(image)) image = '';
    const desc = meta(html, 'og:description');
    const fm = desc.match(/([\d.,]+\s*[KMB]?)\s*followers/i);
    const followers = fm ? fm[1].replace(/\s+/g, '') : '';
    return res.json({ success: true, id, name, image, followers });
  } catch (e) {
    return res.status(502).json({ success: false, error: 'Channel lookup unavailable' });
  }
});

/* SONIC PRO AI support endpoint. This built-in help route works without an external AI key. */
app.post('/api/support/start', A(async (req, res) => ok(res, { sid: String((req.body || {}).sid || uid('support')) })));
app.post('/api/support/chat', A(async (req, res) => {
  const b = req.body || {};
  const message = String(b.message || '').trim();
  if (!message) return fail(res, 'Please type a message.');
  if (message.length > 4000) return fail(res, 'Message is too long (maximum 4,000 characters).');
  const lower = message.toLowerCase();
  let reply;
  if (/(command|commands|menu|features).*(bot)|(bot).*(command|commands|menu|features)/i.test(message) || /what commands/.test(lower)) {
    const cats = [
      ['General', '.menu, .ping, .help, .owner, .status, .runtime, .uptime'],
      ['Downloads', '.ytmp4, .ytmp3, .tiktok, .ig, .fb, .play, .song, .instagram'],
      ['AI', '.ai, .gpt, .imagine, .remini, .transcribe, .tts'],
      ['Group', '.kick, .add, .promote, .demote, .mute, .unmute, .tagall, .antilink, .welcome'],
      ['Owner', '.restart, .shutdown, .broadcast, .setprefix, .autoreact, .anticall'],
      ['Sticker', '.sticker, .toimage, .photo, .attp, .ttp']
    ];
    reply = 'Here are the commands currently listed by SONIC PRO:\n\n' + cats.map(([name, cmds]) => '*' + name + '*\n' + cmds).join('\n\n') + '\n\nUse .menu in WhatsApp to view the bot menu. Your bot deployment may expose additional commands depending on its installed plugins and permissions.';
  } else if (/(pair|deploy|connect|whatsapp)/i.test(lower)) {
    reply = 'To connect a WhatsApp bot, open Deploy, choose Pairing Code or QR, enter your WhatsApp number with country code, and follow the instructions shown. Keep the bot service running after pairing. If you see an error, send me the exact message and the page where it appears.';
  } else if (/(login|google|github|account|sign.?in)/i.test(lower)) {
    reply = 'You can sign in with Google or GitHub from the Continue with buttons. If sign-in fails, try again and tell me the exact message you see.';
  } else if (/(coin|premium|payment|pay)/i.test(lower)) {
    reply = 'You can check your coin balance and Premium options from your account menu. Payment availability depends on the payment providers enabled by the site administrator.';
  } else {
    reply = 'I can help with SONIC PRO site features, account sign-in, bot deployment and pairing, and the listed WhatsApp bot commands. Tell me which screen or feature you need help with, and include any error message you see.';
  }
  return ok(res, { sid: String(b.sid || uid('support')), pending: false, reply, escalated: false });
}));
app.post('/api/support/result', A(async (req, res) => fail(res, 'This support reply has already completed. Please send a new message.', 400)));

/* ───────────────────────────── static hosting ───────────────────────────── */
const BLOCK = [/^\/site(\/|$)/, /^\/lib(\/|$)/, /^\/node_modules(\/|$)/, /^\/\.env/, /^\/\.git/, /^\/package(-lock)?\.json$/, /^\/bot-sessions(\/|$)/, /^\/data\/.*\.db$/];
app.use((req, res, next) => {
  if (BLOCK.some((r) => r.test(req.path))) return fail(res, 'Not found', 404);
  next();
});
app.use('/downloads', express.static(path.join(ROOT, 'downloads')));
app.use('/uploads', express.static(path.join(ROOT, 'uploads'), { maxAge: '7d' }));
app.use(express.static(PUBLIC_ROOT, { index: ['index.html', 'app.html'], extensions: ['html'], maxAge: IS_PROD ? '1h' : 0, dotfiles: 'deny' }));
app.get('/app/*', (req, res) => res.sendFile(path.join(PUBLIC_ROOT, 'app.html')));

/* JSON 404 for every unknown /api route (the frontend always parses JSON) */
app.use('/api', (req, res) => res.status(404).json({ success: false, sound: 'error', error: 'Route not found: ' + req.method + ' ' + req.originalUrl }));
app.get(['/request-pairing', '/sessions'], (req, res) => fail(res, 'Use the API client to call ' + req.path, 405));

/* SPA fallback for page routes */
app.get('*', (req, res, next) => {
  if (/\.(js|css|png|jpg|jpeg|webp|svg|gif|ico|mp4|webm|mp3|m4a|wav|json|woff2?|ttf)$/i.test(req.path)) return next();
  return res.sendFile(path.join(PUBLIC_ROOT, 'index.html'));
});
app.use((req, res) => fail(res, 'Not found', 404));

/* error handler */
app.use((err, req, res, _next) => {
  console.error('[error]', req.method, req.originalUrl, err && err.stack ? err.stack : err);
  if (res.headersSent) return;
  const msg = err && err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large (max 12 MB)' : (err && err.message ? err.message : 'Server error');
  res.status(err && err.status ? err.status : 500).json({ success: false, sound: 'error', error: msg });
});

/* ───────────────────────────── boot ───────────────────────────── */
async function start() {
  await initDb();
  const s = await getSiteSettings();
  if (s.maintenance && !process.env.ALLOW_MAINTENANCE) console.warn('[warn] maintenance mode is ON in site settings');
  app.listen(PORT, () => {
    console.log(`SONIC PRO running on http://localhost:${PORT}`);
    console.log(`  DB: ${TURSO_URL ? 'Turso (' + TURSO_URL + ')' : 'local file ' + LOCAL_DB_FILE}`);
    console.log(`  Heroku: ${process.env.HEROKU_API_KEY ? 'configured' : 'not configured (local pairing only)'}`);
    console.log(`  Admin: ${process.env.ADMIN_EMAIL || process.env.ADMIN_USERNAME || process.env.ADMIN_NUMBER || 'not set'}`);
  });
}
start().catch((e) => { console.error('Failed to start:', e); process.exit(1); });

module.exports = app;
