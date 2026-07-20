// Recovery scoring — the mirror image of momentum.
//
// Finds quality stocks that have CORRECTED significantly within a user-chosen
// window, then classifies where each sits in the bottoming cycle:
//   FALLING     — still sliding, no base yet
//   STABILIZING — corrected, now basing sideways with low volatility
//   TURNING_UP  — corrected, based, and starting to recover
//
// The correction filter is fully tunable: `windowDays` is the lookback over
// which the drop is measured (1 week → 12 months) and `minDropPct` is how deep
// the peak→trough fall must be. The bucket always describes the CURRENT state
// from recent action, independent of the window.
//
// candles: ascending by date, shape { time, open, high, low, close, volume }.
// current: live LTP if available, else the last stored close.

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const r2 = (x) => parseFloat(x.toFixed(2));

function computeRecovery(candles, current, { windowDays = 252, minDropPct = 20 } = {}) {
  const n = candles.length;
  if (n < windowDays + 30) return null; // need MA50 + a buffer beyond the window

  const closes = candles.map(c => c.close);
  const price = current != null ? current : closes[n - 1];

  const w = candles.slice(-windowDays);
  const wc = w.map(c => c.close);
  const wh = w.map(c => c.high);

  // Recent high within the window, and the lowest close AFTER it.
  let peakIdx = 0;
  for (let i = 1; i < wh.length; i++) if (wh[i] > wh[peakIdx]) peakIdx = i;
  if (peakIdx >= wc.length - 1) return null; // peak is the last bar — no correction yet
  const peak = wh[peakIdx];

  let troughIdx = peakIdx + 1;
  for (let i = peakIdx + 2; i < wc.length; i++) if (wc[i] < wc[troughIdx]) troughIdx = i;
  const trough = wc[troughIdx];

  const dropPct = (peak - trough) / peak * 100;        // peak → trough fall
  const ddNow   = (peak - price) / peak * 100;          // still below the high
  if (dropPct < minDropPct || ddNow < 5) return null;   // not a significant, still-open correction

  const recovery = (price - trough) / trough * 100;     // bounce off the low
  const daysSinceTrough = (wc.length - 1) - troughIdx;
  const ret20 = closes.length > 21 ? (price / closes[n - 21] - 1) * 100 : 0;

  const ma20 = mean(closes.slice(n - 20));
  const ma50 = mean(closes.slice(n - 50));
  const ma20Rising = ma20 >= ma50;
  const aboveMa20 = price > ma20;

  const last20 = wc.slice(-20);
  const vol20 = (Math.max(...last20) - Math.min(...last20)) / mean(last20) * 100;
  const calm = vol20 <= 12;

  const turningUp = aboveMa20 && ma20Rising && ret20 > 2 && recovery >= 6;
  const freshLow  = daysSinceTrough <= 10;

  let bucket;
  if (turningUp) bucket = 'TURNING_UP';
  else if (freshLow || ret20 < -3 || !calm) bucket = 'FALLING';
  else bucket = 'STABILIZING';

  return {
    dropPct: r2(dropPct),
    ddNow: r2(ddNow),
    recovery: r2(recovery),
    daysSinceTrough,
    ret20: r2(ret20),
    vol20: r2(vol20),
    aboveMa20,
    ma20Rising,
    bucket,
  };
}

module.exports = { computeRecovery };
