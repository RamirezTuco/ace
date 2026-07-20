import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './drawdown.css';

const API = '/api/drawdown';

const TABS = [
  { key: 'nifty-50',          label: 'NIFTY 50',         ready: true },
  { key: 'nifty-next-50',     label: 'NIFTY Next 50',    ready: true },
  { key: 'nifty-midcap-150',  label: 'NIFTY Midcap 150', ready: true },
];

function ddClass(pct) {
  if (pct === null) return '';
  if (pct >= 40) return 'dd-deep';   // way off the highs
  if (pct >= 25) return 'dd-strong';
  if (pct >= 10) return 'dd-mild';
  if (pct >= 0)  return 'dd-near';   // close to the high
  return 'dd-ath';                   // at/above its peak (new high)
}

function DrawdownBadge({ pct }) {
  if (pct === null) return <span className="dd-na">—</span>;
  const sign = pct < 0 ? '+' : '−';
  return <span className={`dd-pct ${ddClass(pct)}`}>{sign}{Math.abs(pct).toFixed(2)}%</span>;
}

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { year: '2-digit', month: 'short', day: 'numeric' });
}

export default function Drawdown() {
  const [index,   setIndex]   = useState('nifty-next-50');
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,   setError]   = useState(null);
  const [refreshMsg, setRefreshMsg] = useState(null);

  const load = useCallback((idx) => {
    setLoading(true); setError(null);
    axios.get(`${API}/screener`, { params: { index: idx } })
      .then(r => { setData(r.data); setLoading(false); })
      .catch(e => { setError(e.response?.data?.error || e.message); setLoading(false); });
  }, []);

  useEffect(() => { load(index); }, [index, load]);

  const refresh = useCallback(async () => {
    setRefreshing(true); setRefreshMsg(null);
    try {
      const { data: r } = await axios.post(`${API}/refresh`, null, { params: { index } });
      setRefreshMsg(`${r.updated} updated, ${r.skipped} skipped${r.errors.length ? `, ${r.errors.length} errors` : ''}`);
      load(index);
    } catch (e) {
      setRefreshMsg(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
      setTimeout(() => setRefreshMsg(null), 6000);
    }
  }, [index, load]);

  const removeStock = useCallback((symbol) => {
    // Optimistic: drop the row immediately, then persist.
    setData(prev => prev ? { ...prev, rows: prev.rows.filter(r => r.symbol !== symbol) } : prev);
    axios.delete(`${API}/constituents/${encodeURIComponent(symbol)}`, { params: { index } })
      .catch(e => {
        console.error('remove failed:', e);
        load(index); // reload to restore on failure
      });
  }, [index, load]);

  const rows = data?.rows || [];
  const missing = data?.missing || [];

  return (
    <div className="dd-page">
      <header className="dd-header">
        <div className="dd-header-left">
          <Link to="/" className="dd-back">← Ace</Link>
          <span className="dd-title">Off Highs</span>
          <span className="dd-subtitle">stocks furthest below their 3-year high</span>
        </div>
        <div className="dd-header-right">
          {refreshMsg && <span className="dd-refresh-msg">{refreshMsg}</span>}
          <button className="dd-refresh" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Fetching…' : '↺ Refresh data'}
          </button>
        </div>
      </header>

      <div className="dd-tabs">
        {TABS.map(t => (
          <button
            key={t.key}
            className={`dd-tab ${index === t.key ? 'active' : ''} ${t.ready ? '' : 'disabled'}`}
            onClick={() => t.ready && setIndex(t.key)}
            disabled={!t.ready}
            title={t.ready ? '' : 'Coming soon'}
          >
            {t.label}{!t.ready && <span className="dd-soon">soon</span>}
          </button>
        ))}
      </div>

      <div className="dd-body">
        {error && <div className="dd-error">{error}</div>}

        {loading && !data && <p className="dd-empty">Loading…</p>}

        {data && (
          <>
            <div className="dd-legend">
              <span className="dd-pct dd-deep">≥40% off</span>
              <span className="dd-pct dd-strong">≥25%</span>
              <span className="dd-pct dd-mild">≥10%</span>
              <span className="dd-pct dd-near">near high</span>
              <span className="dd-pct dd-ath">at/above high</span>
            </div>

            <table className="dd-table">
              <thead>
                <tr>
                  <th className="dd-rank">#</th>
                  <th>Stock</th>
                  <th>LTP</th>
                  <th>3Y High</th>
                  <th>High date</th>
                  <th>Off high</th>
                  <th className="dd-remove-col"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.symbol} className={ddClass(row.drawdownPct)}>
                    <td className="dd-rank">{i + 1}</td>
                    <td className="dd-symbol">
                      <a href={`/stock/${encodeURIComponent(row.symbol)}`} target="_blank" rel="noreferrer" className="dd-sym-link">
                        {row.symbol}
                      </a>
                      <span className="dd-name" title={row.name}>{row.name}</span>
                    </td>
                    <td className="dd-num">{row.ltp != null ? `₹${row.ltp.toLocaleString('en-IN')}` : '—'}</td>
                    <td className="dd-num peak">{row.peak != null ? `₹${row.peak.toLocaleString('en-IN')}` : '—'}</td>
                    <td className="dd-num muted">{fmtDate(row.peakDate)}</td>
                    <td><DrawdownBadge pct={row.drawdownPct} /></td>
                    <td className="dd-remove-col">
                      <button
                        className="dd-remove"
                        title={`Remove ${row.symbol} from this list`}
                        onClick={() => removeStock(row.symbol)}
                      >×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {rows.length === 0 && (
              <p className="dd-empty">No price data yet. Click “Refresh data” to fetch this basket.</p>
            )}
            {missing.length > 0 && (
              <p className="dd-missing">
                {missing.length} symbol{missing.length > 1 ? 's' : ''} have no data yet
                ({missing.join(', ')}) — click “Refresh data”.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
