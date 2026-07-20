import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './momentum.css';

const API = '/api/momentum';

function momClass(pct) {
  if (pct === null) return '';
  if (pct >= 50) return 'mo-hot';
  if (pct >= 25) return 'mo-strong';
  if (pct >= 0)  return 'mo-pos';
  return 'mo-neg';
}

function MomBadge({ pct }) {
  if (pct == null) return <span className="mo-na">—</span>;
  const sign = pct < 0 ? '−' : '+';
  return <span className={`mo-pct ${momClass(pct)}`}>{sign}{Math.abs(pct).toFixed(2)}%</span>;
}

export default function Momentum() {
  const [index]   = useState('nifty-200');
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
    setData(prev => prev ? { ...prev, rows: prev.rows.filter(r => r.symbol !== symbol) } : prev);
    axios.delete(`${API}/constituents/${encodeURIComponent(symbol)}`, { params: { index } })
      .catch(e => { console.error('remove failed:', e); load(index); });
  }, [index, load]);

  const rows = data?.rows || [];
  const missing = data?.missing || [];

  return (
    <div className="mo-page">
      <header className="mo-header">
        <div className="mo-header-left">
          <Link to="/" className="mo-back">← Ace</Link>
          <span className="mo-title">Momentum</span>
          <span className="mo-subtitle">NIFTY 200 ranked by 12-1 month return, above their 200-day average</span>
        </div>
        <div className="mo-header-right">
          {refreshMsg && <span className="mo-refresh-msg">{refreshMsg}</span>}
          <button className="mo-refresh" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Fetching…' : '↺ Refresh data'}
          </button>
        </div>
      </header>

      <div className="mo-body">
        {error && <div className="mo-error">{error}</div>}

        {loading && !data && <p className="mo-empty">Loading…</p>}

        {data && (
          <>
            <div className="mo-legend">
              <span className="mo-pct mo-hot">≥50%</span>
              <span className="mo-pct mo-strong">≥25%</span>
              <span className="mo-pct mo-pos">positive</span>
              <span className="mo-pct mo-neg">negative</span>
              <span className="mo-legend-note">dimmed rows trade below their 200-day average</span>
            </div>

            <table className="mo-table">
              <thead>
                <tr>
                  <th className="mo-rank">#</th>
                  <th>Stock</th>
                  <th>LTP</th>
                  <th>12-1 Return</th>
                  <th>6-mo</th>
                  <th>200-DMA</th>
                  <th>Off 52w high</th>
                  <th className="mo-remove-col"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.symbol} className={row.above200DMA ? '' : 'mo-below'}>
                    <td className="mo-rank">{row.rank}</td>
                    <td className="mo-symbol">
                      <a href={`/stock/${encodeURIComponent(row.symbol)}`} target="_blank" rel="noreferrer" className="mo-sym-link">
                        {row.symbol}
                      </a>
                      <span className="mo-name" title={row.name}>{row.name}</span>
                    </td>
                    <td className="mo-num">{row.ltp != null ? `₹${row.ltp.toLocaleString('en-IN')}` : '—'}</td>
                    <td><MomBadge pct={row.ret12_1} /></td>
                    <td><MomBadge pct={row.ret6m} /></td>
                    <td>
                      <span className={`mo-trend ${row.above200DMA ? 'above' : 'below'}`}>
                        {row.above200DMA ? '✓ above' : '✗ below'}
                      </span>
                    </td>
                    <td className="mo-num muted">{row.pctFrom52wHigh != null ? `−${row.pctFrom52wHigh.toFixed(2)}%` : '—'}</td>
                    <td className="mo-remove-col">
                      <button
                        className="mo-remove"
                        title={`Remove ${row.symbol} from this list`}
                        onClick={() => removeStock(row.symbol)}
                      >×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {rows.length === 0 && (
              <p className="mo-empty">No price data yet. Click “Refresh data” to fetch the NIFTY 200 (first run takes a few minutes).</p>
            )}
            {missing.length > 0 && (
              <p className="mo-missing">
                {missing.length} symbol{missing.length > 1 ? 's' : ''} lack enough history yet — click “Refresh data”.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
