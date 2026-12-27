import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import fixtureRoutes from '../routes/fixtureRoutes.js';
import FixtureCache from '../models/FixtureCache.js';
import WhitelistTeam from '../models/WhitelistTeam.js';

const nativeFetch = globalThis.fetch.bind(globalThis);
const previousReadyState = mongoose.connection.readyState;
const previousFindOne = FixtureCache.findOne;
const previousTeamFind = WhitelistTeam.find;
const previousFetch = globalThis.fetch;
const previousKeys = {
  vite: process.env.VITE_SPORTS_API_KEY,
  api: process.env.APISPORTS_KEY,
  apiSports: process.env.API_SPORTS_KEY
};
const whitelistClubs = [
  'Arsenal', 'Manchester City', 'Manchester United', 'Liverpool', 'Chelsea',
  'Tottenham Hotspur', 'Newcastle United', 'Aston Villa', 'Real Madrid', 'Barcelona',
  'Atletico Madrid', 'Sevilla', 'Girona', 'Bayern Munich', 'Borussia Dortmund',
  'Bayer Leverkusen', 'RB Leipzig', 'Eintracht Frankfurt', 'Paris Saint-Germain',
  'Marseille', 'Monaco', 'Lyon', 'Inter Milan', 'AC Milan', 'Juventus', 'Napoli',
  'Roma', 'Atalanta', 'Benfica', 'Porto'
];

let server;
let cachedEntry = null;
let upstreamCalls = 0;

mongoose.connection.readyState = 1;
FixtureCache.findOne = () => ({ lean: async () => cachedEntry });
WhitelistTeam.find = () => ({
  select: () => ({
    lean: async () => whitelistClubs.map((clubName) => ({
      clubName,
      aliases: [],
      apiTeamId: null
    }))
  })
});
process.env.VITE_SPORTS_API_KEY = 'fixture-test-key';
process.env.APISPORTS_KEY = '';
process.env.API_SPORTS_KEY = '';
globalThis.fetch = async () => {
  upstreamCalls += 1;
  return new Response(JSON.stringify({ errors: { access: 'Access denied in test.' } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
};

const app = express();
app.use('/api/fixtures', fixtureRoutes);
server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/api/fixtures`;

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  mongoose.connection.readyState = previousReadyState;
  FixtureCache.findOne = previousFindOne;
  WhitelistTeam.find = previousTeamFind;
  globalThis.fetch = previousFetch;
  if (previousKeys.vite === undefined) delete process.env.VITE_SPORTS_API_KEY;
  else process.env.VITE_SPORTS_API_KEY = previousKeys.vite;
  if (previousKeys.api === undefined) delete process.env.APISPORTS_KEY;
  else process.env.APISPORTS_KEY = previousKeys.api;
  if (previousKeys.apiSports === undefined) delete process.env.API_SPORTS_KEY;
  else process.env.API_SPORTS_KEY = previousKeys.apiSports;
});

test('serves all date-aligned sample fixtures and pauses retries for API access errors', async () => {
  const sampleResponse = await nativeFetch(`${baseUrl}?sport=football&date=2030-04-05`);
  const samplePayload = await sampleResponse.json();
  const leagueNames = new Set(samplePayload.response.map((fixture) => fixture.league.name));

  assert.equal(sampleResponse.status, 200);
  assert.equal(samplePayload.results, 16);
  assert.equal(samplePayload.response.length, 16);
  assert.equal(leagueNames.size, 6);
  assert.ok(samplePayload.response.every((fixture) => (
    fixture.fixture.date.startsWith('2030-04-05')
    && fixture.fixture.status.short === 'NS'
    && fixture.goals
    && fixture.odds.home
    && fixture.odds.draw
    && fixture.odds.away
  )));
  assert.equal(samplePayload.sampleFallback, true);
  assert.equal(samplePayload.stale, true);
  assert.match(samplePayload.warning, /Access denied in test/);

  const circuitPayload = await (await nativeFetch(`${baseUrl}?sport=football&date=2030-04-06`)).json();
  assert.equal(circuitPayload.sampleFallback, true);
  assert.equal(upstreamCalls, 1);
});

test('serves a cached response as stale ahead of sample fixtures', async () => {
  cachedEntry = {
    payload: {
      get: 'fixtures',
      parameters: { date: '2030-04-07' },
      errors: {},
      results: 1,
      response: [{
        fixture: {
          id: 9001,
          date: '2030-04-07T12:00:00+00:00',
          timestamp: 1901793600,
          status: { long: 'Not Started', short: 'NS' }
        },
        league: { name: 'Premier League', country: 'England' },
        teams: { home: { name: 'Arsenal' }, away: { name: 'Chelsea' } },
        goals: { home: 0, away: 0 },
        odds: { home: 1.8, draw: 3.6, away: 4.2 }
      }]
    },
    fetchedAt: new Date(Date.now() - 2 * 60 * 60 * 1000)
  };

  const response = await nativeFetch(`${baseUrl}?sport=football&date=2030-04-07`);
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.response[0].fixture.id, 9001);
  assert.equal(payload.stale, true);
  assert.equal(payload.sampleFallback, undefined);
  assert.equal(upstreamCalls, 1);
});
