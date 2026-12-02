// Backfill / sweep of fines for missed chamaa contributions.
// A chamaa SLOT owes one contribution per month, due by the 10th (Nairobi time).
// Missing slot-month => KES 500 fine (fineType 'chamaa_late', month/year = missed month).
const { Op } = require('sequelize');
const {
  Member, ChamaaCycle, ChamaaParticipant, ChamaaContribution, Deposit, Fine, sequelize,
} = require('../models');
const savingsSvc = require('./missedSavingsFines');

const FINE_AMOUNT = 500;
const BACKFILL_FROM = savingsSvc.BACKFILL_FROM; // May 2026
const windowEndDate = (month, year) => new Date(Date.UTC(year, month - 1, 10, 20, 59, 59)); // 23:59:59 Nairobi

let tableReady = false;
const ensureTable = async () => {
  if (tableReady) return;
  await sequelize.query(`CREATE TABLE IF NOT EXISTS chamaa_fine_runs (
    month INTEGER NOT NULL, year INTEGER NOT NULL,
    fines_created INTEGER NOT NULL DEFAULT 0,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (month, year))`);
  tableReady = true;
};
const claimMonth = async (month, year) => {
  const [rows] = await sequelize.query(
    `INSERT INTO chamaa_fine_runs (month, year) VALUES (:month, :year)
     ON CONFLICT DO NOTHING RETURNING month`, { replacements: { month, year } });
  return rows.length > 0;
};
const releaseMonth = (month, year) => sequelize.query(
  'DELETE FROM chamaa_fine_runs WHERE month=:month AND year=:year', { replacements: { month, year } });
const recordCount = (month, year, n) => sequelize.query(
  'UPDATE chamaa_fine_runs SET fines_created=:n WHERE month=:month AND year=:year',
  { replacements: { month, year, n } });
const processedMonths = async () => {
  await ensureTable();
  const [rows] = await sequelize.query('SELECT month, year, fines_created FROM chamaa_fine_runs ORDER BY year, month');
  return rows;
};

const slotTagRe = /missed chamaa deadline for slot #(\d+)\b/i;

// Slots that owe a contribution for (month, year) but did not pay it.
const findMissedSlots = async (month, year) => {
  const endDate = windowEndDate(month, year);

  const participants = await ChamaaParticipant.findAll({
    include: [{ model: ChamaaCycle, as: 'cycle', required: true }],
  });
  const eligible = participants.filter((p) => {
    const c = p.cycle;
    const started = c.startDate || c.createdAt;
    if (started && new Date(started) > endDate) return false;
    if (p.createdAt && new Date(p.createdAt) > endDate) return false;
    if (c.endDate && new Date(c.endDate) < endDate) return false;
    if (!c.isActive && !c.endDate) return false;
    return true;
  });
  if (!eligible.length) return [];

  const slotIds = eligible.map((p) => p.id);
  const memberIds = [...new Set(eligible.map((p) => p.memberId))];
  const members = await Member.findAll({ where: { id: { [Op.in]: memberIds }, isActive: true } });
  const memberById = new Map(members.map((m) => [m.id, m]));

  const nm = month === 12 ? 1 : month + 1, ny = month === 12 ? year + 1 : year;
  const contribs = await ChamaaContribution.findAll({
    where: {
      participantId: { [Op.in]: slotIds },
      [Op.or]: [{ month, year }, { month: nm, year: ny }],
    },
  });
  const paid = new Set();
  contribs.forEach((c) => {
    if (c.month === month && c.year === year && Number(c.amount) > 0) paid.add(c.participantId);
    // A LATE payment for M made through a deposit is stored under M+1 (already fined then)
    if (c.month === nm && c.year === ny && c.isLate && Number(c.amount) > 0) paid.add(c.participantId);
  });

  // Pending deposits that cover a slot, submitted by the window end
  const pendDeps = await Deposit.findAll({
    where: {
      memberId: { [Op.in]: memberIds }, depositStatus: 'pending_confirmation',
      chamaaMonth: month, chamaaYear: year, createdAt: { [Op.lte]: endDate },
    },
  });
  const pending = new Set();
  pendDeps.forEach((d) => (d.chamaaSlotIds || []).forEach((id) => pending.add(Number(id))));

  // Already fined for this slot and month
  const fines = await Fine.findAll({
    where: { memberId: { [Op.in]: memberIds }, fineType: 'chamaa_late', month, year, referenceId: null },
  });
  const fined = new Set();
  fines.forEach((f) => { const m = slotTagRe.exec(f.notes || ''); if (m) fined.add(Number(m[1])); });

  return eligible
    .filter((p) => memberById.has(p.memberId) && !paid.has(p.id) && !pending.has(p.id) && !fined.has(p.id))
    .map((p) => ({ slotId: p.id, position: p.position, cycle: p.cycle.name, member: memberById.get(p.memberId) }));
};

