import mongoose from 'mongoose';

const transactionSchema = new mongoose.Schema({
  fixtureId: { type: String, required: true },
  sport: { type: String, required: true, lowercase: true },
  stake: { type: Number, required: true, min: 0 },
  odds: { type: Number, required: true, min: 1 },
  status: {
    type: String,
    enum: ['PENDING', 'WON', 'LOST', 'VOID'],
    default: 'PENDING'
  },
  isoWeekKey: { type: String, required: true },
  weeklySlot: { type: Number, default: null },
  details: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

transactionSchema.index(
  { isoWeekKey: 1, weeklySlot: 1 },
  {
    unique: true,
    partialFilterExpression: { weeklySlot: { $type: 'number' } }
  }
);

export default mongoose.models.Transaction
  || mongoose.model('Transaction', transactionSchema);
