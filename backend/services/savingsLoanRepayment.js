// Savings ↔ loan repayment helpers.
//   • available savings = total savings − what the member stands liable for as a guarantor
//   • pay a loan from savings (member button) and auto-deduct savings when a loan defaults
const { Op } = require('sequelize');
const { Savings, Loan, LoanGuarantor, LoanPayment, Member, User, SeedCapital, AgmFee, sequelize } = require('../models');
const { sendEmail } = require('./emailService');
const emailTemplates = require('./emailTemplates');

// Obligations settled from savings BEFORE a defaulted loan is repaid (override with env vars if the amounts change)
const SEED_CAPITAL_REQUIRED = Number(process.env.SEED_CAPITAL_REQUIRED) || 3000;
const AGM_FEE_ANNUAL = Number(process.env.AGM_FEE_ANNUAL) || 1500; // keep in sync with agmFeeController

const SAVINGS_METHOD = 'savings_deduction';
const nairobiMonthYear = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit' })
    .formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return { month: Number(p.month), year: Number(p.year) };
};

// Financial year runs 1 Dec - 30 Nov (Nairobi). Seed capital (3,000) and the AGM fee are due EVERY financial year.
const financialYearStart = () => {
  const { month, year } = nairobiMonthYear();
  return new Date(Date.UTC(month === 12 ? year : year - 1, 11, 1) - 3 * 3600 * 1000); // 1 Dec 00:00 Nairobi
};
// Seed recorded before the new year began (8 Dec 2026 and earlier) is the opening balance and does NOT
// count toward the new year's 3,000. Override with SEED_COUNT_FROM=YYYY-MM-DD.
// seed_capital.paymentDate is a DATE-only column, so compare plain 'YYYY-MM-DD' strings (not timestamps).
// New members (opening seed capital below this) must reach the full target; others pay the yearly amount
const SEED_NEW_MEMBER_BELOW = Number(process.env.SEED_NEW_MEMBER_BELOW) || 12000;
const SEED_FULL_TARGET = Number(process.env.SEED_FULL_TARGET) || 15000;
const SEED_COUNT_FROM_STR = process.env.SEED_COUNT_FROM || '2026-12-09';
const fyStartStr = () => {
  const { month, year } = nairobiMonthYear();
  return `${month === 12 ? year : year - 1}-12-01`;
};
const getYearlyObligations = async (memberId) => {
  const fyStart = [fyStartStr(), SEED_COUNT_FROM_STR].sort().pop(); // the later date
  const { year } = nairobiMonthYear();
  const seedPaid = Number(await SeedCapital.sum('amount', { where: { memberId, paymentDate: { [Op.gte]: fyStart } } })) || 0;
  const agmPaid  = Number(await AgmFee.sum('amount', { where: { memberId, year } })) || 0;
  const seedAll  = Number(await SeedCapital.sum('amount', { where: { memberId } })) || 0;
  const opening  = seedAll - seedPaid;                       // seed recorded before this year
  const isNew    = opening < SEED_NEW_MEMBER_BELOW;          // new member: owes the full 15,000 target
  const seedRequired = isNew ? SEED_FULL_TARGET : SEED_CAPITAL_REQUIRED;
  return {
    seedPaid, agmPaid, seedRequired, seedIsNew: isNew,
    seedDue: isNew ? Math.max(0, SEED_FULL_TARGET - seedAll) : Math.max(0, SEED_CAPITAL_REQUIRED - seedPaid),
    agmDue:  Math.max(0, AGM_FEE_ANNUAL - agmPaid),
  };
};

const totalRepaymentOf = (loan) => {
  const principal = Number(loan.amount || 0);
  const fee = Number(loan.transactionFee ?? 108);
  return Math.round(principal + principal * Number(loan.interestRate || 0) / 100 + fee);
};

// Outstanding = total repayment + penalty − everything paid so far
const outstandingOf = async (loan, t) => {
  const paid = Number(await LoanPayment.sum('amount', { where: { loanId: loan.id }, transaction: t })) || 0;
  return Math.max(0, Math.round(totalRepaymentOf(loan) + Number(loan.penaltyInterest || 0) - paid));
};

