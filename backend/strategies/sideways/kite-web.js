const { chromium } = require('playwright');
const axios = require('axios');
const path  = require('path');
const fs    = require('fs');

const SESSION_DIR  = path.join(process.env.HOME || '', '.kite-playwright');
const SESSION_FILE = path.join(SESSION_DIR, 'session.json');
const KITE_BASE    = 'https://kite.zerodha.com';

// Operators confirmed from network intercept
const TRIGGER = { BUY: '<=', SELL: '>=' };

let _enctoken = null;
let _userId   = null;
let _browser  = null;

// ── Session ───────────────────────────────────────────────────────────────────

function loadSession() {
  try {
    if (!fs.existsSync(SESSION_FILE)) return false;
    const s = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    if (s.enctoken && new Date(s.expires) > new Date()) {
      _enctoken = s.enctoken;
      _userId   = s.userId || null;
      return true;
    }
  } catch {}
  return false;
}

function saveSession(enctoken, userId) {
  const expires = new Date();
  expires.setDate(expires.getDate() + 1);
  expires.setUTCHours(0, 30, 0, 0); // 6 AM IST
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ enctoken, userId, expires: expires.toISOString() }));
  _enctoken = enctoken;
  _userId   = userId;
}

function clearSession() {
  _enctoken = null;
  _userId   = null;
  if (fs.existsSync(SESSION_FILE)) fs.unlinkSync(SESSION_FILE);
}

// ── Login ─────────────────────────────────────────────────────────────────────

async function login() {
  if (!_browser?.isConnected()) {
    _browser = await chromium.launch({
      headless: false,
      slowMo: 50,
      args: ['--disable-blink-features=AutomationControlled'],
    });
  }
  const ctx = await _browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 800 },
  });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); });
  const page = await ctx.newPage();

  console.log('[kite-web] Opening Kite — please log in within 3 minutes');
  await page.goto(KITE_BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/kite\.zerodha\.com\/(dashboard|orders|holdings|funds|positions)/, { timeout: 180_000 });

  const cookies = await ctx.cookies(KITE_BASE);
  const enc    = cookies.find(c => c.name === 'enctoken');
  const userCk = cookies.find(c => c.name === 'user_id');
  if (!enc?.value) throw new Error('enctoken cookie not found after login');

  saveSession(enc.value, userCk?.value || null);
  console.log('[kite-web] Login successful, session saved');

  await page.close();
  await ctx.close();
  return enc.value;
}

async function getEnctoken() {
  if (_enctoken) return _enctoken;
  if (loadSession()) return _enctoken;
  return login();
}

// ── Kite REST helpers ─────────────────────────────────────────────────────────

function api(enctoken) {
  const headers = {
    Authorization:    `enctoken ${enctoken}`,
    'X-Kite-Version': '3.0.0',
    'Content-Type':   'application/x-www-form-urlencoded',
  };
  if (_userId) headers['X-Kite-Userid'] = _userId;
  return axios.create({ baseURL: KITE_BASE, headers });
}

async function withAuth(fn) {
  const token = await getEnctoken();
  try {
    return await fn(api(token));
  } catch (e) {
    if (e.response?.status === 403) {
      clearSession();
      throw new Error('Kite session expired — re-login needed');
    }
    const body = JSON.stringify(e.response?.data);
    throw new Error(`${e.message} — Kite: ${body}`);
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

async function getLoginStatus() {
  if (_enctoken) return { loggedIn: true };
  if (loadSession()) return { loggedIn: true };
  return { loggedIn: false };
}

async function getAlerts() {
  return withAuth(async (client) => {
    const { data } = await client.get('/oms/alerts');
    console.log(`[kite-web] getAlerts: ${(data.data || []).length} alerts fetched`);
    return data.data || [];
  });
}

async function createAlert(tradingsymbol, exchange, operator, price) {
  return withAuth(async (client) => {
    const side = operator === TRIGGER.BUY ? 'Buy' : 'Sell';
    const body = new URLSearchParams({
      name:             `${tradingsymbol} ${side}`,
      lhs_exchange:     exchange,
      lhs_tradingsymbol: tradingsymbol,
      lhs_attribute:    'LastTradedPrice',
      operator,
      rhs_type:         'constant',
      type:             'simple',
      rhs_constant:     String(price),
    });
    console.log(`[kite-web] createAlert: ${tradingsymbol} ${side} ${operator} ${price}`);
    const { data } = await client.post('/oms/alerts', body.toString());
    console.log(`[kite-web] createAlert response:`, JSON.stringify(data));
    return data.data;
  });
}

async function updateAlert(uuid, tradingsymbol, exchange, operator, price) {
  return withAuth(async (client) => {
    const side = operator === TRIGGER.BUY ? 'Buy' : 'Sell';
    const body = new URLSearchParams({
      name:              `${tradingsymbol} ${side}`,
      lhs_exchange:      exchange,
      lhs_tradingsymbol: tradingsymbol,
      lhs_attribute:     'LastTradedPrice',
      operator,
      rhs_type:          'constant',
      type:              'simple',
      rhs_constant:      String(price),
    });
    console.log(`[kite-web] updateAlert: uuid=${uuid} ${tradingsymbol} ${side} ${operator} ${price}`);
    const { data } = await client.put(`/oms/alerts/${uuid}`, body.toString());
    console.log(`[kite-web] updateAlert response:`, JSON.stringify(data));
    return data.data;
  });
}

async function deleteAlert(uuid) {
  return withAuth(async (client) => {
    await client.delete(`/oms/alerts/${uuid}`);
  });
}

module.exports = { getLoginStatus, getAlerts, createAlert, updateAlert, deleteAlert, login, TRIGGER };
