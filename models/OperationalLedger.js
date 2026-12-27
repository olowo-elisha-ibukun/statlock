import mongoose from 'mongoose';

const operationalLedgerSchema = new mongoose.Schema({
  transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
  type: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ['PENDING', 'WON', 'LOST', 'VOID', 'INFO'],
    default: 'INFO'
  },
  amount: { type: Number, default: 0 },
  lossTaxonomy: { type: String, default: null, trim: true },
  details: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

operationalLedgerSchema.index({ status: 1, lossTaxonomy: 1 });

export default mongoose.models.OperationalLedger
  || mongoose.model('OperationalLedger', operationalLedgerSchema);