// Savings the member could lose to guarantees: for every live loan he has accepted to
// guarantee, his share = (total repayment − 1/3 of principal) ÷ required guarantors (3, or 5 for loans of 80,000+), same as the dashboard.
const getSavingsAvailability = async (memberId) => {
  const totalSavings = Math.round(Number(await Savings.sum('amount', { where: { memberId, isPaid: true } })) || 0);

  const mine = await LoanGuarantor.findAll({
    where: { guarantorId: memberId, approvalStatus: { [Op.in]: ['accepted', 'admin_override'] } },
    include: [{ model: Loan, as: 'loan', required: true,
      where: { approvalStatus: 'approved', status: { [Op.in]: ['active', 'arrears', 'default'] } },
      include: [{ model: Member, as: 'member', attributes: ['id', 'firstName', 'lastName'] }] }],
  });

  const guarantees = [];
  for (const g of mine) {
    const loan = g.loan;
    const outstanding = await outstandingOf(loan);
    if (outstanding <= 0) continue;
    // Same formula as "Loans I Guaranteed": (total repayment − one third of the principal) ÷ required guarantors
    const principal = Number(loan.amount || 0);
    const count = principal < 80000 ? 3 : 5;
    const share = Math.ceil(Math.max(0, totalRepaymentOf(loan) - principal / 3) / count);
    guarantees.push({
      loanId: loan.id,
      borrowerName: `${loan.member.firstName} ${loan.member.lastName}`,
      outstanding, guarantors: count, liability: share,
    });
  }
  const liability = guarantees.reduce((s, g) => s + g.liability, 0);

  // Unpaid seed capital and this year's AGM fee are also kept back (they stay in savings, they are not paid out here)
  const { seedPaid, agmPaid, seedDue, agmDue, seedRequired, seedIsNew } = await getYearlyObligations(memberId);
  const held     = seedDue + agmDue + liability;

  const afterGuarantees = Math.max(0, totalSavings - liability);   // used by the default deduction (it pays seed/AGM itself)
  const available       = Math.max(0, totalSavings - held);        // what the member may use to pay his loan
  return { totalSavings, liability, seedPaid, agmPaid, seedRequired, seedIsNew, agmRequired: AGM_FEE_ANNUAL, seedDue, agmDue, held, available, afterGuarantees, guarantees };
};

// Moves `amount` from the borrower's savings into the loan. Caller checks the limits.
const applySavingsToLoan = async (loan, amount, { reason = 'Loan repayment from savings', method = SAVINGS_METHOD } = {}) => {
  const amt = Math.round(Number(amount));
  if (!(amt > 0)) return 0;
  const result = await sequelize.transaction(async (t) => {
    const now = new Date();
    const { month, year } = nairobiMonthYear(now);
    await Savings.create({
      memberId: loan.memberId, amount: -amt, month, year,
      paymentDate: now, savingDate: now, isPaid: true, isLate: false, fineAmount: 0,
      notes: `${reason} (Loan #${loan.id})`,
    }, { transaction: t });
    await LoanPayment.create({
      loanId: loan.id, amount: amt, paymentDate: now, paymentMethod: method,
      notes: `${reason} — KES ${amt.toLocaleString()} deducted from savings`,
    }, { transaction: t });
    const paid = Number(await LoanPayment.sum('amount', { where: { loanId: loan.id }, transaction: t })) || 0;
    const balance = Math.max(0, Math.round(totalRepaymentOf(loan) + Number(loan.penaltyInterest || 0) - paid));
    loan.amountPaid = Math.round(paid);
    loan.remainingBalance = balance;
    if (balance <= 0) { loan.status = 'paid'; loan.penaltyInterest = 0; loan.isOverdue = false; }
    await loan.save({ transaction: t });
    return amt;
  });

  // Email the member (never blocks or fails the payment)
  try {
    const m = await Member.findByPk(loan.memberId, { include: [{ model: User, as: 'user' }] });
    if (m && m.user && m.user.email) {
      sendEmail({ to: m.user.email, ...emailTemplates.loanPaidFromSavings(m, {
        amount: amt, loanId: loan.id, remainingBalance: Number(loan.remainingBalance || 0), fullyPaid: loan.status === 'paid',
      }) });
    }
  } catch (e) { console.error('Savings payment email failed:', e.message); }
  return result;
};

const hasSavingsDeduction = async (loanId) =>
  (await LoanPayment.count({ where: { loanId, paymentMethod: SAVINGS_METHOD } })) > 0;

