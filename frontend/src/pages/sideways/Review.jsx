import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './Review.css';

const API = '/api/sideways';

const STATUS_LABEL = { NEW: 'New', CHANGED: 'Changed', SAME: 'Same' };

export default function Review() {
  const [rows,        setRows]        = useState(null);
  const [loginStatus, setLoginStatus] = useState(null);
  const [syncing,     setSyncing]     = useState(false);
  const [syncResult,  setSyncResult]  = useState(null);
  const [error,       setError]       = useState(null);

  useEffect(() => {
    axios.get(`${API}/kite/login-status`).then(r => setLoginStatus(r.data)).catch(console.error);
  }, []);

  async function fetchDiff() {
    setError(null);
    setSyncResult(null);
    try {
      const { data } = await axios.get(`${API}/kite/diff`);
      setRows(data);
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      if (e.response?.status === 401) {
        setLoginStatus({ loggedIn: false });
        setError('Kite session expired — please log in again.');
      } else {
        setError(msg);
      }
    }
  }

  async function handleLogin() {
    setError(null);
    try {
      await axios.post(`${API}/kite/login`);
      setLoginStatus({ loggedIn: true });
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }

  async function syncChanges() {
    setSyncing(true);
    setError(null);
    setSyncResult(null);
    try {
      const toSync = rows.filter(r => r.status.buy !== 'SAME' || r.status.sell !== 'SAME');
      const { data } = await axios.post(`${API}/kite/sync`, { rows: toSync });
      setSyncResult(data);
      // Re-fetch diff to reflect updated state
      await fetchDiff();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setSyncing(false);
    }
  }

  const changesCount = rows ? rows.filter(r => r.status.buy !== 'SAME' || r.status.sell !== 'SAME').length : 0;

  return (
    <div className="rv-page">
      <header className="rv-header">
        <div className="rv-header-left">
          <Link to="/sideways" className="rv-back">← Sideways</Link>
          <span className="rv-title">Review &amp; Sync to Kite</span>
        </div>
        <div className="rv-header-right">
          {loginStatus && !loginStatus.loggedIn && (
            <button className="rv-btn rv-btn-warn" onClick={handleLogin}>Log in to Kite</button>
          )}
          {loginStatus?.loggedIn && (
            <span className="rv-badge ok">Kite session active</span>
          )}
        </div>
      </header>

      <div className="rv-body">
        {/* Top action bar */}
        <div className="rv-actions">
          <button className="rv-btn rv-btn-primary" onClick={fetchDiff} disabled={!loginStatus?.loggedIn}>
            {rows ? 'Re-check Kite' : 'Check Kite alerts'}
          </button>
          {rows && changesCount > 0 && (
            <button className="rv-btn rv-btn-sync" onClick={syncChanges} disabled={syncing}>
              {syncing ? 'Syncing…' : `Sync ${changesCount} change${changesCount > 1 ? 's' : ''} to Kite`}
            </button>
          )}
          {rows && changesCount === 0 && (
            <span className="rv-all-good">✓ All alerts match Kite</span>
          )}
        </div>

        {error && <div className="rv-error">{error}</div>}

        {syncResult && (() => {
          const errors = syncResult.results?.filter(r => r.action === 'ERROR') ?? [];
          return (
            <>
              <div className="rv-success">
                Synced {syncResult.synced} alert{syncResult.synced !== 1 ? 's' : ''} to Kite.
              </div>
              {errors.length > 0 && (
                <div className="rv-error">
                  {errors.map(r => `${r.symbol} ${r.type}: ${r.reason}`).join(' | ')}
                </div>
              )}
            </>
          );
        })()}

        {rows && (
          <table className="rv-table">
            <thead>
              <tr>
                <th>Stock</th>
                <th>My Buy</th>
                <th>Kite Buy</th>
                <th>Buy Action</th>
                <th>My Sell</th>
                <th>Kite Sell</th>
                <th>Sell Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.symbol} className={changesCount > 0 && (row.status.buy !== 'SAME' || row.status.sell !== 'SAME') ? 'rv-row-changed' : ''}>
                  <td className="rv-symbol">{row.symbol}<span className="rv-exch">{row.exchange}</span></td>
                  <td className="rv-price buy">₹{row.buy?.toLocaleString('en-IN') ?? '—'}</td>
                  <td className="rv-price muted">{row.kite.buy ? `₹${row.kite.buy.price?.toLocaleString('en-IN')}` : '—'}</td>
                  <td><StatusBadge status={row.status.buy} /></td>
                  <td className="rv-price sell">₹{row.sell?.toLocaleString('en-IN') ?? '—'}</td>
                  <td className="rv-price muted">{row.kite.sell ? `₹${row.kite.sell.price?.toLocaleString('en-IN')}` : '—'}</td>
                  <td><StatusBadge status={row.status.sell} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {!rows && loginStatus?.loggedIn && (
          <p className="rv-hint">Click "Check Kite alerts" to compare your saved alerts with what's currently set in Kite.</p>
        )}
        {!loginStatus?.loggedIn && (
          <p className="rv-hint">Log in to Kite to check and sync your alerts.</p>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  return <span className={`rv-status rv-status-${status.toLowerCase()}`}>{STATUS_LABEL[status]}</span>;
}
