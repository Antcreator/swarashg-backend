// Year-end reset: the financial year runs 1 Dec → 30 Nov.
// "Close year" first ARCHIVES everything belonging to the finished year (read-only copy in
// year_archives), then ZEROES the live figures. Seed capital is never touched.
const { Op } = require('sequelize');
const models = require('../models');
const {
  sequelize, Member, Savings, Fine, Loan, LoanPayment, LoanGuarantor, Deposit,
  AgmFee, Statutory, Investment, SeedCapital,
} = models;
const ChamaaContribution = models.ChamaaContribution || null;
const ChamaaParticipant  = models.ChamaaParticipant || null;
const ChamaaCycle        = models.ChamaaCycle || null;
const GuarantorPayment = models.GuarantorPayment || null;

const nairobiParts = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day) };
};

// The year that can be closed now = the one that ended on the last 30 November.
const closableYear = (now = new Date()) => {
  const p = nairobiParts(now);
  const endYear = p.month === 12 ? p.year : p.year - 1;
  return { endYear, key: `FY${endYear}`, label: `1 Dec ${endYear - 1} – 30 Nov ${endYear}`,
    cutoffEnd: new Date(Date.UTC(endYear, 10, 30, 20, 59, 59)) };
};

let tablePromise = null; // one shared promise: parallel requests must not run CREATE TABLE at the same time
const ensureTable = () => (tablePromise = tablePromise || ensureTableInner().catch((e) => { tablePromise = null; throw e; }));
const ensureTableInner = async () => {
  await sequelize.query(`CREATE TABLE IF NOT EXISTS year_archives (
    id SERIAL PRIMARY KEY, fy_key TEXT UNIQUE NOT NULL, label TEXT NOT NULL, end_year INTEGER NOT NULL,
    closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), closed_by INTEGER,
    summary JSONB NOT NULL, data JSONB NOT NULL)`);
};

// Row selectors (rows that belong to the closing year or earlier)
const savingsWhere = (Y) => ({ [Op.or]: [
  { amount: { [Op.lt]: 0 } },                                 // deductions (AGM fee, loan-from-savings…)
  { year: { [Op.lt]: Y } },
  { year: Y, month: { [Op.lte]: 11 } },
] });
const fineWhere = (Y) => ({ [Op.or]: [
  { year: { [Op.lt]: Y } },
  { year: Y, month: { [Op.lte]: 11 } },
  { year: null }, { month: null },
] });
// chamaa contributions up to the closing year's November (the December window onward belongs to the new year)
const chamaaWhere = (Y) => ({ [Op.or]: [ { year: { [Op.lt]: Y } }, { year: Y, month: { [Op.lte]: 11 } } ] });
const yearWhere = (Y) => ({ year: { [Op.lte]: Y } });

const plain = (rows) => rows.map((r) => (r.toJSON ? r.toJSON() : r));

const collect = async (Y, t) => {
  const savings = plain(await Savings.findAll({ where: savingsWhere(Y), transaction: t }));
  const fines   = plain(await Fine.findAll({ where: fineWhere(Y), transaction: t }));
  const loans   = plain(await Loan.findAll({ transaction: t }));
  const loanIds = loans.map((l) => l.id);
  const loanPayments = loanIds.length ? plain(await LoanPayment.findAll({ where: { loanId: { [Op.in]: loanIds } }, transaction: t })) : [];
  const loanGuarantors = loanIds.length ? plain(await LoanGuarantor.findAll({ where: { loanId: { [Op.in]: loanIds } }, transaction: t })) : [];
  const guarantorPayments = GuarantorPayment && loanIds.length
    ? plain(await GuarantorPayment.findAll({ where: { loanId: { [Op.in]: loanIds } }, transaction: t })) : [];
  const agmFees    = plain(await AgmFee.findAll({ where: yearWhere(Y), transaction: t }));
  const statutory  = plain(await Statutory.findAll({ where: yearWhere(Y), transaction: t }));
  const investments = plain(await Investment.findAll({ where: yearWhere(Y), transaction: t }));
  const chamaaContributions = ChamaaContribution ? plain(await ChamaaContribution.findAll({ where: chamaaWhere(Y), transaction: t })) : [];
  const chamaaParticipants  = ChamaaParticipant ? plain(await ChamaaParticipant.findAll({ transaction: t })) : [];
  const chamaaCycles        = ChamaaCycle ? plain(await ChamaaCycle.findAll({ transaction: t })) : [];
  return { savings, fines, chamaaContributions, chamaaParticipants, chamaaCycles, loans, loanPayments, loanGuarantors, guarantorPayments, agmFees, statutory, investments };
};

