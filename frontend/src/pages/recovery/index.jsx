import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './recovery.css';

const API = '/api/recovery';

const WINDOWS = [
  { label: '1 Day',   days: 2 },
  { label: '1 Week',  days: 5 },
  { label: '2 Weeks', days: 10 },
  { label: '1 Month', days: 21 },
  { label: '3 Months', days: 63 },
  { label: '6 Months', days: 126 },
  { label: '12 Months', days: 252 },
];

const BUCKETS = [
  { key: 'all',         label: 'All',          cls: '' },
  { key: 'TURNING_UP',  label: '🟢 Turning Up', cls: 'turning' },
  { key: 'STABILIZING', label: '🟡 Stabilizing', cls: 'stabilizing' },
  { key: 'FALLING',     label: '🔴 Falling',    cls: 'falling' },
];

const BUCKET_LABEL = { TURNING_UP: 'Turning Up', STABILIZING: 'Stabilizing', FALLING: 'Falling' };

export default function Recovery() {
  const [minDrop, setMinDrop] = useState(20);
  const [windowDays, setWindowDays] = useState(252);
  const [bucket, setBucket] = useState('all');

  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,   setError]   = useState(null);
  const [refreshMsg, setRefreshMsg] = useState(null);

  const load = useCallback(() => {
    setLoading(true); setError(null);
    axios.get(`${API}/screener`, { params: { window: windowDays, minDrop, bucket } })
      .then(r => { setData(r.data); setLoading(false); })
      .catch(e => { setError(e.response?.data?.error || e.message); setLoading(false); });
  }, [windowDays, minDrop, bucket]);

  useEffect(() => { load(); }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true); setRefreshMsg(null);
    try {
      const { data: r } = await axios.post(`${API}/refresh`);
      setRefreshMsg(`${r.updated} updated, ${r.skipped} skipped${r.errors.length ? `, ${r.errors.length} errors` : ''}`);
      load();
    } catch (e) {
      setRefreshMsg(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
      setTimeout(() => setRefreshMsg(null), 6000);
    }
  }, [load]);

  const rows = data?.rows || [];
  const missing = data?.missing || [];

  return (
    <div className="re-page">
      <header className="re-header">
        <div className="re-header-left">
          <Link to="/" className="re-back">← Ace</Link>
          <span className="re-title">Recovery</span>
          <span className="re-subtitle">quality NIFTY 200 names that sold off — bucketed by bottoming stage</span>
        </div>
        <div className="re-header-right">
          {refreshMsg && <span className="re-refresh-msg">{refreshMsg}</span>}
          <button className="re-refresh" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Fetching…' : '↺ Refresh data'}
          </button>
        </div>
      </header>

      <div className="re-toolbar">
        <div className="re-control">
          <label>Min drop</label>
          <input
            className="re-input" type="number" min="5" max="90" step="1"
            value={minDrop}
            onChange={e => setMinDrop(Math.max(0, parseFloat(e.target.value) || 0))}
          />
          <span>%</span>
        </div>
        <div className="re-control">
          <label>over</label>
          <select className="re-select" value={windowDays} onChange={e => setWindowDays(parseInt(e.target.value, 10))}>
            {WINDOWS.map(w => <option key={w.days} value={w.days}>{w.label}</option>)}
          </select>
        </div>
        <div className="re-chips">
          {BUCKETS.map(b => (
            <button
              key={b.key}
              className={`re-chip ${b.cls} ${bucket === b.key ? 'active' : ''}`}
              onClick={() => setBucket(b.key)}
            >{b.label}</button>
          ))}
        </div>
      </div>

      <div className="re-body">
        {error && <div className="re-error">{error}</div>}

        {loading && !data && <p className="re-empty">Loading…</p>}

        {data && (
          <>
            <table className="re-table">
              <thead>
                <tr>
                  <th className="re-rank">#</th>
                  <th>Stock</th>
                  <th>LTP</th>
                  <th>Drop (in window)</th>
                  <th>Off high now</th>
                  <th>Bounce off low</th>
                  <th>Trough age</th>
                  <th>20d</th>
                  <th>Stage</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.symbol}>
                    <td className="re-rank">{row.rank}</td>
                    <td className="re-symbol">
                      <a href={`/stock/${encodeURIComponent(row.symbol)}`} target="_blank" rel="noreferrer" className="re-sym-link">
                        {row.symbol}
                      </a>
                      <span className="re-name" title={row.name}>{row.name}</span>
                    </td>
                    <td className="re-num">{row.ltp != null ? `₹${row.ltp.toLocaleString('en-IN')}` : '—'}</td>
                    <td className="re-num red">−{row.dropPct.toFixed(1)}%</td>
                    <td className="re-num muted">−{row.ddNow.toFixed(1)}%</td>
                    <td className="re-num green">+{row.recovery.toFixed(1)}%</td>
                    <td className="re-num muted">{row.daysSinceTrough}d</td>
                    <td className={`re-num ${row.ret20 >= 0 ? 'green' : 'red'}`}>
                      {row.ret20 >= 0 ? '+' : ''}{row.ret20.toFixed(1)}%
                    </td>
                    <td><span className={`re-bucket ${row.bucket}`}>{BUCKET_LABEL[row.bucket]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>

            {rows.length === 0 && (
              <p className="re-empty">
                No stocks match — try a smaller drop %, a different window, or “Refresh data” to fetch missing names.
              </p>
            )}
            {missing.length > 0 && (
              <p className="re-missing">
                {missing.length} symbol{missing.length > 1 ? 's' : ''} have no data yet — click “Refresh data” to fetch the full NIFTY 200.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
