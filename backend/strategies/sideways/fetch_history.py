#!/usr/bin/env python3
"""Usage: python3 fetch_history.py <SYMBOL.NS> [YYYY-MM-DD]
  No start date  → fetch 3 years (initial population)
  With start date → fetch from that date to today (incremental)
Outputs JSON: {candles: [...], longName: str}"""
import sys
import json
from datetime import date, timedelta
import yfinance as yf

symbol     = sys.argv[1] if len(sys.argv) > 1 else 'INFY.NS'
start_date = sys.argv[2] if len(sys.argv) > 2 else None

try:
    ticker = yf.Ticker(symbol)

    if start_date:
        # Add one day so we don't re-insert the last stored row
        start = (date.fromisoformat(start_date) + timedelta(days=1)).isoformat()
        end   = (date.today() + timedelta(days=1)).isoformat()
        df = ticker.history(start=start, end=end, auto_adjust=True)
    else:
        df = ticker.history(period='3y', auto_adjust=True)

    rows = []
    if not df.empty:
        for dt, row in df.iterrows():
            o = float(row['Open'])   if row['Open']  == row['Open']  else None
            h = float(row['High'])   if row['High']  == row['High']  else None
            l = float(row['Low'])    if row['Low']   == row['Low']   else None
            c = float(row['Close'])  if row['Close'] == row['Close'] else None
            v = int(row['Volume'])   if row['Volume'] == row['Volume'] else 0
            if not c or not o:
                continue
            rows.append({
                'time':   dt.strftime('%Y-%m-%d'),
                'open':   round(o, 2),
                'high':   round(h, 2),
                'low':    round(l, 2),
                'close':  round(c, 2),
                'volume': v,
            })

    long_name = None
    try:
        info = ticker.info
        long_name = info.get('longName') or info.get('shortName')
    except Exception:
        pass

    print(json.dumps({'candles': rows, 'longName': long_name}))

except Exception as e:
    print(json.dumps({'error': str(e)}))
    sys.exit(1)
