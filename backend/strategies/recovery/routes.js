const express = require('express');
const path    = require('path');
const fs      = require('fs');
const { spawn } = require('child_process');

const db = require('../../db');
const { getBatchLTP } = require('../sideways/kite');
const { computeRecovery } = require('./recovery');

const router = express.Router();

// Reuse the sideways OHLCV fetcher and the momentum Nifty 200 universe — recovery
// runs on the same large/mid-cap basket and shares the prices table, so there is
// no data duplication and it benefits from momentum's weekly refresh.
const FETCH_SCRIPT  = path.join(__dirname, '..', 'sideways', 'fetch_history.py');
const UNIVERSE_FILE = path.join(__dirname, '..', 'momentum', 'universes', 'nifty-200.json');
const INDEX_KEY = 'nifty-200';

// Window presets → trading days (frontend sends raw days; this is just for reference).
const VALID_WINDOWS = new Set([2, 5, 10, 21, 63, 126, 252]);

// ── Helpers ──────────────────────────────────────────────────────────────────

function fetchHistory(yahooSymbol, startDate = null) {
  return new Promise((resolve, reject) => {
    const args = [FETCH_SCRIPT, yahooSymbol];
    if (startDate) args.push(startDate);
    const proc = spawn('python3', args);
    let out = '';
    proc.stdout.on('data', d => out += d);
    proc.stderr.on('data', () => {});
    proc.on('close', () => {
      try {
        const parsed = JSON.parse(out);
        if (parsed?.error) reject(new Error(parsed.error));
        else resolve(Array.isArray(parsed) ? { candles: parsed, longName: null } : parsed);
      } catch {
        reject(new Error(`Failed to parse history for ${yahooSymbol}`));
      }
    });
    proc.on('error', reject);
  });
}

function isDataFresh(lastDate) {
  if (!lastDate) return false;
  return (Date.now() - new Date(lastDate)) / (1000 * 60 * 60 * 24) <= 6;
}

// Seed the shared nifty-200 constituents from the momentum universe JSON if empty.
function seedUniverse() {
  if (db.countConstituents.get(INDEX_KEY).n > 0) return true;
  if (!fs.existsSync(UNIVERSE_FILE)) return false;
  const list = JSON.parse(fs.readFileSync(UNIVERSE_FILE, 'utf8'));
  for (const s of list) {
    db.insertConstituent.run(INDEX_KEY, s.symbol.toUpperCase(), (s.exchange || 'NSE').toUpperCase(), s.name || s.symbol);
  }
  console.log(`[recovery] Seeded ${list.length} constituents for ${INDEX_KEY}`);
  return true;
}

const BUCKET_ORDER = { TURNING_UP: 0, STABILIZING: 1, FALLING: 2 };

// ── Screener: corrected stocks bucketed by bottoming stage ─────────────────────
// Read-only — serves stored candles, never fetches. Tunable via query params.

router.get('/screener', async (req, res) => {
  seedUniverse();

  let windowDays = parseInt(req.query.window, 10);
  if (!VALID_WINDOWS.has(windowDays)) windowDays = 252;
  let minDropPct = parseFloat(req.query.minDrop);
  if (!Number.isFinite(minDropPct) || minDropPct < 0) minDropPct = 20;
  const bucket = req.query.bucket && req.query.bucket !== 'all' ? req.query.bucket : null;

  try {
    const constituents = db.getConstituents.all(INDEX_KEY);

    const withData = [];
    const missing  = [];
    for (const c of constituents) {
      const candles = db.getPrices.all(c.symbol);
      if (!candles.length) { missing.push(c.symbol); continue; }
      withData.push({ ...c, candles, lastClose: candles[candles.length - 1].close });
    }

    const instruments = withData.map(c => `${c.exchange}:${c.symbol}`);
    const ltpMap = await getBatchLTP(instruments);

    let rows = [];
    for (const c of withData) {
      const ltp = ltpMap[`${c.exchange}:${c.symbol}`] || c.lastClose || null;
      const m = computeRecovery(c.candles, ltp, { windowDays, minDropPct });
      if (!m) continue; // not significantly corrected (or too little history)
      rows.push({ symbol: c.symbol, exchange: c.exchange, name: c.name, ltp, ...m });
    }

    if (bucket) rows = rows.filter(r => r.bucket === bucket);

    // Group by bucket (Turning Up → Stabilizing → Falling); within each, the most
    // actionable first: turning-up by strongest bounce, stabilizing by calmest
    // range, falling by deepest drop.
    rows.sort((a, b) => {
      if (a.bucket !== b.bucket) return BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];
      if (a.bucket === 'TURNING_UP')  return b.recovery - a.recovery;
      if (a.bucket === 'STABILIZING') return a.vol20 - b.vol20;
      return b.dropPct - a.dropPct; // FALLING
    });
    rows.forEach((r, i) => { r.rank = i + 1; });

    res.json({ rows, missing, params: { windowDays, minDropPct, bucket: bucket || 'all' } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Refresh: fetch/store price history for the nifty-200 basket ─────────────────
// Iterates only the nifty-200 constituents (shared with momentum). 6-day freshness.

router.post('/refresh', async (req, res) => {
  seedUniverse();

  const constituents = db.getConstituents.all(INDEX_KEY);
  const results = { updated: 0, skipped: 0, errors: [] };
  console.log(`[recovery/refresh] ${INDEX_KEY} — ${constituents.length} constituents`);

  for (const c of constituents) {
    const sym = c.symbol;
    const yahooSym = `${sym}.${c.exchange === 'BSE' ? 'BO' : 'NS'}`;
    try {
      const { d: lastDate } = db.getLastDate.get(sym);
      const { n: rowCount } = db.countPrices.get(sym);
      if (isDataFresh(lastDate)) { results.skipped++; continue; }
      const startDate = rowCount > 0 ? lastDate : null;
      console.log(`[recovery/refresh] ${sym} — fetching${startDate ? ` from ${startDate}` : ' (initial 3y)'}…`);
      const result = await fetchHistory(yahooSym, startDate);
      if (result.candles.length > 0) db.insertPrices(sym, result.candles);
      if (result.longName && (!c.name || c.name === sym)) {
        db.updateConstituentName.run(result.longName, INDEX_KEY, sym);
      }
      results.updated++;
    } catch (e) {
      console.error(`[recovery/refresh] ${sym} — error: ${e.message}`);
      results.errors.push({ symbol: sym, error: e.message });
    }
  }

  console.log(`[recovery/refresh] Done — ${results.updated} updated, ${results.skipped} skipped, ${results.errors.length} errors`);
  res.json(results);
});

module.exports = router;
