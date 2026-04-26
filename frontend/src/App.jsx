import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Home     from './pages/Home.jsx';
import Sideways from './pages/sideways/index.jsx';
import Review    from './pages/sideways/Review.jsx';
import Proximity from './pages/sideways/Proximity.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/"          element={<Home />} />
        <Route path="/sideways"         element={<Sideways />} />
        <Route path="/sideways/review"     element={<Review />} />
        <Route path="/sideways/proximity"  element={<Proximity />} />
        <Route path="*"          element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
