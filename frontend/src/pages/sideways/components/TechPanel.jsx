import React from 'react';
import './TechPanel.css';

function RSIBar({ value }) {
  if (value === null || value === undefined) return null;
  const pct = Math.min(Math.max(value, 0), 100);
  const color = value <= 30 ? '#22c55e' : value >= 70 ? '#ef4444' : '#eab308';
  return (
    <div className="rsi-bar-wrap">
      <div className="rsi-bar-track">
        <div className="rsi-bar-zone rsi-oversold" />
        <div className="rsi-bar-zone rsi-neutral" />
        <div className="rsi-bar-zone rsi-overbought" />
        <div className="rsi-bar-thumb" style={{ left: `${pct}%`, background: color }} />
      </div>
      <div className="rsi-bar-labels">
        <span>0</span><span>30</span><span>70</span><span>100</span>
      </div>
    </div>
  );
}

function SignalBadge({ label }) {
  const color = label === 'BULLISH' || label === 'OVERSOLD' ? 'var(--green)'
    : label === 'BEARISH' || label === 'OVERBOUGHT' ? 'var(--red)'
    : 'var(--yellow)';
  return <span className="signal-badge" style={{ color, borderColor: color }}>{label}</span>;
}

export default function TechPanel({ technical, support, resistance, ltp }) {
  const { rsi, macd, bollinger } = technical || {};
  return (
    <div className="tech-panel">
      <div className="tech-section">
        <div className="tech-row">
          <span className="tech-label">RSI (14)</span>
          <span className="tech-value">{rsi?.value ?? '—'}</span>
          {rsi?.signal && <SignalBadge label={rsi.signal} />}
        </div>
        <RSIBar value={rsi?.value} />
      </div>

      <div className="tech-section">
        <div className="tech-row">
          <span className="tech-label">MACD</span>
          {macd ? (
            <>
              <span className="tech-value">{macd.macd} / {macd.signal}</span>
              <SignalBadge label={macd.trend} />
            </>
          ) : <span className="tech-na">—</span>}
        </div>
        {macd && (
          <div className="tech-sub">
            Histogram: <span style={{ color: macd.histogram > 0 ? 'var(--green)' : 'var(--red)' }}>{macd.histogram}</span>
          </div>
        )}
      </div>

      <div className="tech-section">
        <div className="tech-row">
          <span className="tech-label">Bollinger</span>
          {bollinger?.current ? (
            <>
              <span className="tech-value">
                {bollinger.current.lower} — {bollinger.current.upper}
              </span>
              <SignalBadge label={bollinger.position} />
            </>
          ) : <span className="tech-na">—</span>}
        </div>
      </div>

      <div className="tech-section levels-section">
        <div className="levels-col">
          <div className="levels-title" style={{ color: 'var(--green)' }}>Support</div>
          {support?.length ? support.map(l => (
            <div key={l} className="level-item" style={{ color: 'var(--green)' }}>
              ₹{l.toLocaleString('en-IN')}
              {ltp && <span className="level-pct"> ({((ltp - l) / ltp * 100).toFixed(1)}% below)</span>}
            </div>
          )) : <span className="tech-na">—</span>}
        </div>
        <div className="levels-col">
          <div className="levels-title" style={{ color: 'var(--red)' }}>Resistance</div>
          {resistance?.length ? resistance.map(l => (
            <div key={l} className="level-item" style={{ color: 'var(--red)' }}>
              ₹{l.toLocaleString('en-IN')}
              {ltp && <span className="level-pct"> ({((l - ltp) / ltp * 100).toFixed(1)}% above)</span>}
            </div>
          )) : <span className="tech-na">—</span>}
        </div>
      </div>
    </div>
  );
}
