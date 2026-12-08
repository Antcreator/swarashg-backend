const express = require('express');
const router  = express.Router();
const { authenticateToken, requireAdmin, requireAdminOnly } = require('../middleware/auth');
const c = require('../controllers/yearEndController');

router.use(authenticateToken);
router.get('/archives',     requireAdmin,     c.list);
router.get('/archives/:id', requireAdmin,     c.getOne);
router.get('/preview',      requireAdminOnly, c.preview);
router.post('/zero-chamaa',  requireAdminOnly, c.zeroChamaa);
router.post('/close',       requireAdminOnly, c.close);

module.exports = router;