import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { connectDB, logMongoConnectionError, logMongoUriSource } from './config/db.js';
import configRoutes from './routes/configRoutes.js';
import fixtureRoutes from './routes/fixtureRoutes.js';
import ledgerRoutes from './routes/ledgerRoutes.js';
import whitelistRoutes from './routes/whitelistRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const inheritedMongoUri = process.env.MONGODB_URI;
const dotenvConfig = dotenv.config({ path: path.resolve(__dirname, '.env') });
logMongoUriSource(inheritedMongoUri, dotenvConfig.parsed?.MONGODB_URI);

const app = express();
const PORT = process.env.PORT || 3000;
const apiKey = () => process.env.VITE_SPORTS_API_KEY
  || process.env.APISPORTS_KEY
  || process.env.API_SPORTS_KEY
  || '';
const indexPath = path.join(__dirname, 'index.html');
let indexHtml = '';

try {
  indexHtml = fs.readFileSync(indexPath, 'utf8');
} catch (error) {
  console.error('Failed to load index.html:', error);
  process.exit(1);
}

app.use(express.json({ limit: '1mb' }));
app.use('/src', express.static(path.join(__dirname, 'src')));
app.use('/api/whitelist', whitelistRoutes);
app.use('/api/config', configRoutes);
app.use('/api/fixtures', fixtureRoutes);
app.use('/api/ledger', ledgerRoutes);

app.get('/api/debug-remote', async (req, res) => {
  const key = apiKey();
  if (!key) return res.status(400).json({ error: 'Sports API key is not configured.' });

  try {
    const response = await fetch('https://v3.football.api-sports.io/status', {
      headers: { 'x-apisports-key': key },
      signal: AbortSignal.timeout(15000)
    });
    const payload = await response.json();
    const maskedKey = `${key.slice(0, 4)}...${key.slice(-4)}`;
    return res.status(200).json({
      usedKey: maskedKey,
      upstreamStatus: response.status,
      upstreamPayload: payload
    });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Remote API request failed.' });
  }
});

app.use((error, req, res, next) => {
  console.error('Request failed:', error);
  if (res.headersSent) return next(error);

  const status = error.name === 'ValidationError' || error.name === 'CastError'
    ? 400
    : error.code === 11000
      ? 409
      : 500;
  return res.status(status).json({
    error: status === 500 ? 'Internal server error.' : error.message
  });
});

app.get('*', (req, res) => {
  const renderedHtml = indexHtml.replace('__API_SPORTS_KEY__', apiKey());
  res.type('html').send(renderedHtml);
});

async function startServer() {
  if (process.env.MONGODB_URI) {
    try {
      await connectDB();
    } catch (error) {
      logMongoConnectionError(error, 'MongoDB startup failed; API routes will be unavailable');
    }
  } else {
    console.warn('MONGODB_URI is not configured; API routes will be unavailable.');
  }

  app.listen(PORT, () => {
    console.log(`StatLock server running on port ${PORT}`);
  });
}

startServer();
