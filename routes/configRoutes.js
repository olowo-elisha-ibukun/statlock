import { Router } from 'express';
import { requireDatabase } from '../config/db.js';
import CoreConfig from '../models/CoreConfig.js';
import Vault from '../models/Vault.js';

const router = Router();
router.use(requireDatabase);

router.get('/', async (req, res, next) => {
  try {
    const [config, vaults] = await Promise.all([
      CoreConfig.findOne({ key: 'STATLOCK-CORE' }).lean(),
      Vault.find().sort({ name: 1 }).lean()
    ]);
    return res.json({ config, vaults });
  } catch (error) {
    return next(error);
  }
});

router.patch('/', async (req, res, next) => {
  const allowedFields = [
    'basePrincipal',
    'weeklySizingUnit',
    'weeklyPlayCap',
    'targetOdds',
    'strategicRunwayWeeks',
    'minDqi',
    'automaticFreezeLimit',
    'kellyFractionMultiplier',
    'systemStatus'
  ];
  const updates = Object.fromEntries(
    Object.entries(req.body || {}).filter(([field]) => allowedFields.includes(field))
  );

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'Provide at least one supported configuration field.' });
  }

  try {
    const config = await CoreConfig.findOneAndUpdate(
      { key: 'STATLOCK-CORE' },
      { $set: updates },
      { new: true, runValidators: true, upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ config });
  } catch (error) {
    return next(error);
  }
});

export default router;
