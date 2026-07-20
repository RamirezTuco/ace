const express = require('express');
const path    = require('path');
const fs      = require('fs');
const { spawn } = require('child_process');

const db = require('../../db');
const { getBatchLTP } = require('../sideways/kite');

const router = express.Router();

// Reuse the sideways OHLCV fetcher — it's a generic yfinance downloader.
const FETCH_SCRIPT = path.join(__dirname, '..', 'sideways', 'fetch_history.py');
const UNIVERSE_DIR = path.join(__dirname, 'universes');

// Registry of supported index baskets. Each maps to a universe JSON in ./universes.
const INDEXES = {
  'nifty-50':          { label: 'NIFTY 50',         file: 'nifty-50.json' },
  'nifty-next-50':     { label: 'NIFTY Next 50',    file: 'nifty-next-50.json' },
  'nifty-midcap-150':  { label: 'NIFTY Midcap 150', file: 'nifty-midcap-150.json' },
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

function isDataFresh(lastDate) {
  if (!lastDate) return false;
  return (Date.now() - new Date(lastDate)) / (1000 * 60 * 60 * 24) <= 1;
}

// Seed the index_constituents table from the universe JSON on first use.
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
  console.log(`[drawdown] Seeded ${list.length} constituents for ${indexKey}`);
  return true;
}

// Peak (high) over stored candles + the date it occurred.
function computePeak(candles) {
  let peak = -Infinity;
  let peakDate = null;
  for (const c of candles) {
    if (c.high != null && c.high > peak) { peak = c.high; peakDate = c.time; }
  }
  return peak === -Infinity ? { peak: null, peakDate: null } : { peak, peakDate };
}

// ── Indexes (for frontend tabs) ───────────────────────────────────────────────

router.get('/indexes', (req, res) => {
  res.json(Object.entries(INDEXES).map(([key, m]) => ({
    key,
    label: m.label,
    count: db.countConstituents.get(key).n,
  })));
});

// ── Screener: stocks sorted by drawdown from their 3-year high ─────────────────

router.get('/screener', async (req, res) => {
  const indexKey = req.query.index || 'nifty-next-50';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  seedUniverse(indexKey);

  try {
    const constituents = db.getConstituents.all(indexKey);

    const withData = [];
    const missing  = [];
    for (const c of constituents) {
      const candles = db.getPrices.all(c.symbol);
      if (!candles.length) { missing.push(c.symbol); continue; }
      const { peak, peakDate } = computePeak(candles);
      const lastClose = candles[candles.length - 1].close;
      withData.push({ ...c, peak, peakDate, lastClose });
    }

    // Live LTP where available, else last stored close.
    const instruments = withData.map(c => `${c.exchange}:${c.symbol}`);
    const ltpMap = await getBatchLTP(instruments);

    const rows = withData.map(c => {
      const ltp = ltpMap[`${c.exchange}:${c.symbol}`] || c.lastClose || null;
      const drawdownPct = (ltp != null && c.peak)
        ? parseFloat(((c.peak - ltp) / c.peak * 100).toFixed(2))
        : null;
      return {
        symbol: c.symbol, exchange: c.exchange, name: c.name,
        ltp, peak: c.peak, peakDate: c.peakDate, drawdownPct,
      };
    });

    // Biggest drop from the high first (most "value" by this thesis).
    rows.sort((a, b) => {
      if (a.drawdownPct === null) return 1;
      if (b.drawdownPct === null) return -1;
      return b.drawdownPct - a.drawdownPct;
    });

    res.json({ index: indexKey, rows, missing });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Remove a constituent from an index basket ─────────────────────────────────
// Persists in the DB. seedUniverse only repopulates when the basket is empty,
// so a removed stock won't reappear on refresh.
router.delete('/constituents/:symbol', (req, res) => {
  const indexKey = req.query.index || 'nifty-next-50';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  db.deleteConstituent.run(indexKey, req.params.symbol.toUpperCase());
  res.json({ success: true });
});

// ── Refresh: seed universe + fetch/store price history ─────────────────────────

router.post('/refresh', async (req, res) => {
  const indexKey = req.query.index || 'nifty-next-50';
  if (!INDEXES[indexKey]) return res.status(404).json({ error: `Unknown index '${indexKey}'` });
  seedUniverse(indexKey);

  const constituents = db.getConstituents.all(indexKey);
  const results = { updated: 0, skipped: 0, errors: [] };
  console.log(`[drawdown/refresh] ${indexKey} — ${constituents.length} constituents`);

  for (const c of constituents) {
    const sym = c.symbol;
    const yahooSym = `${sym}.${c.exchange === 'BSE' ? 'BO' : 'NS'}`;
    try {
      const { d: lastDate } = db.getLastDate.get(sym);
      const { n: rowCount } = db.countPrices.get(sym);
      if (isDataFresh(lastDate)) { results.skipped++; continue; }
      const startDate = rowCount > 0 ? lastDate : null;
      console.log(`[drawdown/refresh] ${sym} — fetching${startDate ? ` from ${startDate}` : ' (initial 3y)'}…`);
      const result = await fetchHistory(yahooSym, startDate);
      if (result.candles.length > 0) db.insertPrices(sym, result.candles);
      if (result.longName && (!c.name || c.name === sym)) {
        db.updateConstituentName.run(result.longName, indexKey, sym);
      }
      results.updated++;
    } catch (e) {
      console.error(`[drawdown/refresh] ${sym} — error: ${e.message}`);
      results.errors.push({ symbol: sym, error: e.message });
    }
  }

  console.log(`[drawdown/refresh] Done — ${results.updated} updated, ${results.skipped} skipped, ${results.errors.length} errors`);
  res.json(results);
});

module.exports = router;
