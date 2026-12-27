import { Router } from 'express';
import { requireDatabase } from '../config/db.js';
import WhitelistTeam from '../models/WhitelistTeam.js';

const router = Router();
router.use(requireDatabase);

router.get('/', async (req, res, next) => {
  try {
    const filter = {};
    for (const field of ['country', 'league', 'sportType', 'tier', 'isLive']) {
      if (req.query[field] !== undefined) filter[field] = req.query[field];
    }
    const teams = await WhitelistTeam.find(filter).sort({ code: 1 }).lean();
    return res.json({ teams });
  } catch (error) {
    return next(error);
  }
});

router.get('/:code', async (req, res, next) => {
  try {
    const team = await WhitelistTeam.findOne({ code: req.params.code }).lean();
    if (!team) return res.status(404).json({ error: 'Whitelist team not found.' });
    return res.json(team);
  } catch (error) {
    return next(error);
  }
});

export default router;
