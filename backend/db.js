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

// ── Migration from stocks.json ───────────────────────────────────────────────
const STOCKS_JSON = path.join(__dirname, 'stocks.json');
if (fs.existsSync(STOCKS_JSON)) {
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
};
