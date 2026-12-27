import { Router } from 'express';
import { requireDatabase } from '../config/db.js';
import governanceGuard from '../middleware/governanceGuard.js';
import OperationalLedger from '../models/OperationalLedger.js';
import Transaction from '../models/Transaction.js';

const router = Router();
router.use(requireDatabase);

router.get('/', async (req, res, next) => {
  try {
    const entries = await OperationalLedger.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.json({ entries });
  } catch (error) {
    return next(error);
  }
});

router.get('/plays', async (req, res, next) => {
  try {
    const plays = await Transaction.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.json({ plays });
  } catch (error) {
    return next(error);
  }
});

function validatePlay(req, res, next) {
  const { fixtureId, sport, stake, odds, status = 'PENDING', lossTaxonomy = null } = req.body || {};
  const validNumber = (value) => value !== null
    && value !== ''
    && Number.isFinite(Number(value));
  if (!fixtureId || !sport || !validNumber(stake) || !validNumber(odds)) {
    return res.status(400).json({ error: 'fixtureId, sport, numeric stake, and numeric odds are required.' });
  }
  if (Number(stake) < 0 || Number(odds) < 1) {
    return res.status(400).json({ error: 'stake must be non-negative and odds must be at least 1.' });
  }
  if (!['PENDING', 'WON', 'LOST', 'VOID'].includes(status)) {
    return res.status(400).json({ error: 'status must be PENDING, WON, LOST, or VOID.' });
  }
  if (status === 'LOST' && !lossTaxonomy) {
    return res.status(400).json({ error: 'lossTaxonomy is required for LOST plays.' });
  }
  return next();
}

router.post('/plays', validatePlay, governanceGuard, async (req, res, next) => {
  const { fixtureId, sport, stake, odds, status = 'PENDING', lossTaxonomy = null } = req.body;
  try {
    const occupied = await Transaction.find({
      isoWeekKey: req.isoWeekKey,
      status: { $ne: 'VOID' }
    }).distinct('weeklySlot');
    const usedSlots = new Set(occupied.filter(Number.isInteger));
    let transaction;
    for (let slot = 1; slot <= req.weeklyPlayCap; slot += 1) {
      if (usedSlots.has(slot)) continue;
      try {
        [transaction] = await Transaction.create({
          fixtureId: String(fixtureId),
          sport: String(sport).toLowerCase(),
          stake: Number(stake),
          odds: Number(odds),
          status,
          isoWeekKey: req.isoWeekKey,
          weeklySlot: status === 'VOID' ? null : slot,
          details: req.body.details || {}
        });
        break;
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    if (!transaction) {
      return res.status(409).json({
        error: `Weekly play cap of ${req.weeklyPlayCap} reached for ${req.isoWeekKey}.`,
        isoWeekKey: req.isoWeekKey,
        weeklyPlayCap: req.weeklyPlayCap
      });
    }

    const entry = await OperationalLedger.create({
      transactionId: transaction._id,
      type: 'CAMPAIGN_PLAY',
      status,
      amount: Number(stake),
      lossTaxonomy,
      details: { fixtureId: String(fixtureId), sport: String(sport).toLowerCase() }
    });
    return res.status(201).json({ play: transaction, entry });
  } catch (error) {
    return next(error);
  }
});

export default router;
