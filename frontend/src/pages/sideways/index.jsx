import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import StockList  from './components/StockList.jsx';
import ChartPanel from './components/ChartPanel.jsx';
import TechPanel  from './components/TechPanel.jsx';
import AlertSheet from './components/AlertSheet.jsx';
import './sideways.css';

const API = '/api/sideways';

export default function Sideways() {
  const [searchParams] = useSearchParams();
  const [stocks, setStocks]       = useState([]);
  const [selected, setSelected]   = useState(null);
  const [stockData, setStockData] = useState(null);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState(null);
  const [kiteStatus, setKiteStatus] = useState(null);
  const [alerts, setAlerts]       = useState({});

  useEffect(() => {
    axios.get(`${API}/stocks`).then(r => {
      const saved = localStorage.getItem('sw_stock_order');
      if (saved) {
        try {
          const order = JSON.parse(saved);
          const map = Object.fromEntries(r.data.map(s => [s.symbol, s]));
          const sorted = order.filter(sym => map[sym]).map(sym => map[sym]);
          const rest = r.data.filter(s => !order.includes(s.symbol));
          setStocks([...sorted, ...rest]);
          return;
        } catch {}
      }
      setStocks(r.data);
    }).catch(console.error);
    axios.get(`${API}/status`).then(r => setKiteStatus(r.data)).catch(console.error);
    axios.get(`${API}/alerts`).then(r => {
      setAlerts(r.data);
      migrateLocalStorage(r.data);
    }).catch(console.error);
  }, []);

  function migrateLocalStorage(existing) {
    const raw = localStorage.getItem('all_alerts');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const toMigrate = Object.fromEntries(
        Object.entries(parsed).filter(([sym]) => !existing[sym])
      );
      if (Object.keys(toMigrate).length) {
        axios.post(`${API}/alerts/migrate`, toMigrate)
          .then(() => setAlerts(prev => ({ ...prev, ...toMigrate })))
          .catch(console.error);
      }
    } catch {}
    localStorage.removeItem('all_alerts');
  }

  const selectStock = useCallback(async (stock) => {
    setSelected(stock);
    setLoading(true);
    setError(null);
    setStockData(null);
    try {
      const { data } = await axios.get(`${API}/stock/${stock.symbol}/data`);
      setStockData(data);
      if (data.alert) setAlerts(prev => ({ ...prev, [stock.symbol]: data.alert }));
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Auto-select stock when opened from Proximity page (?select=SYMBOL)
  useEffect(() => {
    const sym = searchParams.get('select');
    if (!sym || !stocks.length) return;
    const stock = stocks.find(s => s.symbol === sym);
    if (stock) selectStock(stock);
  }, [stocks, searchParams, selectStock]);

  const handleAlertsChange = useCallback((symbol, newAlerts) => {
    setAlerts(prev => ({ ...prev, [symbol]: newAlerts }));
    axios.put(`${API}/alerts/${symbol}`, newAlerts).catch(console.error);
  }, []);

  const handleAlertsClear = useCallback((symbol) => {
    setAlerts(prev => { const n = { ...prev }; delete n[symbol]; return n; });
    axios.delete(`${API}/alerts/${symbol}`).catch(console.error);
  }, []);

  const addStock = useCallback(async (symbol, exchange) => {
    await axios.post(`${API}/stocks`, { symbol, exchange, name: symbol });
    const { data } = await axios.get(`${API}/stocks`);
    setStocks(data);
  }, []);

  const reorderStocks = useCallback((newOrder) => {
    setStocks(newOrder);
    localStorage.setItem('sw_stock_order', JSON.stringify(newOrder.map(s => s.symbol)));
  }, []);

  const useSuggestedAll = useCallback(async () => {
    if (!window.confirm('Set My-Buy / My-Sell to suggested values for ALL stocks? This overwrites existing alerts.')) return;
    try {
      const { data } = await axios.post(`${API}/alerts/use-suggested`);
      setAlerts(data.alerts);
    } catch (e) {
      console.error('use-suggested-all failed:', e);
    }
  }, []);

  const removeStock = useCallback(async (symbol) => {
    await axios.delete(`${API}/stocks/${symbol}`);
    setStocks(prev => {
      const next = prev.filter(s => s.symbol !== symbol);
      localStorage.setItem('sw_stock_order', JSON.stringify(next.map(s => s.symbol)));
      return next;
    });
    setAlerts(prev => { const n = { ...prev }; delete n[symbol]; return n; });
    if (selected?.symbol === symbol) { setSelected(null); setStockData(null); }
  }, [selected]);

  return (
    <div className="sw-app">
      <header className="sw-header">
        <div className="sw-header-left">
          <Link to="/" className="sw-back">← Ace</Link>
          <span className="sw-title">Sideways Screener</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="sw-use-sugg-all" onClick={useSuggestedAll}>Use Suggested (All)</button>
          <Link to="/sideways/proximity" className="sw-back">Proximity →</Link>
          <Link to="/sideways/signals" className="sw-back">Signals →</Link>
          <Link to="/sideways/review" className="sw-back">Review &amp; Sync →</Link>
          <KiteStatusBadge status={kiteStatus} />
        </div>
      </header>

      {kiteStatus && !kiteStatus.authenticated && (
        <div className="sw-auth-banner">
          Kite: {kiteStatus.reason} — live prices unavailable, showing last close.
          {kiteStatus.reason.includes('expired') && <code> npx kite-mcp auth</code>}
        </div>
      )}

      <div className="sw-main">
        <StockList
          stocks={stocks}
          selected={selected}
          alerts={alerts}
          onSelect={selectStock}
          onAdd={addStock}
          onRemove={removeStock}
          onReorder={reorderStocks}
        />

        <div className="sw-right">
          {!selected && <div className="sw-empty">Select a stock to view its chart</div>}
          {selected && (
            <>
              <div className="sw-chart-area">
                <div className="sw-chart-header">
                  <span className="sw-chart-title">{stockData?.name || selected.symbol}</span>
                  {stockData && (
                    <span className="sw-chart-ltp">
                      ₹{stockData.ltp?.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  )}
                  <div className="sw-chart-links">
                    <a href={`https://www.screener.in/company/${selected.symbol}/`} target="_blank" rel="noreferrer">screener.in ↗</a>
                    <a href={`https://kite.zerodha.com/chart/ext/ciq/${selected.exchange}:${selected.symbol}/day`} target="_blank" rel="noreferrer">Kite ↗</a>
                  </div>
                </div>
                {loading && <div className="sw-chart-loading">Loading data…</div>}
                {error   && <div className="sw-chart-error">Error: {error}</div>}
                {stockData && (
                  <ChartPanel
                    data={stockData}
                    symbol={selected.symbol}
                    savedAlerts={alerts[selected.symbol] ?? stockData.alert}
                    onAlertsChange={handleAlertsChange}
                    onAlertsClear={handleAlertsClear}
                  />
                )}
              </div>
              {stockData && (
                <TechPanel
                  technical={stockData.technical}
                  support={stockData.support}
                  resistance={stockData.resistance}
                  ltp={stockData.ltp}
                />
              )}
            </>
          )}
        </div>
      </div>

      <AlertSheet stocks={stocks} alerts={alerts} />
    </div>
  );
}

function KiteStatusBadge({ status }) {
  if (!status) return null;
  return (
    <span className={`sw-kite-badge ${status.authenticated ? 'ok' : 'err'}`}>
      {status.authenticated ? `Kite: ${status.userName}` : 'Kite: offline'}
    </span>
  );
}
