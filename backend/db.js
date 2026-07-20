const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, 'screener.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS stocks (
    symbol   TEXT PRIMARY KEY,
    exchange TEXT NOT NULL DEFAULT 'NSE',
    name     TEXT
  );

  CREATE TABLE IF NOT EXISTS prices (
    symbol  TEXT NOT NULL,
    date    TEXT NOT NULL,   -- YYYY-MM-DD
    open    REAL,
    high    REAL,
    low     REAL,
    close   REAL,
    volume  INTEGER,
    PRIMARY KEY (symbol, date)
  );

  CREATE TABLE IF NOT EXISTS alerts (
    symbol     TEXT PRIMARY KEY,
    buy_price  REAL,
    sell_price REAL,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  -- Membership of stocks in named index baskets (e.g. nifty-next-50).
  -- Kept separate from the curated sideways stocks watchlist; price history
  -- is shared via the symbol-keyed prices table above.
  CREATE TABLE IF NOT EXISTS index_constituents (
    index_key TEXT NOT NULL,        -- e.g. 'nifty-next-50'
    symbol    TEXT NOT NULL,
    exchange  TEXT NOT NULL DEFAULT 'NSE',
    name      TEXT,
    PRIMARY KEY (index_key, symbol)
  );

  -- Per-quarter fundamentals for the value (EPS↑ / P/E↓) screener.
  -- One row per reported earnings quarter: the quarterly reported EPS and the
  -- adjusted close on/just-before that earnings date (so historical P/E can be
  -- reconstructed without the daily prices table). Populated on value/refresh.
  CREATE TABLE IF NOT EXISTS fundamentals (
    symbol       TEXT NOT NULL,
    quarter_date TEXT NOT NULL,   -- YYYY-MM-DD (earnings date)
    eps          REAL,            -- quarterly reported EPS
    close        REAL,            -- adj close on/before quarter_date
    PRIMARY KEY (symbol, quarter_date)
  );
`);

// ── Stocks ──────────────────────────────────────────────────────────────────
const getAllStocks  = db.prepare('SELECT * FROM stocks ORDER BY rowid');
const getStock      = db.prepare('SELECT * FROM stocks WHERE symbol = ?');
const insertStock   = db.prepare('INSERT OR IGNORE INTO stocks (symbol, exchange, name) VALUES (?, ?, ?)');
const updateName    = db.prepare('UPDATE stocks SET name = ? WHERE symbol = ?');
const deleteStock   = db.prepare('DELETE FROM stocks WHERE symbol = ?');

// ── Prices ───────────────────────────────────────────────────────────────────
const getLastDate   = db.prepare('SELECT MAX(date) AS d FROM prices WHERE symbol = ?');
const getPrices     = db.prepare(
  'SELECT date AS time, open, high, low, close, volume FROM prices WHERE symbol = ? ORDER BY date'
);
const _insertPrice  = db.prepare(
  'INSERT OR REPLACE INTO prices (symbol, date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)'
);
const insertPrices  = db.transaction((symbol, candles) => {
  for (const c of candles) _insertPrice.run(symbol, c.time, c.open, c.high, c.low, c.close, c.volume);
});
const countPrices   = db.prepare('SELECT COUNT(*) AS n FROM prices WHERE symbol = ?');

// ── Alerts ───────────────────────────────────────────────────────────────────
const getAllAlerts  = db.prepare('SELECT symbol, buy_price AS buy, sell_price AS sell FROM alerts');
const getAlert     = db.prepare('SELECT buy_price AS buy, sell_price AS sell FROM alerts WHERE symbol = ?');
const upsertAlert  = db.prepare(
  `INSERT INTO alerts (symbol, buy_price, sell_price, updated_at)
   VALUES (?, ?, ?, datetime('now'))
   ON CONFLICT(symbol) DO UPDATE SET buy_price=excluded.buy_price, sell_price=excluded.sell_price, updated_at=excluded.updated_at`
);
const deleteAlert  = db.prepare('DELETE FROM alerts WHERE symbol = ?');

// ── Index constituents ───────────────────────────────────────────────────────
const getConstituents  = db.prepare('SELECT symbol, exchange, name FROM index_constituents WHERE index_key = ? ORDER BY rowid');
const countConstituents = db.prepare('SELECT COUNT(*) AS n FROM index_constituents WHERE index_key = ?');
const insertConstituent = db.prepare('INSERT OR IGNORE INTO index_constituents (index_key, symbol, exchange, name) VALUES (?, ?, ?, ?)');
const updateConstituentName = db.prepare('UPDATE index_constituents SET name = ? WHERE index_key = ? AND symbol = ?');
const deleteConstituent = db.prepare('DELETE FROM index_constituents WHERE index_key = ? AND symbol = ?');

// ── Fundamentals (value screener) ──────────────────────────────────────────────
const getFundamentals      = db.prepare('SELECT quarter_date AS date, eps, close FROM fundamentals WHERE symbol = ? ORDER BY quarter_date');
const countFundamentals    = db.prepare('SELECT COUNT(*) AS n FROM fundamentals WHERE symbol = ?');
const getLastFundamentalDate = db.prepare('SELECT MAX(quarter_date) AS d FROM fundamentals WHERE symbol = ?');
const _insertFundamental   = db.prepare('INSERT OR REPLACE INTO fundamentals (symbol, quarter_date, eps, close) VALUES (?, ?, ?, ?)');
const insertFundamentals   = db.transaction((symbol, quarters) => {
  for (const q of quarters) _insertFundamental.run(symbol, q.date, q.eps, q.close);
});

// ── Migration from stocks.json (only on empty table) ────────────────────────
const STOCKS_JSON = path.join(__dirname, 'stocks.json');
const { count: stockCount } = db.prepare('SELECT COUNT(*) AS count FROM stocks').get();
if (stockCount === 0 && fs.existsSync(STOCKS_JSON)) {
  const list = JSON.parse(fs.readFileSync(STOCKS_JSON, 'utf8'));
  const migrate = db.transaction(() => {
    for (const s of list) insertStock.run(s.symbol, s.exchange || 'NSE', s.name || s.symbol);
  });
  migrate();
  console.log(`Migrated ${list.length} stocks from stocks.json → DB`);
}

module.exports = {
  getAllStocks, getStock, insertStock, updateName, deleteStock,
  getLastDate, getPrices, insertPrices, countPrices,
  getAllAlerts, getAlert, upsertAlert, deleteAlert,
  getConstituents, countConstituents, insertConstituent, updateConstituentName, deleteConstituent,
  getFundamentals, countFundamentals, getLastFundamentalDate, insertFundamentals,
};
