import mongoose from 'mongoose';

const fixtureCacheSchema = new mongoose.Schema({
  cacheKey: { type: String, required: true, unique: true },
  sport: { type: String, required: true, lowercase: true },
  date: { type: String, default: '' },
  status: { type: String, default: '' },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  fetchedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
}, { timestamps: true });

fixtureCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.FixtureCache
  || mongoose.model('FixtureCache', fixtureCacheSchema);
