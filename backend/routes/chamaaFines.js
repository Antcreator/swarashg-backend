const express = require('express');
const router  = express.Router();
const { authenticateToken, requireAdminOnly } = require('../middleware/auth');
const c = require('../controllers/chamaaFinesController');

router.use(authenticateToken);
router.get('/missed/preview', requireAdminOnly, c.previewMissedChamaaFines);
router.post('/missed/apply',  requireAdminOnly, c.applyMissedChamaaFines);

module.exports = router;