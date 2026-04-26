import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './Proximity.css';

const API = '/api/sideways';

function pctClass(pct) {
  if (pct === null) return '';
  if (pct < 0)   return 'prx-below';   // already below buy — triggered / oversold
  if (pct <= 3)  return 'prx-hot';     // within 3%
  if (pct <= 8)  return 'prx-warm';    // within 8%
  return 'prx-cold';
}

function PctBadge({ pct }) {
  if (pct === null) return <span className="prx-na">—</span>;
  const sign = pct > 0 ? '+' : '';
  return <span className={`prx-pct ${pctClass(pct)}`}>{sign}{pct.toFixed(2)}%</span>;
}

export default function Proximity() {
  const [rows,    setRows]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    axios.get(`${API}/proximity`)
      .then(r => { setRows(r.data); setLoading(false); })
      .catch(e => { setError(e.response?.data?.error || e.message); setLoading(false); });
  }, []);

  function refresh() {
    setLoading(true); setError(null);
    axios.get(`${API}/proximity`)
      .then(r => { setRows(r.data); setLoading(false); })
      .catch(e => { setError(e.response?.data?.error || e.message); setLoading(false); });
  }

  return (
    <div className="prx-page">
      <header className="prx-header">
        <div className="prx-header-left">
          <Link to="/sideways" className="prx-back">← Sideways</Link>
          <span className="prx-title">Buy Proximity</span>
        </div>
        <button className="prx-refresh" onClick={refresh} disabled={loading}>
          {loading ? 'Loading…' : '↺ Refresh'}
        </button>
      </header>

      <div className="prx-body">
        {error && <div className="prx-error">{error}</div>}

        {rows && (
          <>
            <div className="prx-legend">
              <span className="prx-pct prx-hot">within 3%</span>
              <span className="prx-pct prx-warm">within 8%</span>
              <span className="prx-pct prx-cold">far</span>
              <span className="prx-pct prx-below">below buy</span>
            </div>
            <table className="prx-table">
              <thead>
                <tr>
                  <th>Stock</th>
                  <th>LTP</th>
                  <th>My Buy</th>
                  <th>% to Buy</th>
                  <th>My Sell</th>
                  <th>% to Sell</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.symbol} className={pctClass(row.pctToBuy)}>
                    <td className="prx-symbol">
                      <a href={`/sideways?select=${encodeURIComponent(row.symbol)}`} target="_blank" rel="noreferrer" className="prx-sym-link">
                        {row.symbol}
                      </a>
                      <span className="prx-exch">{row.exchange}</span>
                    </td>
                    <td className="prx-num">{row.ltp != null ? `₹${row.ltp.toLocaleString('en-IN')}` : '—'}</td>
                    <td className="prx-num buy">₹{row.buy.toLocaleString('en-IN')}</td>
                    <td><PctBadge pct={row.pctToBuy} /></td>
                    <td className="prx-num sell">₹{row.sell.toLocaleString('en-IN')}</td>
                    <td><PctBadge pct={row.pctToSell} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && (
              <p className="prx-empty">No alerts set yet. Open a stock chart and set My-Buy / My-Sell.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
