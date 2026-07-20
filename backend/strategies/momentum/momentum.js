// Momentum scoring for the Nifty 200 leaderboard.
//
// Trading-day approximations: 1 month ≈ 21 sessions, 6 months ≈ 126,
// 12 months ≈ 252. The "12-1" return is the classic momentum signal:
// trailing 12-month return EXCLUDING the most recent month (the last month
// tends to mean-revert, so it is skipped).
//
// candles: ascending by date, shape { time, open, high, low, close, volume }.
// current: live LTP if available, else the last stored close — used for the
// 200-DMA trend check and 52-week-high distance.

const SESS_1M  = 21;
const SESS_6M  = 126;
const SESS_12M = 252;
const MIN_CANDLES = SESS_12M + 1; // need a close ~252 sessions back

const pct = (x) => parseFloat((x * 100).toFixed(2));

function computeMomentum(candles, current) {
  const n = candles.length;
  if (n < MIN_CANDLES) return null;

  const closes = candles.map(c => c.close);
  const lastClose = closes[n - 1];
  const price = current != null ? current : lastClose;

  // 12-1 momentum: close 1 month ago vs close 12 months ago.
  const c1m  = closes[n - 1 - SESS_1M];
  const c12m = closes[n - 1 - SESS_12M];
  const ret12_1 = c1m && c12m ? pct(c1m / c12m - 1) : null;

  // 6-month return (most recent price vs 6 months ago).
  const c6m = closes[n - 1 - SESS_6M];
  const ret6m = c6m ? pct(price / c6m - 1) : null;

  // 200-day moving average (trend filter).
  const last200 = closes.slice(n - 200);
  const dma200 = parseFloat((last200.reduce((a, b) => a + b, 0) / last200.length).toFixed(2));
  const above200DMA = price > dma200;

  // 52-week high and how far below it we are now.
  const high52w = candles.slice(n - SESS_12M).reduce((m, c) => Math.max(m, c.high), -Infinity);
  const pctFrom52wHigh = high52w > 0 ? pct((high52w - price) / high52w) : null;

  return { ret12_1, ret6m, dma200, above200DMA, high52w: parseFloat(high52w.toFixed(2)), pctFrom52wHigh };
}

module.exports = { computeMomentum, MIN_CANDLES };
