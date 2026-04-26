const express = require('express');
const cors    = require('cors');

require('./db'); // initialise DB + run migrations on startup

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api/sideways', require('./strategies/sideways/routes'));

// Add future strategies here:
// app.use('/api/momentum', require('./strategies/momentum/routes'));

const PORT = 3001;
app.listen(PORT, () => console.log(`Backend: http://localhost:${PORT}`));
