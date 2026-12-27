import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB, logMongoConnectionError, logMongoUriSource } from '../config/db.js';
import CoreConfig from '../models/CoreConfig.js';
import Vault from '../models/Vault.js';
import WhitelistTeam from '../models/WhitelistTeam.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const inheritedMongoUri = process.env.MONGODB_URI;
const dotenvConfig = dotenv.config({ path: path.resolve(__dirname, '..', '.env') });
logMongoUriSource(inheritedMongoUri, dotenvConfig.parsed?.MONGODB_URI);

const clubs = [
  ['Arsenal', 'Premier League', 'England', 1, ['Arsenal FC']],
  ['Manchester City', 'Premier League', 'England', 1, ['Man City', 'Manchester City FC']],
  ['Manchester United', 'Premier League', 'England', 1, ['Man United', 'Man Utd', 'Manchester United FC']],
  ['Liverpool', 'Premier League', 'England', 1, ['Liverpool FC']],
  ['Chelsea', 'Premier League', 'England', 1, ['Chelsea FC']],
  ['Tottenham Hotspur', 'Premier League', 'England', 1, ['Tottenham', 'Spurs']],
  ['Newcastle United', 'Premier League', 'England', 1, ['Newcastle']],
  ['Aston Villa', 'Premier League', 'England', 1, ['Villa']],
  ['Real Madrid', 'La Liga', 'Spain', 1, ['Real Madrid CF']],
  ['Barcelona', 'La Liga', 'Spain', 1, ['FC Barcelona', 'Barca']],
  ['Atletico Madrid', 'La Liga', 'Spain', 1, ['Atlético Madrid', 'Atletico de Madrid']],
  ['Sevilla', 'La Liga', 'Spain', 1, ['Sevilla FC']],
  ['Girona', 'La Liga', 'Spain', 1, ['Girona FC']],
  ['Bayern Munich', 'Bundesliga', 'Germany', 1, ['Bayern', 'FC Bayern Munich']],
  ['Borussia Dortmund', 'Bundesliga', 'Germany', 1, ['Dortmund', 'BVB']],
  ['Bayer Leverkusen', 'Bundesliga', 'Germany', 1, ['Leverkusen']],
  ['RB Leipzig', 'Bundesliga', 'Germany', 1, ['Leipzig']],
  ['Eintracht Frankfurt', 'Bundesliga', 'Germany', 1, ['Frankfurt']],
  ['Paris Saint-Germain', 'Ligue 1', 'France', 1, ['PSG', 'Paris SG']],
  ['Marseille', 'Ligue 1', 'France', 1, ['Olympique de Marseille']],
  ['Monaco', 'Ligue 1', 'France', 1, ['AS Monaco']],
  ['Lyon', 'Ligue 1', 'France', 1, ['Olympique Lyonnais']],
  ['Inter Milan', 'Serie A', 'Italy', 1, ['Inter', 'Internazionale']],
  ['AC Milan', 'Serie A', 'Italy', 1, ['Milan']],
  ['Juventus', 'Serie A', 'Italy', 1, ['Juventus FC']],
  ['Napoli', 'Serie A', 'Italy', 1, ['SSC Napoli']],
  ['Roma', 'Serie A', 'Italy', 1, ['AS Roma']],
  ['Atalanta', 'Serie A', 'Italy', 1, ['Atalanta BC']],
  ['Benfica', 'Primeira Liga', 'Portugal', 1, ['SL Benfica']],
  ['Porto', 'Primeira Liga', 'Portugal', 1, ['FC Porto']]
];

async function seed() {
  try {
    await connectDB();
    await CoreConfig.updateOne(
      { key: 'STATLOCK-CORE' },
      { $setOnInsert: { key: 'STATLOCK-CORE' } },
      { upsert: true, setDefaultsOnInsert: true }
    );

    for (const [name, allocationRatio] of [
      ['Alpha', 0.40],
      ['Beta', 0.45],
      ['Gamma', 0.15]
    ]) {
      await Vault.updateOne(
        { name },
        { $setOnInsert: { name, allocationRatio, balance: 0, status: 'ACTIVE' } },
        { upsert: true, setDefaultsOnInsert: true }
      );
    }

    for (const [index, [clubName, league, country, tier, aliases]] of clubs.entries()) {
      const code = `WHITELIST-${String(index + 1).padStart(2, '0')}`;
      await WhitelistTeam.updateOne(
        { code },
        {
          $setOnInsert: {
            code,
            clubName,
            league,
            country,
            tier,
            sportType: 'football',
            apiTeamId: null,
            aliases,
            nextFixture: null,
            isLive: false
          }
        },
        { upsert: true, setDefaultsOnInsert: true }
      );
    }

    console.log(`StatLock seed complete: 1 CoreConfig, 3 Vaults, ${clubs.length} whitelist clubs.`);
  } finally {
    await mongoose.disconnect();
  }
}

seed().catch((error) => {
  logMongoConnectionError(error, 'StatLock seed failed');
  process.exitCode = 1;
});
