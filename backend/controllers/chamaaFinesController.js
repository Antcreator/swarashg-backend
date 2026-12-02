const svc = require('../services/missedChamaaFines')
const previewMissedChamaaFines = async (_req, res) => {
  try { return res.json(await svc.previewMissed()); }
  catch (e) { console.error('Chamaa preview error:', e); return res.status(500).json({ message: 'Failed to preview missed chamaa contributions' }); }
};

const applyMissedChamaaFines = async (_req, res) => {
  try {
    const r = await svc.applyMissed();
    return res.json({ message: `Created ${r.created} chamaa fine(s)`, ...r });
  } catch (e) { console.error('Chamaa apply error:', e); return res.status(500).json({ message: 'Failed to apply chamaa fines' }); }
};

module.exports = { previewMissedChamaaFines, applyMissedChamaaFines };