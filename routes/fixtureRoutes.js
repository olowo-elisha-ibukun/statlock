import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { Router } from 'express';
import { requireDatabase } from '../config/db.js';
import FixtureCache from '../models/FixtureCache.js';
import WhitelistTeam from '../models/WhitelistTeam.js';

const router = Router();
router.use(requireDatabase);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleFixturesPath = path.resolve(__dirname, '..', 'src', 'data', 'sample-fixtures.json');
const freshForMs = 60 * 60 * 1000;
const cacheLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const accessCircuitCooldownMs = 5 * 60 * 1000;
const accessCircuits = new Map();
const apiHosts = {
  football: ['https://v3.football.api-sports.io', 'https://v1.football.api-sports.io'],
  basketball: ['https://v1.basketball.api-sports.io'],
  hockey: ['https://v1.hockey.api-sports.io'],
  baseball: ['https://v1.baseball.api-sports.io'],
  volleyball: ['https://v1.volleyball.api-sports.io']
};
const endpointMap = {
  football: ['fixtures'],
  basketball: ['games', 'fixtures', 'matches'],
  hockey: ['games', 'fixtures', 'matches'],
  baseball: ['games'],
  volleyball: ['games', 'fixtures', 'matches']
};

function getApiKey() {
  return process.env.VITE_SPORTS_API_KEY
    || process.env.APISPORTS_KEY
    || process.env.API_SPORTS_KEY
    || '';
}

function makeCacheKey(sport, date, status) {
  return `${sport}:${status ? `status=${status}` : `date=${date}`}`;
}

function getFixtureArray(payload) {
  for (const key of ['response', 'data', 'results', 'matches', 'fixtures']) {
    if (Array.isArray(payload?.[key])) return { key, fixtures: payload[key] };
  }
  return null;
}

function normalizeName(name) {
  return String(name || '').normalize('NFKD').replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function getTeamName(fixture, side) {
  return fixture?.teams?.[side]?.name
    || fixture?.[side]?.name
    || fixture?.[`${side}Team`]?.name
    || fixture?.[`${side}_team_name`]
    || '';
}

function getTeamId(fixture, side) {
  return fixture?.teams?.[side]?.id
    ?? fixture?.[side]?.id
    ?? fixture?.[`${side}Team`]?.id
    ?? null;
}

async function filterFixtures(payload, sport) {
  const container = getFixtureArray(payload);
  if (!container) return payload;
  const whitelist = await WhitelistTeam.find({ sportType: sport })
    .select('clubName aliases apiTeamId')
    .lean();
  const allowedNames = new Set();
  const allowedIds = new Set();
  for (const team of whitelist) {
    allowedNames.add(normalizeName(team.clubName));
    for (const alias of team.aliases || []) allowedNames.add(normalizeName(alias));
    if (team.apiTeamId !== null && team.apiTeamId !== undefined) {
      allowedIds.add(String(team.apiTeamId));
    }
  }
  const fixtures = container.fixtures.filter((fixture) => ['home', 'away'].some((side) => {
    const id = getTeamId(fixture, side);
    return (id !== null && allowedIds.has(String(id)))
      || allowedNames.has(normalizeName(getTeamName(fixture, side)));
  }));
  return {
    ...payload,
    [container.key]: fixtures,
    ...(container.key === 'response' ? { results: fixtures.length } : {})
  };
}

function rebaseSampleDate(payload, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return payload;
  const midnight = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) {
    return payload;
  }

  return {
    ...payload,
    parameters: { ...payload.parameters, date },
    response: payload.response.map((fixture) => {
      const kickoffTime = fixture.fixture.date.split('T')[1] || '12:00:00+00:00';
      const kickoff = `${date}T${kickoffTime}`;
      return {
        ...fixture,
        fixture: {
          ...fixture.fixture,
          date: kickoff,
          timestamp: Math.floor(new Date(kickoff).getTime() / 1000)
        }
      };
    })
  };
}

async function loadSamples(sport, date) {
  const payload = JSON.parse(await fs.readFile(sampleFixturesPath, 'utf8'));
  return filterFixtures(rebaseSampleDate(payload, date), sport);
}

function errorMessage(payload) {
  if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
  const errors = payload?.errors;
  if (typeof errors === 'string' && errors.trim()) return errors;
  if (Array.isArray(errors) && errors.length) return errors.join(', ');
  if (errors && typeof errors === 'object' && Object.keys(errors).length) return JSON.stringify(errors);
  return null;
}

async function fetchJson(url, apiKey) {
  try {
    const response = await fetch(url, {
      headers: { 'x-apisports-key': apiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000)
    });
    const text = await response.text();
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      return { status: response.status, payload: null, error: 'Sports API returned invalid JSON.' };
    }
    return { status: response.status, payload };
  } catch (error) {
    return { status: 502, payload: null, error: error.message || 'Sports API request failed.' };
  }
}

