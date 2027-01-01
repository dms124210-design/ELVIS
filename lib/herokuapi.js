'use strict';
/**
 * lib/herokuapi.js — Heroku Platform API client for SONIC PRO
 *
 * Uses the public Heroku Platform API (https://api.heroku.com) and the
 * Heroku Builds API (https://builds.heroku.com) so the site can:
 *   - create an app for a user's WhatsApp bot
 *   - set config vars (SESSION_ID, OWNER_NUMBER, PAIRING_CODE, …)
 *   - deploy the bot source (git build or tarball)
 *   - check dyno status / logs
 *   - restart the dyno
 *   - delete the app
 *
 * Requires HEROKU_API_KEY in the environment (.env).
 * Every method throws HerokuApiError with a clear, user-readable message.
 */

const API_BASE = 'https://api.heroku.com';
const BUILD_BASE = 'https://builds.heroku.com';
const ACCEPT = 'application/vnd.heroku+json; version=3';

class HerokuApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'HerokuApiError';
    this.status = status || 0;
    this.body = body || null;
  }
}

function cleanKey(key) {
  return String(key || '').trim().replace(/^["']|["']$/g, '');
}

class HerokuAPI {
  constructor(apiKey, options = {}) {
    this.apiKey = cleanKey(apiKey || process.env.HEROKU_API_KEY || '');
    this.region = options.region || process.env.HEROKU_REGION || 'eu';
    this.team = options.team || process.env.HEROKU_TEAM || '';
    this.timeoutMs = options.timeoutMs || 30000;
  }

  assertKey() {
    if (!this.apiKey) {
      throw new HerokuApiError(
        'HEROKU_API_KEY is not set. Add it to your .env file ' +
          '(https://dashboard.heroku.com/account → API Key → Reveal) and restart the server.'
      );
    }
  }

  async request(method, url, body, extraHeaders = {}) {
    this.assertKey();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: ACCEPT,
          'Content-Type': 'application/json',
          'User-Agent': 'sonicpro-v4/4.0',
          ...extraHeaders,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (e) {
        data = { raw: text };
      }
      if (!res.ok) {
        const id = data && (data.id || data.message || data.error);
        const detail = id ? String(id) : (text || '').slice(0, 300);
        let msg = `Heroku API ${method} ${url.replace(API_BASE, '').replace(BUILD_BASE, '')} failed (${res.status})`;
        if (res.status === 401) msg = 'Heroku rejected the API key (401). Check HEROKU_API_KEY in .env.';
        else if (res.status === 403) msg = 'This Heroku key is not allowed to perform that action (403): ' + detail;
        else if (res.status === 404) msg = 'Heroku resource not found (404): ' + detail;
        else if (res.status === 422) msg = 'Heroku rejected the request (422): ' + detail;
        else if (res.status === 429) msg = 'Heroku rate limit reached (429). Try again shortly.';
        else msg += ': ' + detail;
        throw new HerokuApiError(msg, res.status, data);
      }
      return data;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new HerokuApiError('Heroku API request timed out after ' + this.timeoutMs + 'ms');
      }
      if (err instanceof HerokuApiError) throw err;
      throw new HerokuApiError('Could not reach the Heroku API: ' + (err && err.message ? err.message : String(err)));
    } finally {
      clearTimeout(timer);
    }
  }

  api(method, pathname, body) {
    return this.request(method, API_BASE + pathname, body);
  }

  /* ───────────── account / apps ───────────── */

  async getAccount() {
    return this.api('GET', '/account');
  }

  async listApps(range) {
    const q = range ? `?range=${encodeURIComponent(range)}` : '';
    return this.api('GET', `/apps${q}`);
  }

  async getApp(appName) {
    return this.api('GET', `/apps/${encodeURIComponent(appName)}`);
  }

  async appExists(appName) {
    try {
      const app = await this.getApp(appName);
      return !!(app && app.id);
    } catch (e) {
      if (e.status === 404) return false;
      throw e;
    }
  }

  async createApp(appName, region) {
    const body = { region: region || this.region };
    if (appName) body.name = appName;
    return this.api('POST', '/apps', body);
  }

  /** Creates an app; if the name is taken, retries with a random suffix. */
  async createAppSmart(baseName, region) {
    const name = String(baseName || `sonicpro-bot-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 30);
    try {
      return await this.createApp(name, region);
    } catch (e) {
      if (e.status !== 422) throw e;
    }
    for (let i = 0; i < 4; i++) {
      const suffix = Math.random().toString(36).slice(2, 7);
      try {
        return await this.createApp(`${name}-${suffix}`.slice(0, 30), region);
      } catch (e) {
        if (e.status !== 422) throw e;
      }
    }
    throw new HerokuApiError('Could not find a free Heroku app name. Try another app name.');
  }

  async deleteApp(appName) {
    return this.api('DELETE', `/apps/${encodeURIComponent(appName)}`);
  }

  /* ───────────── config vars ───────────── */

  async getConfigVars(appName) {
    return this.api('GET', `/apps/${encodeURIComponent(appName)}/config-vars`);
  }

  async setConfigVars(appName, vars) {
    const payload = {};
    for (const [k, v] of Object.entries(vars || {})) payload[k] = v == null ? '' : String(v);
    return this.api('PATCH', `/apps/${encodeURIComponent(appName)}/config-vars`, payload);
  }

  async deleteConfigVar(appName, key) {
    return this.api('DELETE', `/apps/${encodeURIComponent(appName)}/config-vars/${encodeURIComponent(key)}`);
  }

  /* ───────────── builds / deploy ───────────── */

  /** Deploy from a git URL (Heroku builds API). Returns the build object. */
  async deployFromGit(appName, repoUrl, branch, configVars = {}) {
    const url = repoUrl || process.env.BOT_GIT_URL || '';
    if (!url) throw new HerokuApiError('BOT_GIT_URL is not set in .env — nothing to deploy.');
    const body = {
      source_blob: {
        url,
        version: branch || process.env.BOT_GIT_BRANCH || 'main',
        ...(configVars && Object.keys(configVars).length ? { checksum: null } : {}),
      },
    };
    return this.request('POST', `${BUILD_BASE}/apps/${encodeURIComponent(appName)}/builds`, body);
  }

  /** Deploy a public tarball URL. */
  async deployFromTarball(appName, tarballUrl) {
    if (!tarballUrl) throw new HerokuApiError('A tarball URL is required to deploy.');
    return this.request('POST', `${BUILD_BASE}/apps/${encodeURIComponent(appName)}/builds`, {
      source_blob: { url: tarballUrl },
    });
  }

  async listBuilds(appName) {
    return this.api('GET', `/apps/${encodeURIComponent(appName)}/builds`);
  }

  async getBuild(appName, buildId) {
    return this.api('GET', `/apps/${encodeURIComponent(appName)}/builds/${encodeURIComponent(buildId)}`);
  }

  /* ───────────── dynos / status / logs ───────────── */

  async listDynos(appName) {
    return this.api('GET', `/apps/${encodeURIComponent(appName)}/dynos`);
  }

  async restartAllDynos(appName) {
    return this.api('DELETE', `/apps/${encodeURIComponent(appName)}/dynos`);
  }

  async restartDyno(appName, dynoIdOrName) {
    return this.api('DELETE', `/apps/${encodeURIComponent(appName)}/dynos/${encodeURIComponent(dynoIdOrName)}`);
  }

  /** Returns { app, dynos, state: 'up'|'down'|'building', updatedAt }. */
  async getAppStatus(appName) {
    const app = await this.getApp(appName);
    const dynos = await this.listDynos(appName);
    const states = (dynos || []).map((d) => d.state);
    let state = 'down';
    if (states.includes('up')) state = 'up';
    else if (states.includes('starting')) state = 'starting';
    return {
      app: { id: app.id, name: app.name, web_url: app.web_url, created_at: app.created_at },
      dynos: (dynos || []).map((d) => ({ id: d.id, name: d.name, state: d.state, type: d.type, updated_at: d.updated_at })),
      state,
      updatedAt: app.updated_at,
    };
  }

  /** Heroku log sessions (streaming API). Returns a session URL (+ expires). */
  async createLogSession(appName, lines = 200) {
    const s = await this.api('POST', `/apps/${encodeURIComponent(appName)}/log-sessions`, {
      lines,
      tail: false,
      dyno: false,
    });
    return { url: s.logplex_url || s.url, expires: s.expires_at };
  }

  /** Fetch the last N log lines as a single string. */
  async getLogs(appName, lines = 200) {
    const session = await this.createLogSession(appName, lines);
    if (!session.url) return '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(session.url, { signal: controller.signal });
      return await res.text();
    } catch (e) {
      throw new HerokuApiError('Could not read Heroku logs: ' + e.message);
    } finally {
      clearTimeout(timer);
    }
  }

  /* ───────────── one-call bot provisioner ───────────── */

  /**
   * Creates the app, sets SESSION_ID / OWNER_NUMBER and friends, triggers a
   * git build. Returns everything the deploy flow needs.
   */
  async provisionBot({ appName, env = {}, repoUrl, branch }) {
    const app = await this.createAppSmart(appName || process.env.BOT_APP_PREFIX || 'sonicpro-bot');
    const vars = {
      OWNER_NUMBER: env.OWNER_NUMBER || '',
      SESSION_ID: env.SESSION_ID || '',
      PAIRING_CODE: env.PAIRING_CODE || '',
      BOT_NAME: env.BOT_NAME || 'SONIC PRO',
      PREFIX: env.PREFIX || '.',
      NODE_ENV: 'production',
      ...env,
    };
    if (Object.keys(vars).length) await this.setConfigVars(app.name, vars);
    let build = null;
    try {
      build = await this.deployFromGit(app.name, repoUrl, branch, vars);
    } catch (e) {
      build = { error: e.message };
    }
    return { app: { id: app.id, name: app.name, web_url: app.web_url }, build, vars: Object.keys(vars) };
  }
}

module.exports = HerokuAPI;
module.exports.HerokuAPI = HerokuAPI;
module.exports.HerokuApiError = HerokuApiError;
