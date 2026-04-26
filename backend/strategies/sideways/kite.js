const fs = require('fs');
const path = require('path');

const TOKEN_PATH = path.join(process.env.HOME || '', '.kite-mcp', 'token.json');
const CREDS_PATH = path.join(process.env.HOME || '', '.kite-mcp', 'credentials.json');

function loadKiteAuth() {
  try {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    const creds = JSON.parse(fs.readFileSync(CREDS_PATH, 'utf8'));
    const isExpired = Date.now() >= token.expires_at - 5 * 60 * 1000;
    return { token, creds, isExpired };
  } catch {
    return null;
  }
}

async function getKiteStatus() {
  const auth = loadKiteAuth();
  if (!auth) return { authenticated: false, reason: 'No Kite credentials found at ~/.kite-mcp/' };
  if (auth.isExpired) return { authenticated: false, reason: 'Kite token expired — run: npx kite-mcp auth' };
  return { authenticated: true, userId: auth.token.user_id, userName: auth.token.user_name };
}

let _kite = null;
function getKiteClient() {
  const auth = loadKiteAuth();
  if (!auth || auth.isExpired) { _kite = null; return null; }
  if (!_kite) {
    try {
      const { KiteConnect } = require('kiteconnect');
      _kite = new KiteConnect({ api_key: auth.creds.api_key });
      _kite.setAccessToken(auth.token.access_token);
    } catch {
      return null;
    }
  }
  return _kite;
}

async function getLTP(instrument) {
  const kite = getKiteClient();
  if (!kite) return null;
  try {
    const result = await kite.getLTP([instrument]);
    return result[instrument]?.last_price || null;
  } catch {
    return null;
  }
}

async function getBatchLTP(instruments) {
  const kite = getKiteClient();
  if (!kite || !instruments.length) return {};
  try {
    const result = await kite.getLTP(instruments);
    return Object.fromEntries(
      Object.entries(result).map(([k, v]) => [k, v.last_price])
    );
  } catch {
    return {};
  }
}

module.exports = { getKiteStatus, getLTP, getBatchLTP };