async function fallback(res, cache, sport, warning, date) {
  if (cache?.payload) {
    const payload = await filterFixtures(cache.payload, sport);
    return res.status(200).json({ ...payload, stale: true, warning });
  }
  const payload = await loadSamples(sport, date);
  return res.status(200).json({ ...payload, sampleFallback: true, stale: true, warning });
}

function accessErrorMessage(result) {
  const accessError = result.payload?.errors?.access;
  if (accessError !== undefined && accessError !== null && accessError !== false && accessError !== '') {
    return typeof accessError === 'string' ? accessError : JSON.stringify(accessError);
  }
  if (result.status === 401 || result.status === 403) {
    return errorMessage(result.payload) || `Sports API denied access (HTTP ${result.status}).`;
  }
  return null;
}

async function getFixtures(req, res, next) {
  const sport = String(req.query.sport || '').trim().toLowerCase();
  const date = String(req.query.date || '').trim();
  const status = String(req.query.status || '').trim().toLowerCase();

  if (!sport || (!date && status !== 'live')) {
    return res.status(400).json({
      error: 'Missing required query parameters: sport and date, or sport and status=live.'
    });
  }
  if (!apiHosts[sport] || !endpointMap[sport]) {
    return res.status(400).json({ error: `Unsupported sport: ${sport}` });
  }

  try {
    const cacheKey = makeCacheKey(sport, date, status);
    const cached = await FixtureCache.findOne({ cacheKey }).lean();
    if (cached && Date.now() - new Date(cached.fetchedAt).getTime() < freshForMs) {
      return res.json(await filterFixtures(cached.payload, sport));
    }

    const accessCircuit = accessCircuits.get(sport);
    if (accessCircuit && accessCircuit.retryAt > Date.now()) {
      return fallback(
        res,
        cached,
        sport,
        `${accessCircuit.message} Access retries paused until the circuit resets.`,
        date
      );
    }
    accessCircuits.delete(sport);

    const apiKey = getApiKey();
    if (!apiKey) {
      return fallback(res, cached, sport, 'Sports API key is missing; serving cached or sample fixtures.', date);
    }

    let lastError = 'Sports API did not return valid fixture data.';
    for (const host of apiHosts[sport]) {
      for (const endpoint of endpointMap[sport]) {
        const params = new URLSearchParams();
        if (date) params.set('date', date);
        if (status) params.set('status', status);
        const url = `${host}/${endpoint}${params.size ? `?${params}` : ''}`;
        const result = await fetchJson(url, apiKey);
        const message = errorMessage(result.payload);
        const accessMessage = accessErrorMessage(result);
        const container = getFixtureArray(result.payload);
        if (result.status >= 200 && result.status < 300 && container && !message) {
          const payload = await filterFixtures(result.payload, sport);
          await FixtureCache.findOneAndUpdate(
            { cacheKey },
            {
              $set: {
                sport,
                date,
                status,
                payload,
                fetchedAt: new Date(),
                expiresAt: new Date(Date.now() + cacheLifetimeMs)
              }
            },
            { upsert: true, new: true, runValidators: true }
          );
          accessCircuits.delete(sport);
          return res.json(payload);
        }
        if (accessMessage) {
          accessCircuits.set(sport, {
            message: accessMessage,
            retryAt: Date.now() + accessCircuitCooldownMs
          });
          return fallback(
            res,
            cached,
            sport,
            `${accessMessage} Serving cached or sample fixtures; access retries paused for five minutes.`,
            date
          );
        }
        lastError = result.error || message || `Sports API returned HTTP ${result.status}.`;
      }
    }

    return fallback(res, cached, sport, `${lastError} Serving cached or sample fixtures.`, date);
  } catch (error) {
    return next(error);
  }
}

router.get('/', getFixtures);

router.post('/manual', async (req, res, next) => {
  const sport = String(req.body?.sport || '').trim().toLowerCase();
  const date = String(req.body?.date || '').trim();
  const fixtures = req.body?.fixtures;
  if (!sport || !date || !Array.isArray(fixtures)) {
    return res.status(400).json({ error: 'sport, date, and a fixtures array are required.' });
  }
  if (!apiHosts[sport]) {
    return res.status(400).json({ error: `Unsupported sport: ${sport}` });
  }

  try {
    const sourcePayload = {
      get: 'fixtures',
      parameters: { date },
      errors: {},
      results: fixtures.length,
      response: fixtures
    };
    const payload = await filterFixtures(sourcePayload, sport);
    const cacheKey = makeCacheKey(sport, date, '');
    await FixtureCache.findOneAndUpdate(
      { cacheKey },
      {
        $set: {
          sport,
          date,
          status: '',
          payload,
          fetchedAt: new Date(),
          expiresAt: new Date(Date.now() + cacheLifetimeMs)
        }
      },
      { upsert: true, new: true, runValidators: true }
    );
    return res.status(200).json({ ...payload, manual: true });
  } catch (error) {
    return next(error);
  }
});

export default router;
