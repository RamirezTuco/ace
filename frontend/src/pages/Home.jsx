import React from 'react';
import { Link } from 'react-router-dom';
import './Home.css';

const STRATEGIES = [
  {
    slug:        'sideways',
    title:       'Sideways Screener',
    description: 'Identify range-bound stocks. Set buy-low / sell-high alert levels visually on the chart and copy them to Kite.',
    tags:        ['NSE', 'BSE', 'Weekly'],
  },
  // Add more strategies here
];

export default function Home() {
  return (
    <div className="home">
      <header className="home-header">
        <h1 className="home-logo">Ace</h1>
        <span className="home-sub">Trading strategies &amp; experiments</span>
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