const buildSummary = async (d, info, t) => {
  const seed = Math.round(Number(await SeedCapital.sum('amount', { transaction: t })) || 0);
  const savingsTotal = Math.round(d.savings.filter((s) => s.isPaid).reduce((a, s) => a + Number(s.amount), 0));
  const unpaidFines = d.fines.filter((f) => !f.isPaid);
  const openLoans = d.loans.filter((l) => l.approvalStatus === 'approved' && ['active', 'arrears', 'default'].includes(l.status));
  const pendingLoans = d.loans.filter((l) => l.approvalStatus === 'pending');
  return {
    label: info.label, endYear: info.endYear,
    counts: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.length])),
    savingsBalance: savingsTotal,
    chamaaTotal: Math.round(d.chamaaContributions.reduce((a, c) => a + Number(c.amount || 0), 0)),
    finesTotal: Math.round(d.fines.reduce((a, f) => a + Number(f.amount || 0), 0)),
    unpaidFines: { count: unpaidFines.length, total: Math.round(unpaidFines.reduce((a, f) => a + Number(f.amount || 0), 0)) },
    openLoans: { count: openLoans.length, balance: Math.round(openLoans.reduce((a, l) => a + Number(l.remainingBalance || 0), 0)) },
    pendingLoans: pendingLoans.length,
    seedCapitalKept: seed,
  };
};

const previewClose = async (now = new Date()) => {
  await ensureTable();
  const info = closableYear(now);
  const [already] = await sequelize.query('SELECT id FROM year_archives WHERE fy_key=:k', { replacements: { k: info.key } });
  const d = await collect(info.endYear);
  return { ...info, cutoffEnd: undefined, alreadyClosed: already.length > 0, summary: await buildSummary(d, info), chamaaLeft: await chamaaPreview(now) };
};

const closeYear = async ({ userId = null, now = new Date() } = {}) => {
  await ensureTable();
  const info = closableYear(now);
  return sequelize.transaction(async (t) => {
    const [exist] = await sequelize.query('SELECT id FROM year_archives WHERE fy_key=:k', { replacements: { k: info.key }, transaction: t });
    if (exist.length) { const e = new Error(`${info.label} has already been closed`); e.status = 409; throw e; }

    const d = await collect(info.endYear, t);
    const summary = await buildSummary(d, info, t);
    // 1) archive first (inside the same transaction — if anything below fails, nothing is lost or half-done)
    await sequelize.query(
      `INSERT INTO year_archives (fy_key, label, end_year, closed_by, summary, data)
       VALUES (:k, :label, :y, :by, :summary::jsonb, :data::jsonb)`,
      { replacements: { k: info.key, label: info.label, y: info.endYear, by: userId,
          summary: JSON.stringify(summary), data: JSON.stringify(d) }, transaction: t });

    // 2) zero the live figures
    const Y = info.endYear;
    const del = {};
    const loanIds = d.loans.map((l) => l.id);
    if (loanIds.length) {
      await Deposit.update({ loanId: null }, { where: { loanId: { [Op.in]: loanIds } }, transaction: t }); // keep deposit history
      if (GuarantorPayment) del.guarantorPayments = await GuarantorPayment.destroy({ where: { loanId: { [Op.in]: loanIds } }, transaction: t });
      del.loanPayments = await LoanPayment.destroy({ where: { loanId: { [Op.in]: loanIds } }, transaction: t });
      del.loanGuarantors = await LoanGuarantor.destroy({ where: { loanId: { [Op.in]: loanIds } }, transaction: t });
      del.loans = await Loan.destroy({ where: { id: { [Op.in]: loanIds } }, transaction: t });
    }
    del.savings = await Savings.destroy({ where: savingsWhere(Y), transaction: t });
    del.fines = await Fine.destroy({ where: fineWhere(Y), transaction: t });
    if (ChamaaContribution) del.chamaaContributions = await ChamaaContribution.destroy({ where: chamaaWhere(Y), transaction: t });
    del.agmFees = await AgmFee.destroy({ where: yearWhere(Y), transaction: t });
    del.statutory = await Statutory.destroy({ where: yearWhere(Y), transaction: t });
    del.investments = await Investment.destroy({ where: yearWhere(Y), transaction: t });
    // SeedCapital, Members, deposits history, chamaa cycles/slots and registration fees are untouched
    // (contributions are zeroed; the chamaa fines go with the fines above).
    return { label: info.label, archived: summary.counts, removed: del, summary };
  });
};


