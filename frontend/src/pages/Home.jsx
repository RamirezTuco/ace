import React, { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import './Home.css';

const STRATEGIES = [
  {
    slug:        'sideways',
    title:       'Sideways Screener',
    description: 'Identify range-bound stocks. Set buy-low / sell-high alert levels visually on the chart and copy them to Kite.',
    tags:        ['NSE', 'BSE', 'Weekly'],
  },
  {
    slug:        'drawdown',
    title:       'Off Highs',
    description: 'Index baskets ranked by how far each stock has fallen from its high. Bigger drawdown = potential value.',
    tags:        ['NIFTY Next 50', 'Drawdown'],
  },
  {
    slug:        'momentum',
    title:       'Momentum',
    description: 'NIFTY 200 ranked by 12-1 month return, filtered to stocks trading above their 200-day average. Buy what is trending up.',
    tags:        ['NIFTY 200', 'Weekly'],
  },
  {
    slug:        'recovery',
    title:       'Recovery',
    description: 'Quality NIFTY 200 names that sold off significantly, bucketed by where they are in the bottoming cycle: still falling, basing, or turning up. Tunable drop % and window.',
    tags:        ['NIFTY 200', 'Mean-reversion'],
  },
  {
    slug:        'value',
    title:       'Value',
    description: 'NIFTY 200 where trailing-twelve-month EPS is rising while the P/E multiple is compressing — earning more, priced cheaper. Tunable lookback window.',
    tags:        ['NIFTY 200', 'Fundamentals'],
  },
  // Add more strategies here
];

export default function Home() {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshResult, setRefreshResult] = useState(null);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    setRefreshResult(null);
    try {
      const { data } = await axios.post('/api/sideways/refresh-all');
      setRefreshResult(data);
      setTimeout(() => setRefreshResult(null), 4000);
    } catch (e) {
      setRefreshResult({ error: e.message });
      setTimeout(() => setRefreshResult(null), 4000);
    } finally {
      setRefreshing(false);
    }
  }, []);

  return (
    <div className="home">
      <header className="home-header">
        <h1 className="home-logo">Ace</h1>
        <span className="home-sub">Trading strategies &amp; experiments</span>
        <div className="home-refresh">
          <button className="home-refresh-btn" onClick={refreshAll} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh All Data'}
          </button>
          {refreshResult && !refreshResult.error && (
            <span className="home-refresh-result">
              {refreshResult.updated} updated, {refreshResult.skipped} skipped
              {refreshResult.errors.length > 0 && `, ${refreshResult.errors.length} errors`}
            </span>
          )}
          {refreshResult?.error && <span className="home-refresh-result err">{refreshResult.error}</span>}
        </div>
      </header>

      <main className="home-grid">
        {STRATEGIES.map(s => (
          <Link key={s.slug} to={`/${s.slug}`} className="strategy-card">
            <div className="card-title">{s.title}</div>
            <div className="card-desc">{s.description}</div>
            <div className="card-tags">
              {s.tags.map(t => <span key={t} className="card-tag">{t}</span>)}
            </div>
          </Link>
        ))}

        <div className="strategy-card card-placeholder">
          <div className="card-title">+ New Strategy</div>
          <div className="card-desc">Add the next experiment to the Ace project.</div>
        </div>
      </main>
    </div>
  );
}
