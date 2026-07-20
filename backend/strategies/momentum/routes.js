const express = require('express');
const path    = require('path');
const fs      = require('fs');
const { spawn } = require('child_process');

const db = require('../../db');
const { getBatchLTP } = require('../sideways/kite');
const { computeMomentum } = require('./momentum');

const router = express.Router();

// Reuse the sideways OHLCV fetcher — it's a generic yfinance downloader.
const FETCH_SCRIPT = path.join(__dirname, '..', 'sideways', 'fetch_history.py');
const UNIVERSE_DIR = path.join(__dirname, 'universes');

// Momentum runs on a single large/mid-cap basket. Its universe JSON and
// index_constituents key are independent of the drawdown strategy's.
const INDEXES = {
  'nifty-200': { label: 'NIFTY 200', file: 'nifty-200.json' },
};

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

// Momentum is refreshed on a weekly cadence — treat data fetched within the
// last 6 days as fresh so an accidental double-click is a cheap no-op.
function isDataFresh(lastDate) {
  if (!lastDate) return false;
  return (Date.now() - new Date(lastDate)) / (1000 * 60 * 60 * 24) <= 6;
}

// Seed index_constituents from the universe JSON on first use.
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
  console.log(`[momentum] Seeded ${list.length} constituents for ${indexKey}`);
  return true;
}

// ── Indexes (for frontend) ─────────────────────────────────────────────────────

router.get('/indexes', (req, res) => {
  res.json(Object.entries(INDEXES).map(([key, m]) => ({
    key,
    label: m.label,
    count: db.countConstituents.get(key).n,
  })));
});

// ── Screener: read-only momentum leaderboard ───────────────────────────────────
// Serves stored candles only; never fetches. Price data changes solely via
// POST /refresh, keeping momentum on its own (weekly) cadence.

router.get('/screener', async (req, res) => {
  const indexKey = req.query.index || 'nifty-200';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  seedUniverse(indexKey);

  try {
    const constituents = db.getConstituents.all(indexKey);

    const withData = [];
    const missing  = [];
    for (const c of constituents) {
      const candles = db.getPrices.all(c.symbol);
      if (!candles.length) { missing.push(c.symbol); continue; }
      withData.push({ ...c, candles, lastClose: candles[candles.length - 1].close });
    }

    // Live LTP where available, else last stored close.
    const instruments = withData.map(c => `${c.exchange}:${c.symbol}`);
    const ltpMap = await getBatchLTP(instruments);

    const rows = [];
    for (const c of withData) {
      const ltp = ltpMap[`${c.exchange}:${c.symbol}`] || c.lastClose || null;
      const m = computeMomentum(c.candles, ltp);
      if (!m) { missing.push(c.symbol); continue; } // not enough history
      rows.push({
        symbol: c.symbol, exchange: c.exchange, name: c.name, ltp,
        ret12_1: m.ret12_1, ret6m: m.ret6m,
        dma200: m.dma200, above200DMA: m.above200DMA,
        high52w: m.high52w, pctFrom52wHigh: m.pctFrom52wHigh,
      });
    }

    // Strongest 12-1 momentum first, with the 200-DMA trend filter applied as a
    // tiebreak: eligible (above-DMA) names rank ahead of any below-DMA name.
    rows.sort((a, b) => {
      if (a.above200DMA !== b.above200DMA) return a.above200DMA ? -1 : 1;
      if (a.ret12_1 === null) return 1;
      if (b.ret12_1 === null) return -1;
      return b.ret12_1 - a.ret12_1;
    });
    rows.forEach((r, i) => { r.rank = i + 1; });

    res.json({ index: indexKey, rows, missing });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Remove a constituent from the basket (persisted) ────────────────────────────

router.delete('/constituents/:symbol', (req, res) => {
  const indexKey = req.query.index || 'nifty-200';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  db.deleteConstituent.run(indexKey, req.params.symbol.toUpperCase());
  res.json({ success: true });
});

// ── Refresh: seed universe + fetch/store price history ──────────────────────────
// Iterates ONLY the momentum universe. No other strategy's refresh touches it,
// and this never iterates another strategy's stocks.

router.post('/refresh', async (req, res) => {
  const indexKey = req.query.index || 'nifty-200';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  seedUniverse(indexKey);

  const constituents = db.getConstituents.all(indexKey);
  const results = { updated: 0, skipped: 0, errors: [] };
  console.log(`[momentum/refresh] ${indexKey} — ${constituents.length} constituents`);

  for (const c of constituents) {
    const sym = c.symbol;
    const yahooSym = `${sym}.${c.exchange === 'BSE' ? 'BO' : 'NS'}`;
    try {
      const { d: lastDate } = db.getLastDate.get(sym);
      const { n: rowCount } = db.countPrices.get(sym);
      if (isDataFresh(lastDate)) { results.skipped++; continue; }
      const startDate = rowCount > 0 ? lastDate : null;
      console.log(`[momentum/refresh] ${sym} — fetching${startDate ? ` from ${startDate}` : ' (initial 3y)'}…`);
      const result = await fetchHistory(yahooSym, startDate);
      if (result.candles.length > 0) db.insertPrices(sym, result.candles);
      if (result.longName && (!c.name || c.name === sym)) {
        db.updateConstituentName.run(result.longName, indexKey, sym);
      }
      results.updated++;
    } catch (e) {
      console.error(`[momentum/refresh] ${sym} — error: ${e.message}`);
      results.errors.push({ symbol: sym, error: e.message });
    }
  }

  console.log(`[momentum/refresh] Done — ${results.updated} updated, ${results.skipped} skipped, ${results.errors.length} errors`);
  res.json(results);
});

module.exports = router;
