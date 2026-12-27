import CoreConfig from '../models/CoreConfig.js';
import OperationalLedger from '../models/OperationalLedger.js';
import Transaction from '../models/Transaction.js';

function getIsoWeekKey(date) {
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utcDate - yearStart) / 86400000) + 1) / 7);
  return `${utcDate.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export default async function governanceGuard(req, res, next) {
  try {
    const config = await CoreConfig.findOne({ key: 'STATLOCK-CORE' })
      .select('systemStatus weeklyPlayCap')
      .lean();

    if (['FREEZE', 'QUARANTINE'].includes(config?.systemStatus)) {
      return res.status(409).json({
        error: `Campaign entries are blocked while system status is ${config.systemStatus}.`
      });
    }

    const incompleteLoss = await OperationalLedger.exists({
      status: 'LOST',
      $or: [{ lossTaxonomy: null }, { lossTaxonomy: '' }]
    });
    if (incompleteLoss) {
      return res.status(409).json({
        error: 'Campaign entries are blocked until every LOST ledger row has a lossTaxonomy.'
      });
    }

    const isoWeekKey = getIsoWeekKey(new Date());
    const cap = Math.min(2, config?.weeklyPlayCap ?? 2);
    if (req.body?.status !== 'VOID') {
      const playCount = await Transaction.countDocuments({
        isoWeekKey,
        status: { $ne: 'VOID' }
      });
      if (playCount >= cap) {
        return res.status(409).json({
          error: `Weekly play cap of ${cap} reached for ${isoWeekKey}.`,
          isoWeekKey,
          weeklyPlayCap: cap
        });
      }
    }

    req.isoWeekKey = isoWeekKey;
    req.weeklyPlayCap = cap;
    return next();
  } catch (error) {
    return next(error);
  }
}
