// Missed-savings fines.
// Rule: savings for month M must be paid between the 11th of M-1 and the 10th of M
// (Nairobi time). There is NO late payment. A member with no savings for M once the
// window has closed is fined KES 500 immediately (fineType 'savings_late', month/year = M).
const { Op } = require('sequelize');
const { Member, Savings, Fine, Deposit, sequelize } = require('../models');

const FINE_AMOUNT = 500;
const BACKFILL_FROM = { month: 5, year: 2026 }; // first month to be fined

// ── Nairobi date helpers ─────────────────────────────────────────
const nairobiParts = (date = new Date()) => {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(date)).reduce((a, x) => (a[x.type] = x.value, a), {});
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day) };
};
const ymd = (y, m, d) => y * 10000 + m * 100 + d;
const partsYmd = (p) => ymd(p.year, p.month, p.day);

const windowOf = (month, year) => {
  const pm = month === 1 ? 12 : month - 1;
  const py = month === 1 ? year - 1 : year;
  return { start: ymd(py, pm, 11), end: ymd(year, month, 10) };
};
const isWindowOpen = (month, year, now = new Date()) => {
  const t = partsYmd(nairobiParts(now)); const w = windowOf(month, year);
  return t >= w.start && t <= w.end;
};
const isWindowClosed = (month, year, now = new Date()) =>
  partsYmd(nairobiParts(now)) > windowOf(month, year).end;
const getOpenMonth = (now = new Date()) => {
  const p = nairobiParts(now);
  if (p.day < 11) return { month: p.month, year: p.year };
  return p.month === 12 ? { month: 1, year: p.year + 1 } : { month: p.month + 1, year: p.year };
};
const listClosedMonths = (from = BACKFILL_FROM, now = new Date()) => {
  const out = []; let m = from.month, y = from.year;
  while (isWindowClosed(m, y, now)) { out.push({ month: m, year: y }); m === 12 ? (m = 1, y++) : m++; }
  return out;
};
const windowEndDate = (month, year) => new Date(Date.UTC(year, month - 1, 10, 20, 59, 59)); // 23:59:59 Nairobi

// ── Run-tracking table (idempotency; never resurrect deleted fines) ──
let tableReady = false;
const ensureTable = async () => {
  if (tableReady) return;
  await sequelize.query(`CREATE TABLE IF NOT EXISTS savings_fine_runs (
    month INTEGER NOT NULL, year INTEGER NOT NULL,
    fines_created INTEGER NOT NULL DEFAULT 0,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (month, year))`);
  tableReady = true;
};
const claimMonth = async (month, year) => {
  const [rows] = await sequelize.query(
    `INSERT INTO savings_fine_runs (month, year) VALUES (:month, :year)
     ON CONFLICT DO NOTHING RETURNING month`, { replacements: { month, year } });
  return rows.length > 0;
};
const releaseMonth = (month, year) => sequelize.query(
  'DELETE FROM savings_fine_runs WHERE month=:month AND year=:year', { replacements: { month, year } });
const recordCount = (month, year, n) => sequelize.query(
  'UPDATE savings_fine_runs SET fines_created=:n WHERE month=:month AND year=:year',
  { replacements: { month, year, n } });
const processedMonths = async () => {
  await ensureTable();
  const [rows] = await sequelize.query('SELECT month, year, fines_created, processed_at FROM savings_fine_runs ORDER BY year, month');
  return rows;
};

// ── Core: who missed month M? ────────────────────────────────────
const findMissedMembers = async (month, year) => {
  const endDate = windowEndDate(month, year);
  const members = await Member.findAll({ where: { isActive: true } });
  const eligible = members.filter((m) => {
    const joined = m.dateJoined || m.createdAt;
    return !joined || new Date(joined) <= endDate;
  });
  if (!eligible.length) return [];
  const ids = eligible.map((m) => m.id);

  const rows = await Savings.findAll({ where: { memberId: { [Op.in]: ids }, month, year, isPaid: true } });
  const paid = new Set(rows
    .filter((s) => Number(s.amount) > 0 && !/AGM fee/i.test(s.notes || ''))
    .map((s) => s.memberId));

  // Pending deposits containing savings for M that were submitted by the window end
  const pend = await Deposit.findAll({
    where: {
      memberId: { [Op.in]: ids }, depositStatus: 'pending_confirmation',
      savingsMonth: month, savingsYear: year, savingsAmount: { [Op.gt]: 0 },
      createdAt: { [Op.lte]: endDate },
    },
  });
  const pending = new Set(pend.map((d) => d.memberId));

  // Already fined (new style month=M, or old style pushed to M+1)
  const nm = month === 12 ? 1 : month + 1, ny = month === 12 ? year + 1 : year;
  const fines = await Fine.findAll({
    where: {
      memberId: { [Op.in]: ids }, fineType: 'savings_late',
      [Op.or]: [
        { month, year, referenceId: null },
        { month: nm, year: ny, referenceId: { [Op.ne]: null } },
      ],
    },
  });
  const fined = new Set(fines.map((f) => f.memberId));

  return eligible.filter((m) => !paid.has(m.id) && !pending.has(m.id) && !fined.has(m.id));
};

