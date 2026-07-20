import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './value.css';

const API = '/api/value';

// Colour EPS growth: bigger positive growth = greener.
function epsClass(pct) {
  if (pct == null) return '';
  if (pct >= 25) return 'va-hot';
  if (pct >= 0)  return 'va-pos';
  return 'va-neg';
}

// Colour P/E change: FALLING P/E (negative) is the good direction here.
function peClass(pct) {
  if (pct == null) return '';
  if (pct <= -15) return 'va-hot';
  if (pct <= 0)   return 'va-pos';
  return 'va-neg';
}

function Delta({ pct, kind }) {
  if (pct == null) return <span className="va-na">—</span>;
  const sign = pct < 0 ? '−' : '+';
  const cls = kind === 'pe' ? peClass(pct) : epsClass(pct);
  return <span className={`va-pct ${cls}`}>{sign}{Math.abs(pct).toFixed(2)}%</span>;
}

export default function Value() {
  const [index]    = useState('nifty-200-value');
  const [lookback, setLookback] = useState(4);
  const [lookbacks, setLookbacks] = useState([4, 6, 8, 12]);
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,   setError]   = useState(null);
  const [refreshMsg, setRefreshMsg] = useState(null);

  // Pull available lookback options once.
  useEffect(() => {
    axios.get(`${API}/indexes`)
      .then(r => { if (r.data?.lookbacks) setLookbacks(r.data.lookbacks); })
      .catch(() => {});
  }, []);

  const load = useCallback((idx, lb) => {
    setLoading(true); setError(null);
    axios.get(`${API}/screener`, { params: { index: idx, lookback: lb } })
      .then(r => { setData(r.data); setLoading(false); })
      .catch(e => { setError(e.response?.data?.error || e.message); setLoading(false); });
  }, []);

  useEffect(() => { load(index, lookback); }, [index, lookback, load]);

  const refresh = useCallback(async () => {
    setRefreshing(true); setRefreshMsg(null);
    try {
      const { data: r } = await axios.post(`${API}/refresh`, null, { params: { index } });
      setRefreshMsg(`${r.updated} updated, ${r.skipped} skipped${r.errors.length ? `, ${r.errors.length} errors` : ''}`);
      load(index, lookback);
    } catch (e) {
      setRefreshMsg(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
      setTimeout(() => setRefreshMsg(null), 6000);
    }
  }, [index, lookback, load]);

  const removeStock = useCallback((symbol) => {
    setData(prev => prev ? { ...prev, rows: prev.rows.filter(r => r.symbol !== symbol) } : prev);
    axios.delete(`${API}/constituents/${encodeURIComponent(symbol)}`, { params: { index } })
      .catch(e => { console.error('remove failed:', e); load(index, lookback); });
  }, [index, lookback, load]);

  const rows = data?.rows || [];
  const missing = data?.missing || [];

  return (
    <div className="va-page">
      <header className="va-header">
        <div className="va-header-left">
          <Link to="/" className="va-back">← Ace</Link>
          <span className="va-title">Value</span>
          <span className="va-subtitle">NIFTY 200 where TTM EPS is rising while the P/E is compressing</span>
        </div>
        <div className="va-header-right">
          <label className="va-lookback">
            Lookback
            <select value={lookback} onChange={e => setLookback(parseInt(e.target.value, 10))}>
              {lookbacks.map(q => <option key={q} value={q}>{q} quarters</option>)}
            </select>
          </label>
          {refreshMsg && <span className="va-refresh-msg">{refreshMsg}</span>}
          <button className="va-refresh" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Fetching…' : '↺ Refresh data'}
          </button>
        </div>
      </header>

      <div className="va-body">
        {error && <div className="va-error">{error}</div>}

        {loading && !data && <p className="va-empty">Loading…</p>}

        {data && (
          <>
            <div className="va-legend">
              <span className="va-tag va-match">✓ qualifies</span>
              <span className="va-legend-note">
                {data.matches} of {rows.length} qualify over {data.lookback} quarters —
                dimmed rows failed one leg (EPS not up, or P/E not down)
              </span>
            </div>

            <table className="va-table">
              <thead>
                <tr>
                  <th className="va-rank">#</th>
                  <th>Stock</th>
                  <th>LTP</th>
                  <th>Curr P/E</th>
                  <th>TTM EPS</th>
                  <th>EPS Δ</th>
                  <th>P/E then → now</th>
                  <th>P/E Δ</th>
                  <th className="va-num">Score</th>
                  <th className="va-remove-col"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.symbol} className={row.match ? '' : 'va-nomatch'}>
                    <td className="va-rank">{row.rank}</td>
                    <td className="va-symbol">
                      <a href={`/stock/${encodeURIComponent(row.symbol)}`} target="_blank" rel="noreferrer" className="va-sym-link">
                        {row.symbol}
                      </a>
                      <span className="va-name" title={row.name}>{row.name}</span>
                    </td>
                    <td className="va-num">{row.ltp != null ? `₹${row.ltp.toLocaleString('en-IN')}` : '—'}</td>
                    <td className="va-num">{row.currentPe != null ? row.currentPe.toFixed(1) : '—'}</td>
                    <td className="va-num">₹{row.ttmEpsNow.toFixed(2)}</td>
                    <td><Delta pct={row.epsChangePct} kind="eps" /></td>
                    <td className="va-num muted">{row.pePrev.toFixed(1)} → {row.peNow.toFixed(1)}</td>
                    <td><Delta pct={row.peChangePct} kind="pe" /></td>
                    <td className="va-num va-score">{row.score.toFixed(1)}</td>
                    <td className="va-remove-col">
                      <button
                        className="va-remove"
                        title={`Remove ${row.symbol} from this list`}
                        onClick={() => removeStock(row.symbol)}
                      >×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {rows.length === 0 && (
              <p className="va-empty">No fundamentals yet. Click “Refresh data” to fetch quarterly EPS for the NIFTY 200 (first run takes a few minutes).</p>
            )}
            {missing.length > 0 && (
              <p className="va-missing">
                {missing.length} symbol{missing.length > 1 ? 's' : ''} lack enough quarterly history for a {data.lookback}-quarter lookback — try a shorter lookback or click “Refresh data”.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
