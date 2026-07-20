// Value scoring: EPS rising while P/E compresses.
//
// Since P/E = Price ÷ EPS, a stock whose trailing-twelve-month (TTM) EPS is
// GROWING while its P/E is FALLING is earning more per share yet being priced
// at fewer rupees per rupee of earnings — a classic re-rating / value setup.
//
// quarters: ascending by date, shape { date, eps (quarterly reported EPS),
//   close (adj close on/just-before that earnings date) }.
// lookbackQ: how many quarters back to measure the trend (e.g. 4, 6, 8, 12).
// current: live LTP if available, else the latest quarter's close — used only
//   for the displayed current P/E.

const pct = (x) => parseFloat((x * 100).toFixed(2));
const r2  = (x) => parseFloat(x.toFixed(2));

// Build the TTM-EPS / P/E series: one point per quarter that has a full
// trailing year of EPS behind it and a positive (meaningful) TTM EPS.
function buildSeries(quarters) {
  const series = [];
  for (let i = 3; i < quarters.length; i++) {
    const ttmEps = quarters[i].eps + quarters[i - 1].eps + quarters[i - 2].eps + quarters[i - 3].eps;
    const close  = quarters[i].close;
    if (!(ttmEps > 0) || !(close > 0)) continue; // negative/zero TTM EPS → P/E meaningless
    series.push({ date: quarters[i].date, ttmEps: r2(ttmEps), pe: r2(close / ttmEps) });
  }
  return series;
}

function computeValue(quarters, lookbackQ, current) {
  if (!Array.isArray(quarters) || quarters.length < 4) return null;

  const series = buildSeries(quarters);
  // Need a point `lookbackQ` quarters before the latest to compare endpoints.
  if (series.length < lookbackQ + 1) return null;

  const last = series[series.length - 1];
  const prev = series[series.length - 1 - lookbackQ];

  const epsChangePct = pct((last.ttmEps - prev.ttmEps) / Math.abs(prev.ttmEps));
  const peChangePct  = pct((last.pe - prev.pe) / prev.pe);

  // Qualifies when EPS climbed AND P/E compressed over the window.
  const match = last.ttmEps > prev.ttmEps && last.pe < prev.pe;

  // Displayed current P/E uses live price against the latest TTM EPS.
  const price = current != null ? current : quarters[quarters.length - 1].close;
  const currentPe = last.ttmEps > 0 ? r2(price / last.ttmEps) : null;

  // Score rewards both legs: EPS growth (positive) plus P/E compression
  // (peChangePct is negative when P/E falls, so subtracting it adds to score).
  const score = r2(epsChangePct - peChangePct);

  return {
    ttmEpsNow: last.ttmEps, ttmEpsPrev: prev.ttmEps, epsChangePct,
    peNow: last.pe, pePrev: prev.pe, peChangePct,
    currentPe, match, score,
    fromDate: prev.date, toDate: last.date,
    quartersAvailable: series.length,
  };
}

module.exports = { computeValue };