// Chamaa-only zeroing: works whether or not the year was already closed (archives what it removes).
const chamaaLeftover = async (Y, t) => ({
  contributions: ChamaaContribution ? plain(await ChamaaContribution.findAll({ where: chamaaWhere(Y), transaction: t })) : [],
  fines: plain(await Fine.findAll({ where: { fineType: 'chamaa_late', [Op.and]: [fineWhere(Y)] }, transaction: t })),
});

const chamaaPreview = async (now = new Date()) => {
  const info = closableYear(now);
  const l = await chamaaLeftover(info.endYear);
  return {
    contributions: l.contributions.length,
    contributionsTotal: Math.round(l.contributions.reduce((a, c) => a + Number(c.amount || 0), 0)),
    fines: l.fines.length,
    finesTotal: Math.round(l.fines.reduce((a, f) => a + Number(f.amount || 0), 0)),
  };
};

const zeroChamaa = async ({ userId = null, now = new Date() } = {}) => {
  await ensureTable();
  const info = closableYear(now);
  return sequelize.transaction(async (t) => {
    const l = await chamaaLeftover(info.endYear, t);
    if (!l.contributions.length && !l.fines.length) return { label: info.label, removed: { chamaaContributions: 0, chamaaFines: 0 } };
    const key = `${info.key}-chamaa-${Date.now()}`;
    const summary = { label: `${info.label} (chamaa)`, endYear: info.endYear,
      counts: { chamaaContributions: l.contributions.length, chamaaFines: l.fines.length },
      chamaaTotal: Math.round(l.contributions.reduce((a, c) => a + Number(c.amount || 0), 0)),
      finesTotal: Math.round(l.fines.reduce((a, f) => a + Number(f.amount || 0), 0)),
      savingsBalance: 0, unpaidFines: { count: 0, total: 0 }, openLoans: { count: 0, balance: 0 }, pendingLoans: 0, seedCapitalKept: 0 };
    await sequelize.query(
      `INSERT INTO year_archives (fy_key, label, end_year, closed_by, summary, data)
       VALUES (:k, :label, :y, :by, :summary::jsonb, :data::jsonb)`,
      { replacements: { k: key, label: summary.label, y: info.endYear, by: userId,
          summary: JSON.stringify(summary), data: JSON.stringify({ chamaaContributions: l.contributions, fines: l.fines }) }, transaction: t });
    const removed = {};
    if (ChamaaContribution) removed.chamaaContributions = await ChamaaContribution.destroy({ where: chamaaWhere(info.endYear), transaction: t });
    removed.chamaaFines = await Fine.destroy({ where: { fineType: 'chamaa_late', [Op.and]: [fineWhere(info.endYear)] }, transaction: t });
    return { label: info.label, removed };
  });
};

const listArchives = async () => {
  await ensureTable();
  const [rows] = await sequelize.query('SELECT id, fy_key, label, end_year, closed_at, closed_by, summary FROM year_archives ORDER BY end_year DESC');
  return rows;
};

const getArchive = async (id) => {
  await ensureTable();
  const [rows] = await sequelize.query('SELECT * FROM year_archives WHERE id=:id', { replacements: { id } });
  if (!rows.length) return null;
  const a = rows[0];
  const ids = new Set();
  Object.values(a.data).forEach((arr) => (arr || []).forEach((r) => { if (r.memberId) ids.add(r.memberId); }));
  const members = ids.size ? await Member.findAll({ where: { id: { [Op.in]: [...ids] } }, attributes: ['id', 'firstName', 'lastName'] }) : [];
  const names = Object.fromEntries(members.map((m) => [m.id, `${m.firstName} ${m.lastName}`]));
  return { ...a, memberNames: names };
};

module.exports = { zeroChamaa, closableYear, previewClose, closeYear, listArchives, getArchive };