import mongoose from 'mongoose';

const vaultSchema = new mongoose.Schema({
  name: { type: String, enum: ['Alpha', 'Beta', 'Gamma'], required: true, unique: true },
  allocationRatio: { type: Number, required: true, min: 0, max: 1 },
  balance: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['ACTIVE', 'FROZEN', 'CLOSED'], default: 'ACTIVE' }
}, { timestamps: true });

export default mongoose.models.Vault || mongoose.model('Vault', vaultSchema);
