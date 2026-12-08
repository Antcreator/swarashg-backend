const svc = require('../services/yearEnd');

const preview = async (_req, res) => {
  try { return res.json(await svc.previewClose()); }
  catch (e) { console.error('Year-end preview error:', e); return res.status(500).json({ message: 'Failed to preview year end' }); }
};

const close = async (req, res) => {
  try {
    if (req.body?.confirm !== 'CLOSE YEAR') return res.status(400).json({ message: 'Type CLOSE YEAR to confirm' });
    const r = await svc.closeYear({ userId: req.user?.id });
    return res.status(201).json({ message: `${r.label} closed and archived`, ...r });
  } catch (e) {
    console.error('Year-end close error:', e);
    return res.status(e.status || 500).json({ message: e.status ? e.message : 'Failed to close the year. Nothing was changed.' });
  }
};

const zeroChamaa = async (req, res) => {
  try {
    if (req.body?.confirm !== 'ZERO CHAMAA') return res.status(400).json({ message: 'Type ZERO CHAMAA to confirm' });
    const r = await svc.zeroChamaa({ userId: req.user?.id });
    return res.json({ message: `Chamaa zeroed: ${r.removed.chamaaContributions || 0} contributions and ${r.removed.chamaaFines || 0} fines archived and removed`, ...r });
  } catch (e) { console.error('Zero chamaa error:', e); return res.status(500).json({ message: 'Failed to zero chamaa. Nothing was changed.' }); }
};

const list = async (_req, res) => {
  try { return res.json({ archives: await svc.listArchives() }); }
  catch (e) { console.error('List archives error:', e); return res.status(500).json({ message: 'Failed to load archives' }); }
};

const getOne = async (req, res) => {
  try {
    const a = await svc.getArchive(Number(req.params.id));
    if (!a) return res.status(404).json({ message: 'Archive not found' });
    return res.json(a);
  } catch (e) { console.error('Get archive error:', e); return res.status(500).json({ message: 'Failed to load archive' }); }
};

module.exports = { zeroChamaa, preview, close, list, getOne };