const createFineFor = (memberId, month, year, extra = '') => Fine.create({
  memberId, fineType: 'savings_late', amount: FINE_AMOUNT, month, year,
  referenceId: null, isPaid: false,
  notes: `Missed savings deadline for ${month}/${year} (due by 10th)${extra}`,
});

// ── Preview / apply ──────────────────────────────────────────────
const previewMissed = async (from = BACKFILL_FROM, now = new Date()) => {
  await ensureTable();
  const done = new Set((await processedMonths()).map((r) => `${r.month}-${r.year}`));
  const months = [];
  for (const { month, year } of listClosedMonths(from, now)) {
    const missed = await findMissedMembers(month, year);
    months.push({
      month, year, alreadyProcessed: done.has(`${month}-${year}`),
      count: missed.length, total: missed.length * FINE_AMOUNT,
      members: missed.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}` })),
    });
  }
  return { fineAmount: FINE_AMOUNT, from, months };
};

const applyMonth = async (month, year) => {
  await ensureTable();
  if (!(await claimMonth(month, year))) return { month, year, skipped: true, created: 0 };
  try {
    const missed = await findMissedMembers(month, year);
    for (const m of missed) await createFineFor(m.id, month, year);
    await recordCount(month, year, missed.length);
    return { month, year, skipped: false, created: missed.length };
  } catch (e) { await releaseMonth(month, year); throw e; }
};

const applyMissed = async (from = BACKFILL_FROM, now = new Date()) => {
  const results = [];
  for (const { month, year } of listClosedMonths(from, now)) results.push(await applyMonth(month, year));
  return { results, created: results.reduce((s, r) => s + r.created, 0) };
};

// Scheduler sweep: only closed months later than the latest processed one.
const sweep = async (now = new Date()) => {
  const done = await processedMonths();
  if (!done.length) return { armed: false, created: 0 };
  const last = done[done.length - 1];
  const closed = listClosedMonths(BACKFILL_FROM, now)
    .filter((c) => c.year * 12 + c.month > last.year * 12 + last.month);
  let created = 0;
  for (const c of closed) created += (await applyMonth(c.month, c.year)).created;
  return { armed: true, created };
};

// Called when a deposit is rejected: fine at once if M was already processed.
const fineIfDue = async (memberId, month, year, now = new Date()) => {
  if (!month || !year || !isWindowClosed(month, year, now)) return false;
  await ensureTable();
  const done = (await processedMonths()).some((r) => r.month === month && r.year === year);
  if (!done) return false; // the sweep will pick it up
  const missed = await findMissedMembers(month, year);
  if (!missed.some((m) => m.id === memberId)) return false;
  await createFineFor(memberId, month, year, ' — deposit rejected');
  return true;
};

let timer = null;
const startScheduler = () => {
  if (timer) return;
  const run = async () => {
    try { const r = await sweep(); if (r.created) console.log(`[savings-fines] created ${r.created} fine(s)`); }
    catch (e) { console.error('[savings-fines] sweep failed:', e.message); }
  };
  setTimeout(run, 30 * 1000);
  timer = setInterval(run, 60 * 60 * 1000);
};

module.exports = {
  FINE_AMOUNT, BACKFILL_FROM, nairobiParts, windowOf, isWindowOpen, isWindowClosed,
  getOpenMonth, listClosedMonths, findMissedMembers, previewMissed, applyMissed,
  sweep, fineIfDue, startScheduler, processedMonths,
};