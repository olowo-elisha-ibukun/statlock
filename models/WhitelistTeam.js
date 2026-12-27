import mongoose from 'mongoose';

const whitelistTeamSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, match: /^WHITELIST-\d{2}$/ },
  clubName: { type: String, required: true, trim: true },
  league: { type: String, required: true, trim: true },
  country: { type: String, required: true, trim: true },
  tier: { type: Number, required: true, min: 1 },
  sportType: { type: String, default: 'football', lowercase: true, trim: true },
  apiTeamId: { type: Number, default: null },
  aliases: { type: [String], default: [] },
  nextFixture: { type: Date, default: null },
  isLive: { type: Boolean, default: false }
}, { timestamps: true });

export default mongoose.models.WhitelistTeam
  || mongoose.model('WhitelistTeam', whitelistTeamSchema);
