import mongoose from 'mongoose';

const coreConfigSchema = new mongoose.Schema({
  key: { type: String, default: 'STATLOCK-CORE', unique: true, required: true },
  basePrincipal: { type: Number, default: 500000, min: 0 },
  weeklySizingUnit: { type: Number, default: 30000, min: 0 },
  weeklyPlayCap: { type: Number, default: 2, min: 0, max: 2 },
  targetOdds: { type: Number, default: 2.0, min: 1 },
  strategicRunwayWeeks: { type: Number, default: 10, min: 1 },
  minDqi: { type: Number, default: 0.8, min: 0, max: 1 },
  automaticFreezeLimit: { type: Number, default: 0.5, min: 0, max: 1 },
  kellyFractionMultiplier: { type: Number, default: 0.25, min: 0, max: 1 },
  systemStatus: {
    type: String,
    enum: ['ACTIVE', 'FREEZE', 'QUARANTINE'],
    default: 'ACTIVE'
  }
}, { timestamps: true });

export default mongoose.models.CoreConfig
  || mongoose.model('CoreConfig', coreConfigSchema);
