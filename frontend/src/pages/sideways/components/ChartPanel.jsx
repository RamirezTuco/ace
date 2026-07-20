import React, { useEffect, useRef, useState } from 'react';
import { createChart, LineStyle, ColorType } from 'lightweight-charts';

const DRAG_PX = 8;
function fmt(p) { return parseFloat(p.toFixed(2)); }

export default function ChartPanel({ data, symbol, savedAlerts, onAlertsChange, onAlertsClear }) {
  const containerRef     = useRef(null);
  const chartRef         = useRef(null);
  const seriesRef        = useRef(null);
  const buyLineRef       = useRef(null);
  const sellLineRef      = useRef(null);
  const buyPriceRef      = useRef(null);
  const sellPriceRef     = useRef(null);
  const draggingRef      = useRef(null);
  const onAlertsChangeRef = useRef(onAlertsChange);
  onAlertsChangeRef.current = onAlertsChange;

  const [buyInput,  setBuyInput]  = useState('');
  const [sellInput, setSellInput] = useState('');
  const [canSave,   setCanSave]   = useState(false);
  // keep stable refs to setters so drag effect can update inputs
  const setBuyInputRef  = useRef(setBuyInput);
  const setSellInputRef = useRef(setSellInput);
  const setCanSaveRef   = useRef(setCanSave);
  setBuyInputRef.current  = setBuyInput;
  setSellInputRef.current = setSellInput;
  setCanSaveRef.current   = setCanSave;

  // Reset inputs when switching stocks
  useEffect(() => {
    const b = savedAlerts?.buy  != null ? String(savedAlerts.buy)  : '';
    const s = savedAlerts?.sell != null ? String(savedAlerts.sell) : '';
    setBuyInput(b);
    setSellInput(s);
    setCanSave(false);
  }, [symbol]); // eslint-disable-line

  // ── Helpers to lazily create/update My-* price lines ────────────────────────

  function ensureBuyLine(price) {
    const series = seriesRef.current;
    if (!series) return;
    if (buyLineRef.current) {
      buyLineRef.current.applyOptions({ price, title: 'My-Buy' });
    } else {
      buyLineRef.current = series.createPriceLine({
        price, color: '#22c55e', lineWidth: 2,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'My-Buy',
      });
    }
  }

  function ensureSellLine(price) {
    const series = seriesRef.current;
    if (!series) return;
    if (sellLineRef.current) {
      sellLineRef.current.applyOptions({ price, title: 'My-Sell' });
    } else {
      sellLineRef.current = series.createPriceLine({
        price, color: '#ef4444', lineWidth: 2,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'My-Sell',
      });
    }
  }

  // ── Input commit handlers (no DB save — use Save button) ────────────────────

  function commitBuy(raw) {
    const price = fmt(parseFloat(raw));
    if (isNaN(price) || price <= 0) {
      setBuyInput(buyPriceRef.current != null ? String(buyPriceRef.current) : '');
      return;
    }
    buyPriceRef.current = price;
    setBuyInput(String(price));
    ensureBuyLine(price);
    // auto-set sell to +10%
    const autoSell = fmt(price * 1.10);
    sellPriceRef.current = autoSell;
    setSellInput(String(autoSell));
    ensureSellLine(autoSell);
    setCanSave(true);
  }

  function commitSell(raw) {
    const price = fmt(parseFloat(raw));
    if (isNaN(price) || price <= 0) {
      setSellInput(sellPriceRef.current != null ? String(sellPriceRef.current) : '');
      return;
    }
    sellPriceRef.current = price;
    setSellInput(String(price));
    ensureSellLine(price);
    setCanSave(true);
  }

  function save() {
    const buy  = buyPriceRef.current;
    const sell = sellPriceRef.current;
    if (buy == null || sell == null) return;
    onAlertsChangeRef.current(symbol, { buy, sell });
    setCanSave(false);
  }

  function useSuggested() {
    const buy  = data?.suggestedBuy;
    const sell = data?.suggestedSell;
    if (!buy || !sell) return;
    buyPriceRef.current  = buy;
    sellPriceRef.current = sell;
    setBuyInput(String(buy));
    setSellInput(String(sell));
    ensureBuyLine(buy);
    ensureSellLine(sell);
    setCanSave(true);
  }

  function clearAlerts() {
    const series = seriesRef.current;
    if (series) {
      if (buyLineRef.current)  { series.removePriceLine(buyLineRef.current);  buyLineRef.current  = null; }
      if (sellLineRef.current) { series.removePriceLine(sellLineRef.current); sellLineRef.current = null; }
    }
    buyPriceRef.current  = null;
    sellPriceRef.current = null;
    setBuyInput('');
    setSellInput('');
    setCanSave(false);
    onAlertsClear?.(symbol);
  }

  // ── Build / rebuild chart ────────────────────────────────────────────────────

  useEffect(() => {
    if (!containerRef.current || !data?.candles?.length) return;
    const container = containerRef.current;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0f172a' },
        textColor: '#94a3b8',
      },
      grid: {
        vertLines: { color: '#1e293b' },
        horzLines: { color: '#1e293b' },
      },
      leftPriceScale:  { visible: true, borderColor: '#334155' },
      rightPriceScale: { visible: true, borderColor: '#334155' },
      timeScale: { borderColor: '#334155', timeVisible: true },
      crosshair: { mode: 1 },
      handleScale: { mouseWheel: true, pinch: true },
    });
    chartRef.current = chart;

    const series = chart.addCandlestickSeries({
      upColor: '#22c55e', downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#22c55e', wickDownColor: '#ef4444',
    });
    series.setData(data.candles);
    seriesRef.current = series;

    // Bollinger bands
    const bb = data.technical?.bollinger?.series;
    if (bb?.length) {
      const upper = chart.addLineSeries({ color: '#3b82f655', lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      upper.setData(bb.map(d => ({ time: d.time, value: d.upper })));
      const mid = chart.addLineSeries({ color: '#3b82f633', lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      mid.setData(bb.map(d => ({ time: d.time, value: d.middle })));
      const lower = chart.addLineSeries({ color: '#3b82f655', lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      lower.setData(bb.map(d => ({ time: d.time, value: d.lower })));
    }

    // Support / resistance
    (data.support || []).forEach(level => {
      series.createPriceLine({ price: level, color: '#22c55e55', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: `S ${level}` });
    });
    (data.resistance || []).forEach(level => {
      series.createPriceLine({ price: level, color: '#ef444455', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: `R ${level}` });
    });

    // Sugg lines on ghost left-scale series
    const leftSeries = chart.addLineSeries({
      priceScaleId: 'left',
      color: 'rgba(0,0,0,0)',
      lineWidth: 1,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });
    leftSeries.setData(data.candles.map(c => ({ time: c.time, value: c.close })));
    if (data.suggestedBuy) {
      leftSeries.createPriceLine({ price: data.suggestedBuy,  color: '#22c55e66', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'Sugg-Buy'  });
    }
    if (data.suggestedSell) {
      leftSeries.createPriceLine({ price: data.suggestedSell, color: '#ef444466', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'Sugg-Sell' });
    }

    // My lines — only drawn if already saved
    buyPriceRef.current  = savedAlerts?.buy  ?? null;
    sellPriceRef.current = savedAlerts?.sell ?? null;
    buyLineRef.current   = null;
    sellLineRef.current  = null;

    if (savedAlerts?.buy != null) {
      buyLineRef.current = series.createPriceLine({
        price: savedAlerts.buy, color: '#22c55e', lineWidth: 2,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'My-Buy',
      });
    }
    if (savedAlerts?.sell != null) {
      sellLineRef.current = series.createPriceLine({
        price: savedAlerts.sell, color: '#ef4444', lineWidth: 2,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'My-Sell',
      });
    }

    const lastTime = data.candles[data.candles.length - 1].time;
    const fromDate = new Date(lastTime);
    fromDate.setFullYear(fromDate.getFullYear() - 2);
    const fromTime = fromDate.toISOString().split('T')[0];
    const toDate = new Date(lastTime);
    toDate.setDate(toDate.getDate() + 14);
    const toTime = toDate.toISOString().split('T')[0];
    chart.timeScale().setVisibleRange({ from: fromTime, to: toTime });

    const ro = new ResizeObserver(() => {
      if (container) chart.applyOptions({ width: container.clientWidth, height: container.clientHeight });
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current   = null;
      seriesRef.current  = null;
      buyLineRef.current = null;
      sellLineRef.current = null;
      draggingRef.current = null;
    };
  }, [data, symbol]); // eslint-disable-line

  // ── Drag handlers ────────────────────────────────────────────────────────────

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onMouseMove = (e) => {
      const series = seriesRef.current;
      if (!series) return;
      const rect = container.getBoundingClientRect();
      const y = e.clientY - rect.top;

      if (draggingRef.current) {
        const price = series.coordinateToPrice(y);
        if (price === null) return;
        const rounded = fmt(price);
        if (draggingRef.current === 'buy') {
          buyPriceRef.current = rounded;
          buyLineRef.current?.applyOptions({ price: rounded, title: 'My-Buy' });
        } else {
          sellPriceRef.current = rounded;
          sellLineRef.current?.applyOptions({ price: rounded, title: 'My-Sell' });
        }
        return;
      }

      const buyY  = buyPriceRef.current  != null ? series.priceToCoordinate(buyPriceRef.current)  : null;
      const sellY = sellPriceRef.current != null ? series.priceToCoordinate(sellPriceRef.current) : null;
      const nearBuy  = buyY  !== null && Math.abs(y - buyY)  < DRAG_PX;
      const nearSell = sellY !== null && Math.abs(y - sellY) < DRAG_PX;
      container.style.cursor = (nearBuy || nearSell) ? 'ns-resize' : '';
    };

    const onMouseDown = (e) => {
      const series = seriesRef.current;
      if (!series) return;
      const rect = container.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const buyY  = buyPriceRef.current  != null ? series.priceToCoordinate(buyPriceRef.current)  : null;
      const sellY = sellPriceRef.current != null ? series.priceToCoordinate(sellPriceRef.current) : null;
      if (buyY !== null && Math.abs(y - buyY) < DRAG_PX) {
        draggingRef.current = 'buy'; e.preventDefault(); e.stopPropagation();
      } else if (sellY !== null && Math.abs(y - sellY) < DRAG_PX) {
        draggingRef.current = 'sell'; e.preventDefault(); e.stopPropagation();
      }
    };

    const onMouseUp = () => {
      if (!draggingRef.current) return;
      const which = draggingRef.current;
      draggingRef.current = null;
      if (which === 'buy'  && buyPriceRef.current  != null) setBuyInputRef.current(String(buyPriceRef.current));
      if (which === 'sell' && sellPriceRef.current != null) setSellInputRef.current(String(sellPriceRef.current));
      setCanSaveRef.current(true);
    };

    container.addEventListener('mousemove', onMouseMove);
    container.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
      container.removeEventListener('mousemove', onMouseMove);
      container.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [symbol]);

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
      <div className="chart-alert-bar">
        <span className="chart-alert-label buy">My-Buy</span>
        <input
          className="chart-alert-input buy"
          type="number"
          value={buyInput}
          placeholder="— not set —"
          onChange={e => setBuyInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); }}
          onBlur={e => commitBuy(e.target.value)}
        />
        <span className="chart-alert-label sell">My-Sell</span>
        <input
          className="chart-alert-input sell"
          type="number"
          value={sellInput}
          placeholder="— not set —"
          onChange={e => setSellInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); }}
          onBlur={e => commitSell(e.target.value)}
        />
        {(data?.suggestedBuy && data?.suggestedSell) && (
          <button className="chart-alert-use-sugg" onClick={useSuggested} title="Set My-Buy/Sell to suggested values">
            Use Sugg
          </button>
        )}
        <button
          className="chart-alert-save"
          onClick={save}
          disabled={!canSave}
        >Save</button>
        {(savedAlerts?.buy != null || buyInput || sellInput) && (
          <button className="chart-alert-clear" onClick={clearAlerts} title="Clear alerts">✕</button>
        )}
      </div>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
