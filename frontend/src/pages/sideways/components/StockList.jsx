import React, { useState, useRef } from 'react';
import './StockList.css';

const RSI_COLOR = (rsi) => {
  if (rsi === null || rsi === undefined) return 'var(--muted)';
  if (rsi <= 30) return 'var(--green)';
  if (rsi >= 70) return 'var(--red)';
  return 'var(--yellow)';
};

export default function StockList({ stocks, selected, alerts, onSelect, onAdd, onRemove, onReorder }) {
  const [adding, setAdding]       = useState(false);
  const [newSymbol, setNewSymbol] = useState('');
  const [newExchange, setNewExchange] = useState('NSE');
  const [addError, setAddError]   = useState('');
  const [dragOver, setDragOver]   = useState(null); // index being dragged over
  const dragIndex = useRef(null);

  const handleAdd = async () => {
    const sym = newSymbol.trim().toUpperCase();
    if (!sym) return;
    setAddError('');
    try {
      await onAdd(sym, newExchange);
      setNewSymbol('');
      setAdding(false);
    } catch (e) {
      setAddError(e.response?.data?.error || 'Failed to add');
    }
  };

  const handleDragStart = (e, index) => {
    dragIndex.current = index;
    e.dataTransfer.effectAllowed = 'move';
    // Slight delay so the drag image renders before we style the source
    requestAnimationFrame(() => e.target.closest('.stock-item')?.classList.add('dragging'));
  };

  const handleDragEnd = (e) => {
    e.target.closest('.stock-item')?.classList.remove('dragging');
    dragIndex.current = null;
    setDragOver(null);
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (index !== dragIndex.current) setDragOver(index);
  };

  const handleDrop = (e, dropIndex) => {
    e.preventDefault();
    const from = dragIndex.current;
    if (from === null || from === dropIndex) { setDragOver(null); return; }
    const reordered = [...stocks];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(dropIndex, 0, moved);
    onReorder(reordered);
    setDragOver(null);
    dragIndex.current = null;
  };

  return (
    <div className="stock-list">
      <div className="stock-list-header">
        <span>Watchlist ({stocks.length})</span>
      </div>

      <div className="stock-items">
        {stocks.map((stock, index) => {
          const a = alerts[stock.symbol];
          const isSelected = selected?.symbol === stock.symbol;
          const isDragTarget = dragOver === index;
          return (
            <div
              key={stock.symbol}
              className={`stock-item ${isSelected ? 'selected' : ''} ${isDragTarget ? 'drag-over' : ''}`}
              draggable
              onDragStart={e => handleDragStart(e, index)}
              onDragEnd={handleDragEnd}
              onDragOver={e => handleDragOver(e, index)}
              onDrop={e => handleDrop(e, index)}
              onClick={() => onSelect(stock)}
            >
              <div className="stock-item-top">
                <span className="drag-handle" onMouseDown={e => e.stopPropagation()}>⠿</span>
                <span className="stock-symbol">{stock.symbol}</span>
                {a && (
                  <span className="stock-alerts-dot" title={`Buy ₹${a.buy} | Sell ₹${a.sell}`}>●</span>
                )}
                <button
                  className="remove-btn"
                  onClick={e => { e.stopPropagation(); onRemove(stock.symbol); }}
                  title="Remove"
                >×</button>
              </div>
              <div className="stock-item-bottom">
                <span className="stock-exchange">{stock.exchange}</span>
                {a && <span className="stock-levels">B:{a.buy?.toLocaleString('en-IN')} S:{a.sell?.toLocaleString('en-IN')}</span>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="stock-list-footer">
        {adding ? (
          <div className="add-form">
            <input
              autoFocus
              className="add-input"
              placeholder="NSE symbol (e.g. RELIANCE)"
              value={newSymbol}
              onChange={e => setNewSymbol(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleAdd(); if (e.key === 'Escape') setAdding(false); }}
            />
            <select
              className="add-exchange"
              value={newExchange}
              onChange={e => setNewExchange(e.target.value)}
            >
              <option>NSE</option>
              <option>BSE</option>
            </select>
            <button className="add-confirm" onClick={handleAdd}>Add</button>
            <button className="add-cancel" onClick={() => { setAdding(false); setAddError(''); }}>✕</button>
            {addError && <span className="add-error">{addError}</span>}
          </div>
        ) : (
          <button className="add-stock-btn" onClick={() => setAdding(true)}>+ Add Stock</button>
        )}
      </div>
    </div>
  );
}
