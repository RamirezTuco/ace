import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Home     from './pages/Home.jsx';
import Sideways from './pages/sideways/index.jsx';
import Review    from './pages/sideways/Review.jsx';
import Proximity from './pages/sideways/Proximity.jsx';
import Signals   from './pages/sideways/Signals.jsx';
import Drawdown  from './pages/drawdown/index.jsx';
import Momentum  from './pages/momentum/index.jsx';
import Recovery  from './pages/recovery/index.jsx';
import Value     from './pages/value/index.jsx';
import StockDetail from './pages/stock/index.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/"          element={<Home />} />
        <Route path="/sideways"         element={<Sideways />} />
        <Route path="/sideways/review"     element={<Review />} />
        <Route path="/sideways/proximity"  element={<Proximity />} />
        <Route path="/sideways/signals"    element={<Signals />} />
        <Route path="/drawdown"            element={<Drawdown />} />
        <Route path="/momentum"            element={<Momentum />} />
        <Route path="/recovery"            element={<Recovery />} />
        <Route path="/value"               element={<Value />} />
        <Route path="/stock/:symbol"       element={<StockDetail />} />
        <Route path="*"          element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
