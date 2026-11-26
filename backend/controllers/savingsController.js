const { Member, Savings, Fine, sequelize } = require('../models');
const { Op } = require('sequelize');
const missed = require('../services/missedSavingsFines');
const { nairobiParts, windowOf } = missed;

// ─── GET /savings ───────────────────────────────────────────────
const getAllSavings = async (req, res) => {
  const { month, year } = req.query;
  let { memberId } = req.query;

  try {
    // Members can only see their own savings
    if (req.user.role === 'member') {
      memberId = req.user.member_id;
    }

    const where = {};
    if (month)    where.month    = month;
    if (year)     where.year     = year;
    if (memberId) where.memberId = memberId;

    const savings = await Savings.findAll({
      where,
      include: [{ model: Member, as: 'member', attributes: ['firstName', 'lastName'] }],
      order: [['year', 'DESC'], ['month', 'DESC'], ['paymentDate', 'DESC']],
    });

    return res.json({ savings });
  } catch (error) {
    console.error('Get all savings error:', error);
    return res.status(500).json({ message: 'Failed to fetch savings records' });
  }
};

// ─── GET /savings/stats ─────────────────────────────────────────
const getSavingsStats = async (req, res) => {
  const year      = req.query.year ? parseInt(req.query.year) : null;
  const yearWhere = year ? { year } : {};

  try {
    const totalSavings = await Savings.sum('amount', {
      where: { isPaid: true, ...yearWhere },
    }).catch(() => 0) || 0;

    return res.json({
      year:          year || 'all',
      totalSavings:  Number(totalSavings),
    });
  } catch (error) {
    console.error('Get savings stats error:', error);
    return res.status(500).json({ message: 'Failed to fetch savings statistics' });
  }
};

// ─── GET /savings/member/:memberId ──────────────────────────────
const getMemberSavings = async (req, res) => {
  try {
    const savings = await Savings.findAll({
      where: { memberId: req.params.memberId },
      order: [['year', 'DESC'], ['month', 'DESC'], ['paymentDate', 'DESC']],
    });

    return res.json({ savings });
  } catch (error) {
    console.error('Get member savings error:', error);
    return res.status(500).json({ message: 'Failed to fetch member savings' });
  }
};

// ─── POST /savings ──────────────────────────────────────────────
const recordSavings = async (req, res) => {
  const { memberId, amount, month, year, paymentDate, notes } = req.body;

  try {
    if (Number(amount) % 1000 !== 0) {
      return res.status(400).json({ message: 'Savings amount must be in multiples of 1,000' });
    }

    const member = await Member.findOne({ where: { id: memberId, isActive: true } });
    if (!member) {
      return res.status(404).json({ message: 'Member not found or inactive' });
    }

    const targetMonth = Number(month);
    const targetYear  = Number(year);
    const payDate     = paymentDate ? new Date(paymentDate) : new Date();

    // No late savings: the payment date must fall inside the window
    // (11th of previous month → 10th of the target month, Nairobi time).
    const pp = nairobiParts(payDate);
    const pYmd = pp.year * 10000 + pp.month * 100 + pp.day;
    const w = windowOf(targetMonth, targetYear);
    if (pYmd < w.start || pYmd > w.end) {
      return res.status(400).json({
        message: `Savings for ${targetMonth}/${targetYear} can only be paid from the 11th of the previous month to the 10th of ${targetMonth}/${targetYear}. ` +
          'Late savings are not accepted — a missed deadline is fined KES 500 automatically.',
      });
    }

    const existing = await Savings.findOne({ where: { memberId, month: targetMonth, year: targetYear, isPaid: true } });
    if (existing && !/AGM fee/i.test(existing.notes || '') && Number(existing.amount) > 0) {
      existing.amount      = Number(existing.amount) + Number(amount);
      existing.paymentDate = payDate;
      existing.notes       = [existing.notes, notes].filter(Boolean).join(' | ');
      await existing.save();
      return res.status(200).json({ message: 'Savings added to existing record', savings: existing });
    }

    const saving = await Savings.create({
      memberId, amount, month: targetMonth, year: targetYear,
      paymentDate: payDate, isPaid: true, isLate: false, fineAmount: 0, notes,
    });

    return res.status(201).json({ message: 'Savings recorded successfully', savings: saving });
  } catch (error) {
    console.error('Record savings error:', error);
    return res.status(500).json({ message: 'Failed to record savings' });
  }
};

