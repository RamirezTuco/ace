const express = require('express');
const path    = require('path');
const { spawn } = require('child_process');

const db = require('../../db');
const { getKiteStatus, getLTP, getBatchLTP } = require('./kite');
const { computeTechnical, findSupportResistance, computeRange } = require('./technical');
const kiteWeb = require('./kite-web');

const router = express.Router();

const FETCH_SCRIPT = path.join(__dirname, 'fetch_history.py');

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
  return (Date.now() - new Date(lastDate)) / (1000 * 60 * 60 * 24) <= 4;
}

// ── Status ────────────────────────────────────────────────────────────────────

router.get('/status', async (req, res) => {
  res.json(await getKiteStatus());
});

// ── Stocks ────────────────────────────────────────────────────────────────────

router.get('/stocks', (req, res) => {
  res.json(db.getAllStocks.all());
});

router.post('/stocks', (req, res) => {
  const { symbol, exchange = 'NSE', name = '' } = req.body;
  if (!symbol) return res.status(400).json({ error: 'symbol required' });
  const sym = symbol.toUpperCase().trim();
  if (db.getStock.get(sym)) return res.status(409).json({ error: 'Stock already in list' });
  db.insertStock.run(sym, exchange.toUpperCase(), name || sym);
  res.json({ success: true });
});

router.delete('/stocks/:symbol', (req, res) => {
  const sym = req.params.symbol.toUpperCase();
  db.deleteStock.run(sym);
  db.deleteAlert.run(sym);
  res.json({ success: true });
});

// ── Stock data ────────────────────────────────────────────────────────────────

