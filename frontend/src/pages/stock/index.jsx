import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import ChartPanel from '../sideways/components/ChartPanel.jsx';
import TechPanel  from '../sideways/components/TechPanel.jsx';
import '../sideways/sideways.css';

const API = '/api/sideways';

// Shared single-stock detail view — works for ANY symbol, whether or not it's
// in the sideways watchlist. The /api/sideways/stock/:symbol/data endpoint
// fetches history on demand, so index-basket stocks (drawdown screener) and
// watchlist stocks both render here.
export default function StockDetail() {
  const { symbol } = useParams();
  const navigate = useNavigate();
  const sym = (symbol || '').toUpperCase();

  const [stockData, setStockData] = useState(null);
  const [alert,     setAlert]     = useState(null);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null); setStockData(null);
    axios.get(`${API}/stock/${sym}/data`)
      .then(r => { if (cancelled) return; setStockData(r.data); setAlert(r.data.alert); })
      .catch(e => { if (!cancelled) setError(e.response?.data?.error || e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [sym]);

  const handleAlertsChange = useCallback((s, newAlerts) => {
    setAlert(newAlerts);
    axios.put(`${API}/alerts/${s}`, newAlerts).catch(console.error);
  }, []);

  const handleAlertsClear = useCallback((s) => {
    setAlert(null);
    axios.delete(`${API}/alerts/${s}`).catch(console.error);
  }, []);

  const exchange = stockData?.exchange || 'NSE';

  return (
    <div className="sw-app">
      <header className="sw-header">
        <div className="sw-header-left">
          <button className="sw-back" onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>← Back</button>
          <span className="sw-title">{sym}</span>
        </div>
      </header>

      <div className="sw-main">
        <div className="sw-right">
          <div className="sw-chart-area">
            <div className="sw-chart-header">
              <span className="sw-chart-title">{stockData?.name || sym}</span>
              {stockData && (
                <span className="sw-chart-ltp">
                  ₹{stockData.ltp?.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
              <div className="sw-chart-links">
                <a href={`https://www.screener.in/company/${sym}/`} target="_blank" rel="noreferrer">screener.in ↗</a>
                <a href={`https://kite.zerodha.com/chart/ext/ciq/${exchange}:${sym}/day`} target="_blank" rel="noreferrer">Kite ↗</a>
              </div>
            </div>
            {loading && <div className="sw-chart-loading">Loading data…</div>}
            {error   && <div className="sw-chart-error">Error: {error}</div>}
            {stockData && (
              <ChartPanel
                data={stockData}
                symbol={sym}
                savedAlerts={alert ?? stockData.alert}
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
        </div>
      </div>
    </div>
  );
}
