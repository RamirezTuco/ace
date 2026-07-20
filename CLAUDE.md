# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

### Start both servers (recommended)
```bash
# From repo root — hot-reloads both
npm run dev
```

### Start individually
```bash
# Backend (port 3001, hot-reload)
cd backend && node --watch server.js

# Frontend (port 3000, Vite HMR)
cd frontend && npm run devnpm
```

### Kill servers
```bash
lsof -ti:3001 | xargs kill -9 2>/dev/null
lsof -ti:3000 | xargs kill -9 2>/dev/null
```

### Install dependencies
```bash
npm run install:all
```

There are no tests and no linter configured.

## Architecture

**Frontend** (port 3000) → proxies `/api/*` → **Backend** (port 3001)

Vite's `server.proxy` in `frontend/vite.config.js` routes all `/api` calls to the backend. The frontend always uses relative URLs like `const API = '/api/sideways'`.

### Backend structure

`backend/server.js` mounts strategy routers:
```
/api/sideways  →  strategies/sideways/routes.js
```

Each strategy is a self-contained subdirectory under `backend/strategies/`. To add a new strategy, create `strategies/<name>/routes.js` and mount it in `server.js`.

**Sideways strategy** (`strategies/sideways/`):
- `routes.js` — all HTTP endpoints; imports from other modules in the same directory
- `technical.js` — RSI (Wilder), MACD, Bollinger Bands, support/resistance clustering, and `computeRange()` (15th/85th percentile of last 252 closes for suggested buy/sell)
- `fetch_history.py` — spawned as a child process by routes.js; fetches OHLCV from Yahoo Finance via `yfinance`
- `kite.js` — Kite SDK client for live LTP; credentials read from `~/.kite-mcp/{token,credentials}.json`
- `kite-web.js` — Playwright-based Kite web automation; extracts `enctoken` cookie after browser login, then calls Kite's internal `/oms/alerts` REST API directly; session persisted to `~/.kite-playwright/session.json`

### Database (`backend/db.js`)

SQLite via `better-sqlite3`, WAL mode. Three tables:
- **stocks**: `symbol (PK), exchange, name`
- **prices**: `symbol, date, open, high, low, close, volume` — composite PK
- **alerts**: `symbol (PK), buy_price, sell_price, updated_at`

All prepared statements are exported. `getAllAlerts` aliases columns as `buy`/`sell` (not `buy_price`/`sell_price`) — use `a.buy` / `a.sell` in route code.

On startup, `db.js` auto-migrates `stocks.json` into the stocks table if the table is empty.

### Frontend structure

React 18 + React Router v7. Routes in `App.jsx`:
- `/` — Home (strategy list)
- `/sideways` — Main screener; accepts `?select=SYMBOL` query param to auto-open a stock
- `/sideways/proximity` — Buy proximity dashboard (all stocks with alerts, sorted by % distance to buy price)
- `/sideways/review` — Kite alert diff + sync page

**Sideways page** (`pages/sideways/index.jsx`) owns all state: stocks list, selected stock, stock data, alerts map. It passes data down to:
- `StockList` — left nav; supports HTML5 drag-and-drop reorder; order persisted to `localStorage` under key `sw_stock_order`
- `ChartPanel` — TradingView Lightweight Charts v4; four price lines: Sugg-Buy/Sugg-Sell on a ghost left-scale series, My-Buy/My-Sell on the candlestick series (draggable); Save button is the only DB persist trigger
- `TechPanel` — displays RSI, MACD, Bollinger, support/resistance
- `AlertSheet` — overview of all set alerts

### Kite integration

Two separate Kite integrations exist side by side:
1. **Kite SDK** (`kite.js`) — official SDK for live LTP only; requires `~/.kite-mcp/` credentials
2. **Kite web** (`kite-web.js`) — unofficial; Playwright opens `https://kite.zerodha.com`, user logs in, `enctoken` + `user_id` cookies are saved; subsequent calls go directly to `https://kite.zerodha.com/oms/alerts` with `Authorization: enctoken <token>`

For the `/oms/alerts` PUT (update), the **full form body** must be sent (same fields as POST create: `name`, `lhs_exchange`, `lhs_tradingsymbol`, `lhs_attribute`, `operator`, `rhs_type`, `type`, `rhs_constant`). Sending only partial fields results in a silent no-op 200.

Kite alert operators: `<=` for buy trigger (LTP drops to/below price), `>=` for sell trigger.