router.get('/stock/:symbol/data', async (req, res) => {
  const sym   = req.params.symbol.toUpperCase();
  const stock = db.getStock.get(sym) || { symbol: sym, exchange: 'NSE', name: sym };
  const yahooSym = `${sym}.${stock.exchange === 'BSE' ? 'BO' : 'NS'}`;

  try {
    const { d: lastDate } = db.getLastDate.get(sym);
    const { n: rowCount } = db.countPrices.get(sym);

    if (!isDataFresh(lastDate)) {
      const startDate = rowCount > 0 ? lastDate : null;
      console.log(`[sideways/${sym}] Fetching ${startDate ? `incremental from ${startDate}` : '3-year initial'}…`);
      const result = await fetchHistory(yahooSym, startDate);

      if (result.candles.length > 0) {
        db.insertPrices(sym, result.candles);
        console.log(`[sideways/${sym}] Stored ${result.candles.length} new candles`);
      }
      if (result.longName && stock.name === sym) {
        db.updateName.run(result.longName, sym);
        stock.name = result.longName;
      }
    }

    const candles = db.getPrices.all(sym);
    if (!candles.length) return res.status(404).json({ error: `No price data for ${sym}` });

    const technical = computeTechnical(candles);
    const { support, resistance } = findSupportResistance(candles);
    const { suggestedBuy, suggestedSell } = computeRange(candles);

    let ltp = candles[candles.length - 1].close;
    const kiteLTP = await getLTP(`${stock.exchange}:${sym}`);
    if (kiteLTP) ltp = kiteLTP;

    const alert = db.getAlert.get(sym);

    res.json({
      symbol:   sym,
      name:     db.getStock.get(sym)?.name || stock.name,
      exchange: stock.exchange,
      candles,
      ltp,
      technical,
      support,
      resistance,
      suggestedBuy,
      suggestedSell,
      alert: alert ? { buy: alert.buy, sell: alert.sell } : null,
    });
  } catch (err) {
    console.error(`[sideways/${sym}] Error:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Alerts ────────────────────────────────────────────────────────────────────

router.get('/alerts', (req, res) => {
  const map = {};
  for (const r of db.getAllAlerts.all()) map[r.symbol] = { buy: r.buy, sell: r.sell };
  res.json(map);
});

router.put('/alerts/:symbol', (req, res) => {
  const sym = req.params.symbol.toUpperCase();
  const { buy, sell } = req.body;
  if (buy == null || sell == null) return res.status(400).json({ error: 'buy and sell required' });
  db.upsertAlert.run(sym, buy, sell);
  res.json({ success: true });
});

router.delete('/alerts/:symbol', (req, res) => {
  db.deleteAlert.run(req.params.symbol.toUpperCase());
  res.json({ success: true });
});

router.post('/alerts/migrate', (req, res) => {
  const alerts = req.body;
  let migrated = 0;
  for (const [sym, { buy, sell }] of Object.entries(alerts)) {
    if (buy != null && sell != null) { db.upsertAlert.run(sym.toUpperCase(), buy, sell); migrated++; }
  }
  res.json({ migrated });
});

// ── Proximity ─────────────────────────────────────────────────────────────────

router.get('/proximity', async (req, res) => {
  try {
    const alerts = db.getAllAlerts.all().filter(a => a.buy != null && a.sell != null);
    const stocks  = Object.fromEntries(db.getAllStocks.all().map(s => [s.symbol, s]));

    // Last close price from DB for each symbol
    const lastClose = {};
    for (const a of alerts) {
      const row = db.getLastDate.get(a.symbol);
      if (row?.d) {
        const prices = db.getPrices.all(a.symbol);
        if (prices.length) lastClose[a.symbol] = prices[prices.length - 1].close;
      }
    }

    // Batch LTP from Kite if available
    const instruments = alerts.map(a => `${(stocks[a.symbol]?.exchange || 'NSE')}:${a.symbol}`);
    const ltpMap = await getBatchLTP(instruments);

    const rows = alerts.map(({ symbol, buy, sell }) => {
      const exchange = stocks[symbol]?.exchange || 'NSE';
      const ltp = ltpMap[`${exchange}:${symbol}`] || lastClose[symbol] || null;
      const pctToBuy  = ltp != null ? parseFloat(((ltp - buy)  / buy  * 100).toFixed(2)) : null;
      const pctToSell = ltp != null ? parseFloat(((ltp - sell) / sell * 100).toFixed(2)) : null;
      return { symbol, exchange, ltp, buy, sell, pctToBuy, pctToSell };
    });

    // Sort: smallest positive pctToBuy first (closest above buy), then negatives (already below)
    rows.sort((a, b) => {
      if (a.pctToBuy === null) return 1;
      if (b.pctToBuy === null) return -1;
      const aN = a.pctToBuy < 0 ? a.pctToBuy + 1000 : a.pctToBuy;
      const bN = b.pctToBuy < 0 ? b.pctToBuy + 1000 : b.pctToBuy;
      return aN - bN;
    });

    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Kite web sync ─────────────────────────────────────────────────────────────

router.get('/kite/login-status', async (req, res) => {
  res.json(await kiteWeb.getLoginStatus());
});

router.post('/kite/login', async (req, res) => {
  try {
    await kiteWeb.login();
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Returns diff: for each app alert, compare vs existing Kite alerts
router.get('/kite/diff', async (req, res) => {
  try {
    const kiteAlerts = await kiteWeb.getAlerts();
    const appAlerts  = db.getAllAlerts.all();
    const stocks     = Object.fromEntries(db.getAllStocks.all().map(s => [s.symbol, s.exchange]));

    // Index Kite alerts by (symbol, operator) → alert object
    const kiteIndex = {};
    for (const a of kiteAlerts) {
      const key = `${a.lhs_tradingsymbol}:${a.operator}`;
      kiteIndex[key] = a;
    }

    const rows = appAlerts.filter(a => a.buy != null && a.sell != null).map(({ symbol, buy, sell }) => {
      const exchange = stocks[symbol] || 'NSE';
      const kBuy  = kiteIndex[`${symbol}:${kiteWeb.TRIGGER.BUY}`];
      const kSell = kiteIndex[`${symbol}:${kiteWeb.TRIGGER.SELL}`];

      const buyStatus  = !kBuy  ? 'NEW' : kBuy.rhs_constant  !== buy  ? 'CHANGED' : 'SAME';
      const sellStatus = !kSell ? 'NEW' : kSell.rhs_constant !== sell ? 'CHANGED' : 'SAME';

      return {
        symbol, exchange, buy, sell,
        kite: {
          buy:  kBuy  ? { uuid: kBuy.uuid,  price: kBuy.rhs_constant  } : null,
          sell: kSell ? { uuid: kSell.uuid, price: kSell.rhs_constant } : null,
        },
        status: { buy: buyStatus, sell: sellStatus },
      };
    });

    res.json(rows);
  } catch (e) {
    res.status(e.message.includes('expired') ? 401 : 500).json({ error: e.message });
  }
});

// Execute the sync: only act on rows where status !== SAME
router.post('/kite/sync', async (req, res) => {
  try {
    const { rows } = req.body; // array of diff rows selected for sync
    const results = [];

    for (const row of rows) {
      const { symbol, exchange, buy, sell, kite, status } = row;

      // BUY alert
      if (status.buy !== 'SAME') {
        if (status.buy === 'NEW') {
          const r = await kiteWeb.createAlert(symbol, exchange, kiteWeb.TRIGGER.BUY, buy);
          results.push({ symbol, type: 'BUY', action: 'CREATED', uuid: r?.uuid });
        } else {
          await kiteWeb.updateAlert(kite.buy.uuid, symbol, exchange, kiteWeb.TRIGGER.BUY, buy);
          results.push({ symbol, type: 'BUY', action: 'UPDATED', uuid: kite.buy.uuid });
        }
      }

      // SELL alert
      if (status.sell !== 'SAME') {
        if (status.sell === 'NEW') {
          const r = await kiteWeb.createAlert(symbol, exchange, kiteWeb.TRIGGER.SELL, sell);
          results.push({ symbol, type: 'SELL', action: 'CREATED', uuid: r?.uuid });
        } else {
          await kiteWeb.updateAlert(kite.sell.uuid, symbol, exchange, kiteWeb.TRIGGER.SELL, sell);
          results.push({ symbol, type: 'SELL', action: 'UPDATED', uuid: kite.sell.uuid });
        }
      }
    }

    res.json({ synced: results.length, results });
  } catch (e) {
    res.status(e.message.includes('expired') ? 401 : 500).json({ error: e.message });
  }
});

module.exports = router;
