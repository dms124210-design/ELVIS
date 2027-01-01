/* Admin → Server Fleet, Statistics, server accounts and live logs.
 *
 * Bots run inside this Node process (see startPairing in server.js), so the fleet
 * is one real server: this one. Every number here is read from the database or
 * from the running process. Actions that need a second server or a server host
 * key answer with the reason instead of pretending to work.
 */
const crypto = require('crypto');
const util = require('util');

/* keep the last lines of this server's console, for "Live logs" */
const LOG = [];
let logSeq = 0;
for (const level of ['log', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    original(...args);
    LOG.push({ n: ++logSeq, at: new Date().toISOString(), text: util.format(...args).slice(0, 2000) });
    if (LOG.length > 1000) LOG.shift();
  };
}

const ONLINE = ['connected', 'online'];
const PAID = "('success','successful','paid','completed')";
const DB_LIMIT = 512 * 1048576;

module.exports = function adminFleet(app, ctx) {
  const { q, q1, run, count, ok, fail, A, requireAdmin, nowIso, uid, isPremium, getSiteSettings, heroku, normalizePhone, startedAt } = ctx;

  const serverName = () => process.env.RAILWAY_SERVICE_NAME || process.env.SERVER_NAME || 'this-server';
  const hasHostKey = () => !!String(process.env.HEROKU_API_KEY || '').trim();
  const defaultCapacity = () => Number(process.env.BOT_SLOT_LIMIT) || 500;

  async function getJson(key, fallback) {
    const row = await q1('SELECT value FROM settings WHERE key=?', [key]);
    try { return row ? { ...fallback, ...JSON.parse(row.value) } : { ...fallback }; } catch (e) { return { ...fallback }; }
  }
  const setJson = (key, value) => run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, JSON.stringify(value)]);

  const fleetFlags = () => getJson('fleet', { pinned: false, pinnedAt: null, adminOnly: false, premiumOnly: false, capacity: defaultCapacity() });

  async function botCounts() {
    const bots = await q('SELECT b.number, b.status, b.error, u.premiumUntil, u.numberBound FROM bots b LEFT JOIN users u ON u.id=b.userId');
    const premiumNumbers = new Set((await q('SELECT numberBound, premiumUntil FROM users WHERE numberBound IS NOT NULL')).filter(isPremium).map((u) => u.numberBound));
    return {
      total: bots.length,
      connected: bots.filter((b) => ONLINE.includes(b.status)).length,
      dead: bots.filter((b) => /logged out/i.test(b.error || '')).length,
      premium: bots.filter((b) => isPremium(b) || premiumNumbers.has(b.number)).length,
    };
  }

  async function server() {
    const [flags, bots] = [await fleetFlags(), await botCounts()];
    return {
      _id: 'local', serverNumber: 1, appName: serverName(), name: serverName(),
      createdAt: new Date(startedAt).toISOString(),
      status: 'active', healthy: true, live: true, loading: false, online: true,
      liveSessions: bots.connected, bots: bots.total, connectedBots: bots.connected, premiumBots: bots.premium,
      capacity: flags.capacity, slots: Math.max(0, flags.capacity - bots.total), capacityWanted: null,
      dynoSize: `${Math.round(process.memoryUsage().rss / 1048576)} MB memory`,
      adminOnly: flags.adminOnly, premiumOnly: flags.premiumOnly, pinned: flags.pinned, pinnedAt: flags.pinnedAt,
      herokuAcct: 1, flaps: 0, error: null, redeployError: null, url: '/',
    };
  }

  /* server account (only when a server host key is configured) */
  async function accounts() {
    if (!hasHostKey()) return [];
    const saved = await getJson('hostAccount', { expiresAt: null, locked: false });
    const bots = await botCounts();
    const out = {
      acct: 1, n: 1, keyWorks: false, email: null, createdAt: null, totalApps: 0, apps: null, servers: 1, serversUp: 1,
      bots: bots.total, premiumApps: (await fleetFlags()).premiumOnly ? 1 : 0, dateFrom: saved.expiresAt ? 'manual' : null,
      expiresAt: saved.expiresAt, daysLeft: saved.expiresAt ? (Date.parse(saved.expiresAt) - Date.now()) / 86400000 : null, locked: !!saved.locked,
    };
    try {
      const account = await heroku.getAccount();
      const apps = await heroku.listApps();
      Object.assign(out, { keyWorks: true, email: account.email, createdAt: account.created_at || null, totalApps: (apps || []).length, apps: (apps || []).length });
    } catch (e) { out.error = e.message; }
    return [out];
  }

  /* ── fleet ── */
  app.get('/api/admin/servers/list', requireAdmin, A(async (req, res) => ok(res, { servers: [await server()], herokuAccounts: await accounts(), herokuConfigured: hasHostKey() })));

  const onlyThisServer = (req, res) => {
    if (req.params.app === serverName()) return true;
    fail(res, 'Server not found', 404);
    return false;
  };
  const flagRoute = (path, apply) => app.patch(path, requireAdmin, A(async (req, res) => {
    if (!onlyThisServer(req, res)) return;
    const flags = await fleetFlags();
    const error = apply(flags, req.body || {});
    if (error) return fail(res, error);
    await setJson('fleet', flags);
    return ok(res, flags);
  }));
  const pin = (f, b) => { f.pinned = !!b.pinned; f.pinnedAt = b.pinned ? nowIso() : null; };
  const adminOnly = (f, b) => { f.adminOnly = !!b.adminOnly; };
  const premiumOnly = (f, b) => { f.premiumOnly = !!b.premiumOnly; };
  const capacity = (f, b) => {
    const n = Math.floor(Number(b.capacity));
    if (!(n >= 1 && n <= 1000)) return 'Type a number from 1 to 1000';
    f.capacity = n;
    return null;
  };
  flagRoute('/api/admin/servers/:app/pin', pin);
  flagRoute('/api/admin/servers/:app/admin-only', adminOnly);
  flagRoute('/api/admin/servers/:app/premium-only', premiumOnly);
  flagRoute('/api/admin/servers/:app/capacity', capacity);

  app.post(['/api/admin/servers/bulk-flag', '/api/admin/servers/bulk-capacity'], requireAdmin, A(async (req, res) => {
    const b = req.body || {};
    const flags = await fleetFlags();
    if (b.capacity !== undefined) {
      const wanted = Math.floor(Number(b.capacity));
      const error = capacity(flags, { capacity: b.mode === 'raise' ? Math.max(wanted, flags.capacity) : wanted });
      if (error) return fail(res, error);
    } else if (b.flag === 'adminOnly') adminOnly(flags, { adminOnly: b.value });
    else if (b.flag === 'premiumOnly') premiumOnly(flags, { premiumOnly: b.value });
    else return fail(res, 'Nothing to change');
    await setJson('fleet', flags);
    return ok(res, { changed: 1, count: 1, updated: 1, message: 'Saved' });
  }));

  const needsHost = (res, what) => fail(res, `${what} needs a second server. This site runs its bots on this one server only.`, 409);
  app.post('/api/admin/servers/add', requireAdmin, (req, res) => needsHost(res, 'Adding a server'));
  app.post(['/api/admin/servers/:app/redeploy', '/api/admin/servers/redeploy-batch'], requireAdmin, (req, res) => fail(res, 'This is the server running the site. Redeploy it from your Railway dashboard.', 409));
  app.post('/api/admin/servers/redeploy-cancel', requireAdmin, (req, res) => ok(res, { message: 'No update is running' }));
  app.post(['/api/admin/servers/delete-queue', '/api/admin/servers/fix', '/api/admin/servers/lock-account'], requireAdmin, A(async (req, res) => {
    if (req.path.endsWith('lock-account') && hasHostKey()) {
      const saved = await getJson('hostAccount', {});
      await setJson('hostAccount', { ...saved, locked: !!(req.body || {}).locked });
      return ok(res);
    }
    return fail(res, 'This is the server running the site, so it cannot be deleted, repaired or locked from here.', 409);
  }));
  app.delete(['/api/admin/servers/by-id/:id', '/api/admin/servers/:app'], requireAdmin, (req, res) => fail(res, 'This is the server running the site, so it cannot be deleted from here.', 409));
  app.get('/api/admin/servers/delete-queue/status', requireAdmin, (req, res) => ok(res, { working: 0, waiting: 0, recent: [] }));
  app.get('/api/admin/servers/update-status', requireAdmin, (req, res) => ok(res, { running: false, round: {}, limits: {}, servers: 0, newest: 0, old: 0 }));
  app.get('/api/admin/servers/alerts', requireAdmin, A(async (req, res) => {
    const s = await server();
    const over = s.liveSessions > s.capacity ? [{ appName: s.appName, serverNumber: 1, live: s.liveSessions, limit: s.capacity, room: 0 }] : [];
    return ok(res, { problems: [], overLimit: over, restarting: [], herokuSoon: [] });
  }));

  /* ── move bots (needs two servers, so the plans report the real counts and nothing to move to) ── */
  app.get('/api/admin/servers/relocate/plan', requireAdmin, A(async (req, res) => {
    const s = await server();
    const wanted = req.query.mode === 'all' ? s.bots : Math.max(0, s.liveSessions - s.capacity);
    return ok(res, { source: 1, live: s.bots, connected: s.liveSessions, limit: s.capacity, wanted, totalRoom: 0, targets: [], willMove: 0, willKeep: wanted, needUpdate: [] });
  }));
  app.get('/api/admin/servers/relocate-premium/plan', requireAdmin, A(async (req, res) => {
    const s = await server();
    const there = s.premiumOnly ? s.premiumBots : 0;
    const toMove = s.premiumBots - there;
    const premiumNumbers = (await q('SELECT premiumUntil FROM users WHERE numberBound IS NOT NULL')).filter(isPremium).length;
    return ok(res, { premiumNumbers, alreadyThere: there, toMove, totalRoom: 0, targets: [], willMove: 0, willStay: toMove, needUpdate: [], unreachable: 0 });
  }));
  app.get(['/api/admin/servers/relocate/status', '/api/admin/servers/relocate-premium/status', '/api/admin/servers/move-account/status'], requireAdmin, (req, res) => ok(res, { job: null }));
  app.post(['/api/admin/servers/relocate', '/api/admin/servers/relocate-premium', '/api/admin/servers/move-account', '/api/admin/servers/move-account/from-key'], requireAdmin, (req, res) => needsHost(res, 'Moving bots'));
  app.post(['/api/admin/servers/relocate/cancel', '/api/admin/servers/relocate-premium/cancel'], requireAdmin, (req, res) => ok(res, { message: 'Nothing is being moved' }));

  /* ── automatic premium care ── */
  const autoDefaults = { balance: false, rotate: false, rotateDays: 5, spread: true, create: false, createWhen: 3, createCount: 2, createCap: 15 };
  app.get('/api/admin/fleet-auto', requireAdmin, A(async (req, res) => ok(res, {
    ...(await getJson('fleetAuto', autoDefaults)), accounts: await accounts(), log: [], tg: null,
    alert: 'There is one server right now, so nothing can be moved or created automatically. Your choices are saved.',
  })));
  app.post('/api/admin/fleet-auto', requireAdmin, A(async (req, res) => {
    const saved = await getJson('fleetAuto', autoDefaults);
    for (const key of Object.keys(autoDefaults)) {
      const v = (req.body || {})[key];
      if (v !== undefined) saved[key] = typeof autoDefaults[key] === 'boolean' ? !!v : Math.max(1, Math.floor(Number(v)) || autoDefaults[key]);
    }
    await setJson('fleetAuto', saved);
    return ok(res, saved);
  }));
  app.post('/api/admin/tg-alerts', requireAdmin, (req, res) => fail(res, 'Telegram alerts are not set up on this server yet.', 501));

  /* ── server accounts ── */
  app.get('/api/admin/heroku', requireAdmin, A(async (req, res) => ok(res, { remindDays: 5, accounts: await accounts() })));
  app.get('/api/admin/heroku-soon', requireAdmin, (req, res) => ok(res, { soon: [] }));
  app.post('/api/admin/heroku-accounts/:n/expiry', requireAdmin, A(async (req, res) => {
    if (!hasHostKey()) return fail(res, 'No server host key is set', 409);
    const b = req.body || {};
    const days = Math.floor(Number(b.days));
    if (!b.clear && !(days >= 1)) return fail(res, 'Type 1 or more');
    const saved = await getJson('hostAccount', {});
    await setJson('hostAccount', { ...saved, expiresAt: b.clear ? null : new Date(Date.now() + days * 86400000).toISOString() });
    return ok(res);
  }));
  app.post('/api/admin/heroku/:n/redate', requireAdmin, A(async (req, res) => {
    const [account] = await accounts();
    if (!account || !account.createdAt) return fail(res, account && account.error ? account.error : 'No server host key is set', 409);
    const saved = await getJson('hostAccount', {});
    await setJson('hostAccount', { ...saved, expiresAt: new Date(Date.parse(account.createdAt) + 30 * 86400000).toISOString() });
    return ok(res, { createdAt: account.createdAt });
  }));

  /* ── logs and charts ── */
  const samples = [];
  const sample = () => ({ at: Date.now(), rss: Math.round(process.memoryUsage().rss / 1048576) });
  setInterval(() => { samples.push(sample()); if (samples.length > 720) samples.shift(); }, 60000).unref();

  app.get('/api/admin/servers/:app/logs', requireAdmin, (req, res) => {
    if (!onlyThisServer(req, res)) return;
    const lines = Math.min(1000, Math.max(1, Number(req.query.lines) || 200));
    return ok(res, { logs: LOG.slice(-lines).map((l) => `${l.at} ${l.text}`).join('\n'), clearedAt: new Date(startedAt).toISOString() });
  });
  app.get('/api/admin/servers/:app/metrics', requireAdmin, (req, res) => {
    if (!onlyThisServer(req, res)) return;
    return ok(res, { samples, now: sample(), startedAt, quotaMb: 512 });
  });

  /* The console opens in a new tab, which cannot send the sign-in header: a one-time
     ticket (60 s) is swapped for a private key that only reads the log (1 hour). */
  const tickets = new Map();
  const keys = new Map();
  const issue = (map, ms) => {
    for (const [k, v] of map) if (v < Date.now()) map.delete(k);
    const k = crypto.randomBytes(24).toString('hex');
    map.set(k, Date.now() + ms);
    return k;
  };
  app.post(['/api/admin/fleet/view-ticket', '/api/admin/servers/view-ticket'], requireAdmin, (req, res) => ok(res, { url: '/server-console?ticket=' + issue(tickets, 60000) }));
  app.get('/server-console', (req, res) => {
    const t = String(req.query.ticket || '');
    if (!(tickets.get(t) > Date.now())) return res.status(403).send('This link has expired. Open the logs again from Admin.');
    tickets.delete(t);
    const key = issue(keys, 3600000);
    res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Live logs</title>
<body style="margin:0;background:#0b0e14;color:#d5dbe5;font:12px/1.5 ui-monospace,monospace"><pre id="o" style="white-space:pre-wrap;word-break:break-word;margin:0;padding:12px">Connecting…</pre>
<script>
let after = 0; const o = document.getElementById('o');
async function tick() {
  try {
    const r = await fetch('/server-console/lines?after=' + after, { headers: { 'x-console-key': '${key}' } });
    const d = await r.json();
    if (!d.success) { o.textContent += '\\n' + d.error; return; }
    if (!after) o.textContent = '';
    const bottom = innerHeight + scrollY >= document.body.scrollHeight - 40;
    for (const l of d.lines) { o.textContent += 'server-1 ' + l.at + ' ' + l.text + '\\n'; after = l.n; }
    if (bottom) scrollTo(0, document.body.scrollHeight);
  } catch (e) {}
  setTimeout(tick, 2000);
}
tick();
</script>`);
  });
  app.get('/server-console/lines', (req, res) => {
    if (!(keys.get(String(req.headers['x-console-key'] || '')) > Date.now())) return fail(res, 'Session ended. Open the logs again from Admin.', 403);
    const after = Number(req.query.after) || 0;
    return ok(res, { lines: LOG.filter((l) => l.n > after) });
  });

  /* ── statistics ── */
  async function databases() {
    const t = Date.now();
    let bytes = 0;
    try {
      const size = (await q1('PRAGMA page_size')) || {};
      const pages = (await q1('PRAGMA page_count')) || {};
      bytes = Number(size.page_size || 0) * Number(pages.page_count || 0);
    } catch (e) { /* a hosted database may not allow PRAGMA */ }
    const bots = await count('SELECT COUNT(*) AS c FROM bots');
    return [{ key: 'main', label: 'Main database', state: 'ok', connected: true, usedBytes: bytes, dataBytes: bytes, percent: Math.round((bytes / DB_LIMIT) * 1000) / 10, bots, ms: Date.now() - t }];
  }
  app.get('/api/admin/db/all', requireAdmin, A(async (req, res) => ok(res, { rows: await databases(), maxBots: (await fleetFlags()).capacity, allFull: false, usingMain: false })));

  app.get('/api/admin/monitoring', requireAdmin, A(async (req, res) => {
    const t = Date.now();
    await q1('SELECT 1 AS x');
    const ms = Date.now() - t;
    const bots = await botCounts();
    return ok(res, {
      totalServers: 1, healthyServers: 1, total: bots.total, alive: bots.connected, dead: bots.dead, avgMs: ms,
      perServer: [{ server: 1, healthy: true, alive: bots.connected, dead: bots.dead, ms }],
    });
  }));

  app.get('/api/admin/memory', requireAdmin, A(async (req, res) => {
    const m = process.memoryUsage();
    const bots = await botCounts();
    const rssMb = Math.round(m.rss / 1048576);
    return ok(res, { quotaMb: 512, site: { heapMb: Math.round(m.heapUsed / 1048576), rssMb }, servers: [{ serverNumber: 1, bots: bots.total, upMinutes: Math.round((Date.now() - startedAt) / 60000), rssMb }] });
  }));

  app.get('/api/admin/dashboard', requireAdmin, A(async (req, res) => {
    const now = nowIso();
    const today = now.slice(0, 10);
    const days = [...Array(14)].map((_, i) => new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10));
    const since = days[0];
    const byDay = async (sql) => new Map((await q(sql, [since])).map((r) => [r.d, Number(r.n) || 0]));
    const signups = await byDay('SELECT substr(createdAt,1,10) AS d, COUNT(*) AS n FROM users WHERE createdAt >= ? GROUP BY d');
    const payments = await byDay(`SELECT substr(COALESCE(paidAt,createdAt),1,10) AS d, COUNT(*) AS n FROM payments WHERE status IN ${PAID} AND COALESCE(paidAt,createdAt) >= ? GROUP BY d`);
    const spent = await byDay('SELECT substr(createdAt,1,10) AS d, SUM(amount) AS n FROM coin_spending WHERE createdAt >= ? GROUP BY d');
    const one = async (sql, args = []) => Number((await q1(sql, args))?.n || 0);

    const users = await count('SELECT COUNT(*) AS c FROM users');
    const premium = await one('SELECT COUNT(*) AS n FROM users WHERE premiumUntil > ?', [now]);
    const revenue = await one(`SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE status IN ${PAID}`);
    const totalBots = await count('SELECT COUNT(*) AS c FROM bots');

    /* who is here: signed-in sessions seen lately (website) and the app's own pings */
    const recent = new Date(Date.now() - 6 * 60000).toISOString();
    const webNow = await one('SELECT COUNT(DISTINCT userId) AS n FROM sessions WHERE lastSeen > ?', [recent]);
    const webToday = await one('SELECT COUNT(DISTINCT userId) AS n FROM sessions WHERE lastSeen >= ?', [today]);
    const who = "COALESCE(userId, json_extract(meta,'$.did'), id)";
    const pings = (where, args) => one(`SELECT COUNT(DISTINCT ${who}) AS n FROM events WHERE name='ping' AND ${where}`, args);
    const appNow = await pings('createdAt > ?', [recent]);
    const appToday = await pings('createdAt >= ?', [today]);
    const appUsersToday = await pings('createdAt >= ? AND userId IS NOT NULL', [today]);

    const settings = await getSiteSettings();
    return ok(res, {
      today: {
        reactions: 0, reactReq: 0, votes: 0, voteReq: 0, celebClaims: 0,
        payments: payments.get(today) || 0,
        revenue: await one(`SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE status IN ${PAID} AND COALESCE(paidAt,createdAt) >= ?`, [today]),
        failedPayments: await one("SELECT COUNT(*) AS n FROM payments WHERE status='failed' AND createdAt >= ?", [today]),
        signups: signups.get(today) || 0,
        deployed: await one('SELECT COUNT(*) AS n FROM bots WHERE createdAt >= ?', [today]),
        reports: await one('SELECT COUNT(*) AS n FROM reports WHERE createdAt >= ?', [today]),
        coinsSpent: spent.get(today) || 0,
      },
      total: {
        deployed: totalBots, reactions: 0, reactReq: 0, votes: 0, voteReq: 0, users, premium,
        premiumSoon: await one('SELECT COUNT(*) AS n FROM users WHERE premiumUntil > ? AND premiumUntil < ?', [now, new Date(Date.now() + 7 * 86400000).toISOString()]),
        payments: await one(`SELECT COUNT(*) AS n FROM payments WHERE status IN ${PAID}`),
        revenue,
        failedPayments: await one("SELECT COUNT(*) AS n FROM payments WHERE status='failed'"),
        reports: await one('SELECT COUNT(*) AS n FROM reports'),
        coinsSpent: await one('SELECT COALESCE(SUM(amount),0) AS n FROM coin_spending'),
        walletCoins: await one('SELECT COALESCE(SUM(coins),0) AS n FROM users'),
      },
      series: days.map((d) => ({ day: d, reactions: 0, votes: 0, signups: signups.get(d) || 0, payments: payments.get(d) || 0, coinsSpent: spent.get(d) || 0 })),
      online: { now: webNow + appNow, site: webNow, app: appNow, today: webToday + appToday, todaySite: webToday, todayApp: appToday },
      app: { total: await pings("id IS NOT NULL", []), today: appToday, guestsToday: appToday - appUsersToday, usersToday: appUsersToday, online: appNow, newToday: 0 },
      celebrations: [],
      countedSince: new Date(startedAt).toISOString(),
      /* short totals other screens read */
      users, bots: totalBots, premium,
      banned: await count('SELECT COUNT(*) AS c FROM users WHERE banned=1'),
      coins: await one('SELECT COALESCE(SUM(coins),0) AS n FROM users'),
      giftsSent: await count('SELECT COUNT(*) AS c FROM gift_events'),
      reports: await count('SELECT COUNT(*) AS c FROM reports WHERE read=0'),
      maintenance: settings.maintenance,
    });
  }));

  /* ── who may pair a new bot onto this server ── */
  return {
    async pairingBlock(user) {
      const flags = await fleetFlags();
      if (user && user.isAdmin) return null;
      if (flags.adminOnly) return 'New bots cannot be paired right now. Please try again later.';
      if (flags.premiumOnly && !isPremium(user)) return 'Only premium accounts can pair a new bot right now.';
      if ((await count('SELECT COUNT(*) AS c FROM bots')) >= flags.capacity) return 'All bot slots are full. Please try again later.';
      return null;
    },
  };
};