// ─── PUT /savings/:id ───────────────────────────────────────────
const updateSavings = async (req, res) => {
  const { amount, paymentDate, notes } = req.body;

  try {
    if (amount && Number(amount) % 1000 !== 0) {
      return res.status(400).json({ message: 'Savings amount must be in multiples of 1,000' });
    }

    const saving = await Savings.findByPk(req.params.id);
    if (!saving) {
      return res.status(404).json({ message: 'Savings record not found' });
    }

    if (amount)              saving.amount      = amount;
    if (paymentDate)         saving.paymentDate = paymentDate;
    if (notes !== undefined) saving.notes       = notes;
    await saving.save();

    return res.json({ message: 'Savings updated successfully', savings: saving });
  } catch (error) {
    console.error('Update savings error:', error);
    return res.status(500).json({ message: 'Failed to update savings' });
  }
};

// ─── DELETE /savings/:id ────────────────────────────────────────
const deleteSavings = async (req, res) => {
  try {
    const saving = await Savings.findByPk(req.params.id);
    if (!saving) {
      return res.status(404).json({ message: 'Savings record not found' });
    }

    await Fine.destroy({ where: { referenceId: saving.id, fineType: 'savings_late' } });
    await saving.destroy();

    return res.json({ message: 'Savings record deleted successfully' });
  } catch (error) {
    console.error('Delete savings error:', error);
    return res.status(500).json({ message: 'Failed to delete savings record' });
  }
};

// ─── GET /savings/report/:month/:year ───────────────────────────
const getMonthlySavingsReport = async (req, res) => {
  const { month, year } = req.params;

  try {
    const members = await Member.findAll({ where: { isActive: true } });

    const details = await Promise.all(
      members.map(async (m) => {
        const savings = await Savings.findAll({
          where: { memberId: m.id, month, year },
          order: [['paymentDate', 'ASC']],
        });

        const totalAmount = savings.reduce((sum, s) => sum + Number(s.amount), 0);
        const totalFines  = savings.reduce((sum, s) => sum + Number(s.fineAmount), 0);
        const hasLate = savings.some(s => s.isLate);
        const hasPaid = savings.length > 0;

        return {
          id:          m.id,
          firstName:   m.firstName,
          lastName:    m.lastName,
          amount:      totalAmount,
          isPaid:      hasPaid,
          isLate:      hasLate,
          fineAmount:  totalFines,
          paymentDate: hasPaid ? savings[0].paymentDate : null,
          status:      !hasPaid ? 'Not Paid' : hasLate ? 'Late' : 'On Time',
          savingsCount: savings.length,
        };
      })
    );

    const summary = {
      totalMembers:    details.length,
      paidMembers:     details.filter(d => d.isPaid).length,
      latePayments:    details.filter(d => d.isLate).length,
      totalPaid:       details.reduce((s, d) => s + Number(d.amount || 0), 0),
      totalExpected:   details.length * 1000,
      totalFines:      details.reduce((s, d) => s + Number(d.fineAmount || 0), 0),
      totalParticipants: details.filter(d => d.isPaid).length,
    };

    return res.json({ month, year, summary, details });
  } catch (error) {
    console.error('Monthly savings report error:', error);
    return res.status(500).json({ message: 'Failed to generate report' });
  }
};

// ─── GET /savings/open-month ────────────────────────────────────
const getOpenMonthInfo = (_req, res) => res.json(missed.getOpenMonth());

// ─── GET /savings/missed/preview ────────────────────────────────
const previewMissedFines = async (_req, res) => {
  try { return res.json(await missed.previewMissed()); }
  catch (e) { console.error('Preview missed error:', e); return res.status(500).json({ message: 'Failed to preview missed savings' }); }
};

// ─── POST /savings/missed/apply ─────────────────────────────────
const applyMissedFines = async (_req, res) => {
  try {
    const r = await missed.applyMissed();
    return res.json({ message: `Created ${r.created} fine(s)`, ...r });
  } catch (e) { console.error('Apply missed error:', e); return res.status(500).json({ message: 'Failed to apply missed savings fines' }); }
};

module.exports = {
  getOpenMonthInfo, previewMissedFines, applyMissedFines,
  getAllSavings,
  getSavingsStats,
  getMemberSavings,
  recordSavings,
  updateSavings,
  deleteSavings,
  getMonthlySavingsReport,
};