// Default rules (in this order), all from the member's savings:
//   1) hold back what he stands liable for as a guarantor (stays in savings until that loan is cleared)
//   2) pay any unpaid seed capital        3) pay any unpaid AGM fee (this year)
//   4) whatever is left repays the defaulted loan.
// Safe to call again: it only takes what is available now, so held savings are applied once released.
const autoDeductForDefault = async (loan) => {
  const outstanding = await outstandingOf(loan);
  if (outstanding <= 0) return 0;
  const { afterGuarantees: available } = await getSavingsAvailability(loan.memberId);
  if (available <= 0) return 0;

  const year = nairobiMonthYear().year;
  const { seedDue, agmDue } = await getYearlyObligations(loan.memberId);

  let pool = available;
  const seedTake = Math.min(pool, seedDue); pool -= seedTake;
  const agmTake  = Math.min(pool, agmDue);  pool -= agmTake;
  const loanTake = Math.min(pool, outstanding);
  if (seedTake + agmTake + loanTake <= 0) return 0;

  const now = new Date();
  const { month } = nairobiMonthYear(now);
  const note = `Loan #${loan.id} defaulted`;

  await sequelize.transaction(async (t) => {
    const minus = (amt, why) => Savings.create({
      memberId: loan.memberId, amount: -Math.round(amt), month, year, paymentDate: now, savingDate: now,
      isPaid: true, isLate: false, fineAmount: 0, notes: `${why} (${note})`,
    }, { transaction: t });

    if (seedTake > 0) {
      await minus(seedTake, 'Seed capital deducted from savings');
      await SeedCapital.create({ memberId: loan.memberId, amount: Math.round(seedTake), paymentDate: now,
        notes: `Deducted from savings - ${note}` }, { transaction: t });
      const m = await Member.findByPk(loan.memberId, { transaction: t });
      if (m) { m.totalSeedCapital = Number(m.totalSeedCapital || 0) + Math.round(seedTake); await m.save({ transaction: t }); }
    }
    if (agmTake > 0) {
      await minus(agmTake, 'AGM fee deducted from savings');
      await AgmFee.create({ memberId: loan.memberId, amount: Math.round(agmTake), year, source: 'manual',
        notes: `Deducted from savings - ${note}` }, { transaction: t });
    }
    if (loanTake > 0) {
      const amt = Math.round(loanTake);
      await minus(amt, 'Loan repayment from savings');
      await LoanPayment.create({ loanId: loan.id, amount: amt, paymentDate: now, paymentMethod: SAVINGS_METHOD,
        notes: `Automatic savings deduction for defaulted loan - KES ${amt.toLocaleString()} deducted from savings` }, { transaction: t });
      const paid = Number(await LoanPayment.sum('amount', { where: { loanId: loan.id }, transaction: t })) || 0;
      const balance = Math.max(0, Math.round(totalRepaymentOf(loan) + Number(loan.penaltyInterest || 0) - paid));
      loan.amountPaid = Math.round(paid); loan.remainingBalance = balance;
      if (balance <= 0) { loan.status = 'paid'; loan.penaltyInterest = 0; loan.isOverdue = false; }
      await loan.save({ transaction: t });
    }
  });

  try {
    const m = await Member.findByPk(loan.memberId, { include: [{ model: User, as: 'user' }] });
    const user = m && m.user;
    const { createNotification } = require('../controllers/notificationController');
    const parts = [];
    if (seedTake > 0) parts.push(`seed capital KES ${Math.round(seedTake).toLocaleString()}`);
    if (agmTake  > 0) parts.push(`AGM fee KES ${Math.round(agmTake).toLocaleString()}`);
    if (loanTake > 0) parts.push(`loan repayment KES ${Math.round(loanTake).toLocaleString()}`);
    if (user) await createNotification(user.id, {
      memberId: loan.memberId, type: 'loan_payment', title: 'Savings deducted for defaulted loan',
      message: `Deducted from your savings: ${parts.join(', ')}.`, relatedLoanId: loan.id,
    });
    if (user && user.email) {
      sendEmail({ to: user.email, ...emailTemplates.savingsDeducted(m, {
        seed: Math.round(seedTake), agm: Math.round(agmTake), loan: Math.round(loanTake),
        loanId: loan.id, remainingBalance: await outstandingOf(loan),
      }) });
    }
  } catch (e) { console.error('Default deduction notification failed:', e.message); }
  return Math.round(loanTake);
};

module.exports = {
  SEED_CAPITAL_REQUIRED, AGM_FEE_ANNUAL,
  SAVINGS_METHOD, getSavingsAvailability, applySavingsToLoan, autoDeductForDefault,
  hasSavingsDeduction, outstandingOf,
};