// RSI using Wilder's smoothing
function calculateRSI(closes, period = 14) {
  if (closes.length < period + 1) return null;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff; else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  return parseFloat((100 - 100 / (1 + avgGain / avgLoss)).toFixed(2));
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let e = values[0];
  return values.map((v, i) => { if (i > 0) e = v * k + e * (1 - k); return e; });
}

function sma(values, period) {
  const result = [];
  for (let i = period - 1; i < values.length; i++) {
    result.push(values.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period);
  }
  return result;
}

function calculateBollinger(candles, period = 20, stdDev = 2) {
  const closes = candles.map(c => c.close);
  if (closes.length < period) return null;
  const series = [];
  for (let i = period - 1; i < closes.length; i++) {
    const slice = closes.slice(i - period + 1, i + 1);
    const avg = slice.reduce((a, b) => a + b, 0) / period;
    const std = Math.sqrt(slice.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / period);
    series.push({
      time: candles[i].time,
      upper: parseFloat((avg + stdDev * std).toFixed(2)),
      middle: parseFloat(avg.toFixed(2)),
      lower: parseFloat((avg - stdDev * std).toFixed(2)),
    });
  }
  const last = series[series.length - 1];
  const currentClose = closes[closes.length - 1];
  let position = 'MIDDLE';
  if (currentClose >= last.upper * 0.98) position = 'UPPER';
  else if (currentClose <= last.lower * 1.02) position = 'LOWER';
  return { series, current: last, position };
}

function calculateMACD(closes, fast = 12, slow = 26, signal = 9) {
  if (closes.length < slow + signal) return null;
  const fastEma = ema(closes, fast);
  const slowEma = ema(closes, slow);
  const macdLine = fastEma.map((v, i) => v - slowEma[i]);
  const signalLine = ema(macdLine.slice(slow - fast), signal);
  const lastMACD = macdLine[macdLine.length - 1];
  const lastSignal = signalLine[signalLine.length - 1];
  const histogram = lastMACD - lastSignal;
  return {
    macd: parseFloat(lastMACD.toFixed(2)),
    signal: parseFloat(lastSignal.toFixed(2)),
    histogram: parseFloat(histogram.toFixed(2)),
    trend: histogram > 0 ? 'BULLISH' : 'BEARISH',
  };
}

function findSupportResistance(candles, lookback = 5) {
  const supports = [], resistances = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i];
    const isLow = candles.slice(i - lookback, i).every(x => x.low >= c.low) &&
                  candles.slice(i + 1, i + lookback + 1).every(x => x.low >= c.low);
    if (isLow) supports.push(c.low);
    const isHigh = candles.slice(i - lookback, i).every(x => x.high <= c.high) &&
                   candles.slice(i + 1, i + lookback + 1).every(x => x.high <= c.high);
    if (isHigh) resistances.push(c.high);
  }
  function cluster(levels) {
    if (!levels.length) return [];
    const sorted = [...levels].sort((a, b) => a - b);
    const result = [];
    let group = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      if ((sorted[i] - group[group.length - 1]) / group[group.length - 1] < 0.015) {
        group.push(sorted[i]);
      } else {
        result.push(group.reduce((a, b) => a + b, 0) / group.length);
        group = [sorted[i]];
      }
    }
    result.push(group.reduce((a, b) => a + b, 0) / group.length);
    return result;
  }
  const currentPrice = candles[candles.length - 1].close;
  const support = cluster(supports)
    .filter(l => l < currentPrice).sort((a, b) => b - a).slice(0, 4)
    .map(l => parseFloat(l.toFixed(2)));
  const resistance = cluster(resistances)
    .filter(l => l > currentPrice).sort((a, b) => a - b).slice(0, 4)
    .map(l => parseFloat(l.toFixed(2)));
  return { support, resistance };
}

function computeRange(candles, support = [], resistance = []) {
  function percentileFallback() {
    const window = candles.slice(-252);
    const closes = window.map(c => c.close).sort((a, b) => a - b);
    const n = closes.length;
    const pct = (p) => Math.round(closes[Math.floor(p * (n - 1))]);
    return { suggestedBuy: pct(0.15), suggestedSell: pct(0.85) };
  }
  if (!support.length || !resistance.length) return percentileFallback();
  const MIN_SPREAD = 0.05;
  // Walk from nearest support outward; for each, find the nearest resistance giving ≥5% spread
  for (const buy of support) {
    const sell = resistance.find(r => (r - buy) / buy >= MIN_SPREAD);
    if (sell) return { suggestedBuy: Math.round(buy), suggestedSell: Math.round(sell) };
  }
  return percentileFallback();
}

function computeTechnical(candles) {
  const closes = candles.map(c => c.close);
  const rsiVal = calculateRSI(closes);
  const bb = calculateBollinger(candles);
  const macdResult = calculateMACD(closes);
  return {
    rsi: {
      value: rsiVal,
      signal: rsiVal === null ? 'N/A' : rsiVal <= 30 ? 'OVERSOLD' : rsiVal >= 70 ? 'OVERBOUGHT' : 'NEUTRAL',
    },
    macd: macdResult,
    bollinger: bb,
  };
}

module.exports = { computeTechnical, findSupportResistance, computeRange };
