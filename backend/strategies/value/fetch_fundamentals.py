#!/usr/bin/env python3
"""Usage: python3 fetch_fundamentals.py <SYMBOL.NS>

Fetches a per-quarter fundamentals series for the value (EPS↑ / P/E↓) screener.
Unlike the OHLCV fetcher this is self-contained: for every past earnings quarter
it emits the reported quarterly EPS AND the adjusted close on/just-before that
earnings date, so historical P/E can be reconstructed downstream without leaning
on the shared daily `prices` table.

EPS source is `Ticker.get_earnings_dates()` (needs the `lxml` package). It
returns ~40+ quarters of REPORTED EPS in the listing/quote currency — i.e. the
same currency as `close` — so `close / TTM_EPS` is a valid P/E even for names
whose financial statements are reported in another currency (e.g. INFY files in
USD but both its quote and its reported EPS here are in INR). The quarterly
income-statement EPS is deliberately NOT used as a fallback: it exposes only ~5
quarters and, for such names, is in the filing currency — which would silently
produce a wrong-currency P/E.

Outputs JSON:
  { "longName": str|null,
    "quarters": [ { "date": "YYYY-MM-DD", "eps": <quarterly reported EPS>,
                    "close": <adj close on/before date> }, ... ] }  # ascending
Quarters with a missing EPS or price are dropped. On hard failure prints
{"error": ...} and exits 1.
"""
import sys
import json
from datetime import date
import pandas as pd
import yfinance as yf

symbol = sys.argv[1] if len(sys.argv) > 1 else 'INFY.NS'


def _clean_num(x):
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if f == f else None  # drop NaN


def quarterly_eps(ticker):
    """Return {date: eps} of PAST quarterly reported EPS (quote currency)."""
    out = {}
    ed = ticker.get_earnings_dates(limit=40)
    if ed is not None and not ed.empty:
        col = next((c for c in ed.columns if 'reported' in c.lower() and 'eps' in c.lower()), None)
        if col:
            for idx, val in ed[col].items():
                d = idx.date() if hasattr(idx, 'date') else idx
                eps = _clean_num(val)
                if eps is not None and d <= date.today():
                    out[d] = eps
    return out


try:
    ticker = yf.Ticker(symbol)

    eps_map = quarterly_eps(ticker)
    if not eps_map:
        print(json.dumps({'longName': None, 'quarters': []}))
        sys.exit(0)

    # ~6y of daily closes to price each earnings date (covers up to ~12q lookback).
    hist = ticker.history(period='6y', auto_adjust=True)
    closes = None
    if hist is not None and not hist.empty:
        idx = [ix.date() if hasattr(ix, 'date') else ix for ix in hist.index]
        closes = pd.Series(hist['Close'].values, index=pd.to_datetime(idx))

    def close_on_or_before(d):
        if closes is None:
            return None
        prior = closes[closes.index <= pd.Timestamp(d)]
        if prior.empty:
            return None
        return _clean_num(prior.iloc[-1])

    quarters = []
    for d in sorted(eps_map.keys()):
        c = close_on_or_before(d)
        if c is None:
            continue
        quarters.append({
            'date':  d.isoformat(),
            'eps':   round(eps_map[d], 4),
            'close': round(c, 2),
        })

    long_name = None
    try:
        info = ticker.info
        long_name = info.get('longName') or info.get('shortName')
    except Exception:
        pass

    print(json.dumps({'longName': long_name, 'quarters': quarters}))

except Exception as e:
    print(json.dumps({'error': str(e)}))
    sys.exit(1)
