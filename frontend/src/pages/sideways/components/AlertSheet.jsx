import React, { useState } from 'react';
import './AlertSheet.css';

function copyText(text) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

export default function AlertSheet({ stocks, alerts }) {
  const [copied, setCopied] = useState(null);

  const rows = stocks.filter(s => alerts[s.symbol]);

  if (!rows.length) return null;

  const allText = rows.map(s => {
    const a = alerts[s.symbol];
    return `${s.symbol}: Buy @ ₹${a.buy?.toLocaleString('en-IN')} | Sell @ ₹${a.sell?.toLocaleString('en-IN')}`;
  }).join('\n');

  const handleCopyRow = (symbol, text) => {
    copyText(text);
    setCopied(symbol);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleCopyAll = () => {
    copyText(allText);
    setCopied('__all__');
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="alert-sheet">
      <div className="alert-sheet-header">
        <span>Alert Cheatsheet — set these in Kite</span>
        <button className="copy-all-btn" onClick={handleCopyAll}>
          {copied === '__all__' ? '✓ Copied!' : 'Copy All'}
        </button>
      </div>
      <div className="alert-rows">
        {rows.map(s => {
          const a = alerts[s.symbol];
          const rowText = `${s.symbol}: Buy @ ₹${a.buy?.toLocaleString('en-IN')} | Sell @ ₹${a.sell?.toLocaleString('en-IN')}`;
          return (
            <div key={s.symbol} className="alert-row">
              <span className="alert-sym">{s.symbol}</span>
              <span className="alert-buy">Buy ₹{a.buy?.toLocaleString('en-IN')}</span>
              <span className="alert-sep">|</span>
              <span className="alert-sell">Sell ₹{a.sell?.toLocaleString('en-IN')}</span>
              <button className="copy-row-btn" onClick={() => handleCopyRow(s.symbol, rowText)}>
                {copied === s.symbol ? '✓' : '⎘'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
