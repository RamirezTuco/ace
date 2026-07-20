const express = require('express');
const path    = require('path');
const fs      = require('fs');
const { spawn } = require('child_process');

const db = require('../../db');
const { getBatchLTP } = require('../sideways/kite');
const { computeValue } = require('./value');

const router = express.Router();

const FETCH_SCRIPT = path.join(__dirname, 'fetch_fundamentals.py');
const UNIVERSE_DIR = path.join(__dirname, 'universes');

// Value runs on the NIFTY 200 basket. Its index_constituents key is distinct
// from momentum's ('nifty-200') so removing a stock here never touches another
// strategy's list, even though both draw from the same universe file.
const INDEXES = {
  'nifty-200-value': { label: 'NIFTY 200', file: 'nifty-200.json' },
};

// Lookback options (quarters) the frontend dropdown exposes.
const LOOKBACKS = [4, 6, 8, 12];
const DEFAULT_LOOKBACK = 4;

// ── Helpers ──────────────────────────────────────────────────────────────────

function fetchFundamentals(yahooSymbol) {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', [FETCH_SCRIPT, yahooSymbol]);
    let out = '';
    proc.stdout.on('data', d => out += d);
    proc.stderr.on('data', () => {});
    proc.on('close', () => {
      try {
        const parsed = JSON.parse(out);
        if (parsed?.error) reject(new Error(parsed.error));
        else resolve({ quarters: parsed.quarters || [], longName: parsed.longName || null });
      } catch {
        reject(new Error(`Failed to parse fundamentals for ${yahooSymbol}`));
      }
    });
    proc.on('error', reject);
  });
}

// Fundamentals move only when a company reports — treat data pulled within the
// last ~25 days as fresh so a repeat refresh is a cheap no-op mid-quarter.
function isDataFresh(lastFetchDate) {
  if (!lastFetchDate) return false;
  return (Date.now() - new Date(lastFetchDate)) / (1000 * 60 * 60 * 24) <= 25;
}

// The freshness proxy is the newest earnings date we have stored; a stock that
// hasn't reported in >25 days will still be re-fetched, which is fine — the
// child process no-ops quickly when Yahoo returns the same quarters.
function seedUniverse(indexKey) {
  const meta = INDEXES[indexKey];
  if (!meta) return false;
  if (db.countConstituents.get(indexKey).n > 0) return true;
  const file = path.join(UNIVERSE_DIR, meta.file);
  if (!fs.existsSync(file)) return false;
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const s of list) {
    db.insertConstituent.run(indexKey, s.symbol.toUpperCase(), (s.exchange || 'NSE').toUpperCase(), s.name || s.symbol);
  }
  console.log(`[value] Seeded ${list.length} constituents for ${indexKey}`);
  return true;
}

function parseLookback(q) {
  const n = parseInt(q, 10);
  return LOOKBACKS.includes(n) ? n : DEFAULT_LOOKBACK;
}

// ── Indexes + lookback options (for frontend) ───────────────────────────────────

router.get('/indexes', (req, res) => {
  res.json({
    indexes: Object.entries(INDEXES).map(([key, m]) => ({
      key, label: m.label, count: db.countConstituents.get(key).n,
    })),
    lookbacks: LOOKBACKS,
    defaultLookback: DEFAULT_LOOKBACK,
  });
});

// ── Screener: EPS↑ / P/E↓ divergence ────────────────────────────────────────────
// Read-only over stored fundamentals; never fetches. Data changes solely via
// POST /refresh, keeping value on its own (quarterly) cadence.

router.get('/screener', async (req, res) => {
  const indexKey = req.query.index || 'nifty-200-value';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  const lookback = parseLookback(req.query.lookback);
  seedUniverse(indexKey);

  try {
    const constituents = db.getConstituents.all(indexKey);

    const withData = [];
    const missing  = [];
    for (const c of constituents) {
      const quarters = db.getFundamentals.all(c.symbol);
      if (!quarters.length) { missing.push(c.symbol); continue; }
      withData.push({ ...c, quarters, lastClose: quarters[quarters.length - 1].close });
    }

    // Live LTP where available, else the latest stored quarter close.
    const instruments = withData.map(c => `${c.exchange}:${c.symbol}`);
    const ltpMap = await getBatchLTP(instruments).catch(() => ({}));

    const rows = [];
    for (const c of withData) {
      const ltp = ltpMap[`${c.exchange}:${c.symbol}`] || c.lastClose || null;
      const v = computeValue(c.quarters, lookback, ltp);
      if (!v) { missing.push(c.symbol); continue; } // not enough quarterly history
      rows.push({
        symbol: c.symbol, exchange: c.exchange, name: c.name, ltp,
        currentPe: v.currentPe,
        ttmEpsNow: v.ttmEpsNow, ttmEpsPrev: v.ttmEpsPrev, epsChangePct: v.epsChangePct,
        peNow: v.peNow, pePrev: v.pePrev, peChangePct: v.peChangePct,
        match: v.match, score: v.score,
        fromDate: v.fromDate, toDate: v.toDate,
      });
    }

    // Qualifying divergences (EPS↑ & P/E↓) first, ranked by combined strength;
    // non-matches trail, so the page reads as a leaderboard of the setup.
    rows.sort((a, b) => {
      if (a.match !== b.match) return a.match ? -1 : 1;
      return b.score - a.score;
    });
    rows.forEach((r, i) => { r.rank = i + 1; });

    res.json({ index: indexKey, lookback, matches: rows.filter(r => r.match).length, rows, missing });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Remove a constituent from the basket (persisted) ────────────────────────────

router.delete('/constituents/:symbol', (req, res) => {
  const indexKey = req.query.index || 'nifty-200-value';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  db.deleteConstituent.run(indexKey, req.params.symbol.toUpperCase());
  res.json({ success: true });
});

// ── Refresh: seed universe + fetch/store quarterly fundamentals ──────────────────
// Iterates ONLY the value universe. Writes only the fundamentals table (and
// constituent names); it never touches the shared prices table.

router.post('/refresh', async (req, res) => {
  const indexKey = req.query.index || 'nifty-200-value';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  seedUniverse(indexKey);

  const constituents = db.getConstituents.all(indexKey);
  const results = { updated: 0, skipped: 0, errors: [] };
  console.log(`[value/refresh] ${indexKey} — ${constituents.length} constituents`);

  for (const c of constituents) {
    const sym = c.symbol;
    const yahooSym = `${sym}.${c.exchange === 'BSE' ? 'BO' : 'NS'}`;
    try {
      const { d: lastDate } = db.getLastFundamentalDate.get(sym);
      const { n: rowCount } = db.countFundamentals.get(sym);
      if (rowCount > 0 && isDataFresh(lastDate)) { results.skipped++; continue; }
      console.log(`[value/refresh] ${sym} — fetching fundamentals…`);
      const result = await fetchFundamentals(yahooSym);
      if (result.quarters.length > 0) db.insertFundamentals(sym, result.quarters);
      if (result.longName && (!c.name || c.name === sym)) {
        db.updateConstituentName.run(result.longName, indexKey, sym);
      }
      results.updated++;
    } catch (e) {
      console.error(`[value/refresh] ${sym} — error: ${e.message}`);
      results.errors.push({ symbol: sym, error: e.message });
    }
  }

  console.log(`[value/refresh] Done — ${results.updated} updated, ${results.skipped} skipped, ${results.errors.length} errors`);
  res.json(results);
});

module.exports = router;