const createFineFor = (slot, month, year) => Fine.create({
  memberId: slot.member.id, fineType: 'chamaa_late', amount: FINE_AMOUNT, month, year,
  referenceId: null, isPaid: false,
  notes: `Missed chamaa deadline for slot #${slot.slotId} (${slot.cycle}) ${month}/${year} — due by 10th`,
});

const previewMissed = async (from = BACKFILL_FROM, now = new Date()) => {
  const done = new Set((await processedMonths()).map((r) => `${r.month}-${r.year}`));
  const months = [];
  for (const { month, year } of savingsSvc.listClosedMonths(from, now)) {
    const missed = await findMissedSlots(month, year);
    months.push({
      month, year, alreadyProcessed: done.has(`${month}-${year}`),
      count: missed.length, total: missed.length * FINE_AMOUNT,
      members: missed.map((s) => ({ id: s.slotId, name: `${s.member.firstName} ${s.member.lastName} — slot #${s.slotId}` })),
    });
  }
  return { fineAmount: FINE_AMOUNT, from, months };
};

const applyMonth = async (month, year) => {
  await ensureTable();
  if (!(await claimMonth(month, year))) return { month, year, skipped: true, created: 0 };
  try {
    const missed = await findMissedSlots(month, year);
    for (const s of missed) await createFineFor(s, month, year);
    await recordCount(month, year, missed.length);
    return { month, year, skipped: false, created: missed.length };
  } catch (e) { await releaseMonth(month, year); throw e; }
};

// Applies every closed month that has not been processed yet (run again after each 10th).
const applyMissed = async (from = BACKFILL_FROM, now = new Date()) => {
  const results = [];
  for (const { month, year } of savingsSvc.listClosedMonths(from, now)) results.push(await applyMonth(month, year));
  return { results, created: results.reduce((s, r) => s + r.created, 0) };
};

// Hourly sweep: only closed months later than the latest processed one.
// Idle until the admin has confirmed the first backfill.
const sweep = async (now = new Date()) => {
  const done = await processedMonths();
  if (!done.length) return { armed: false, created: 0 };
  const last = done[done.length - 1];
  const closed = savingsSvc.listClosedMonths(BACKFILL_FROM, now)
    .filter((c) => c.year * 12 + c.month > last.year * 12 + last.month);
  let created = 0;
  for (const c of closed) created += (await applyMonth(c.month, c.year)).created;
  return { armed: true, created };
};

// Deposit rejected: fine the listed slots at once if that month was already processed.
const fineSlotsIfDue = async (memberId, slotIds, month, year, now = new Date()) => {
  if (!month || !year || !savingsSvc.isWindowClosed(month, year, now)) return 0;
  const done = (await processedMonths()).some((r) => r.month === month && r.year === year);
  if (!done) return 0; // the sweep / backfill will pick it up
  const ids = new Set((slotIds || []).map(Number));
  const missed = (await findMissedSlots(month, year))
    .filter((s) => s.member.id === memberId && (ids.size === 0 || ids.has(s.slotId)));
  for (const s of missed) await createFineFor(s, month, year);
  return missed.length;
};

let timer = null;
const startScheduler = () => {
  if (timer) return;
  const run = async () => {
    try { const r = await sweep(); if (r.created) console.log(`[chamaa-fines] created ${r.created} fine(s)`); }
    catch (e) { console.error('[chamaa-fines] sweep failed:', e.message); }
  };
  setTimeout(run, 45 * 1000);
  timer = setInterval(run, 60 * 60 * 1000);
};

module.exports = { FINE_AMOUNT, findMissedSlots, previewMissed, applyMissed, processedMonths, sweep, fineSlotsIfDue, startScheduler };