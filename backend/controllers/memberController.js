const bcrypt = require('bcrypt');
const { Op }  = require('sequelize');
const {
  User, Member, Savings, Loan, LoanGuarantor, LoanPayment,
  ChamaaCycle, ChamaaParticipant, ChamaaContribution, Fine,
  sequelize,
} = require('../models');
const { sendEmail }  = require('../services/emailService');
const emailTemplates = require('../services/emailTemplates');

// ─── Helper: generate next memberId (SSHG001, SSHG002 …) ────────
const generateMemberId = async () => {
  const last = await Member.findOne({
    where: { memberId: { [Op.like]: 'SSHG%' } },
    order: [['memberId', 'DESC']],
  });
  if (!last) return 'SSHG001';
  const num = parseInt(last.memberId.replace('SSHG', ''), 10);
  return `SSHG${String(num + 1).padStart(3, '0')}`;
};

// ─── GET /members ───────────────────────────────────────────────
const getAllMembers = async (req, res) => {
  try {
    const members = await Member.findAll({
      where: { isActive: true },
      include: [{ model: User, as: 'user', attributes: ['email'] }],
      order: [['lastName', 'ASC'], ['firstName', 'ASC']],
    });

    const rows = await Promise.all(
      members.map(async (m) => {
        const totalSavings = await Savings.sum('amount', {
          where: { memberId: m.id, isPaid: true },
        }) || 0;

        const activeGuarantees = await LoanGuarantor.count({
          include: [{ model: Loan, as: 'loan', where: { status: 'active' } }],
          where: { guarantorId: m.id },
        });

        return {
          ...m.toJSON(),
          email:             m.user ? m.user.email : null,
          total_savings:     totalSavings,
          active_guarantees: activeGuarantees,
        };
      })
    );

    return res.json({ members: rows });
  } catch (error) {
    console.error('Get all members error:', error);
    return res.status(500).json({ message: 'Failed to fetch members' });
  }
};

// ─── GET /members/:id ───────────────────────────────────────────
const getMemberById = async (req, res) => {
  try {
    const member = await Member.findByPk(req.params.id, {
      include: [{ model: User, as: 'user', attributes: ['email'] }],
    });
    if (!member) return res.status(404).json({ message: 'Member not found' });

    const totalSavings = await Savings.sum('amount', {
      where: { memberId: member.id, isPaid: true },
    }) || 0;

    const maxLoanAmount = totalSavings > 3000 ? (totalSavings - 3000) * 3 : 0;

    const activeGuarantees = await LoanGuarantor.count({
      include: [{ model: Loan, as: 'loan', where: { status: 'active' } }],
      where: { guarantorId: member.id },
    });

    return res.json({
      member: {
        ...member.toJSON(),
        email:             member.user ? member.user.email : null,
        total_savings:     totalSavings,
        max_loan_amount:   maxLoanAmount,
        active_guarantees: activeGuarantees,
      },
    });
  } catch (error) {
    console.error('Get member error:', error);
    return res.status(500).json({ message: 'Failed to fetch member' });
  }
};

// ─── POST /members ──────────────────────────────────────────────
const createMember = async (req, res) => {
  const { email, password, firstName, lastName, phone, dateJoined, contactEmail } = req.body;

  try {
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) return res.status(400).json({ message: 'Email already registered' });

    const memberId       = await generateMemberId();
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      email,
      password:           hashedPassword,
      role:               'member',
      mustChangePassword: true,
    });

    const member = await Member.create({
      userId:     user.id,
      memberId,
      firstName,
      lastName,
      phone,
      contactEmail: contactEmail ? String(contactEmail).trim().toLowerCase() : null,
      dateJoined: dateJoined || new Date(),
    });

    try {
      await sendEmail({
        to: member.contactEmail || email, // personal inbox if we have one
        ...emailTemplates.memberWelcome({ firstName, lastName }, { email, password }),
      });
    } catch (emailErr) {
      console.error('Failed to send welcome email:', emailErr.message);
    }

    return res.status(201).json({ message: 'Member created successfully', member });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ message: 'Duplicate email' });
    }
    console.error('Create member error:', error);
    return res.status(500).json({ message: 'Failed to create member' });
  }
};

// ─── PUT /members/:id ───────────────────────────────────────────
const updateMember = async (req, res) => {
  const { id } = req.params;
  const { firstName, lastName, phone, dateJoined, contactEmail } = req.body;

  try {
    const member = await Member.findByPk(id);
    if (!member) return res.status(404).json({ message: 'Member not found' });

    if (firstName)  member.firstName  = firstName;
    if (lastName)   member.lastName   = lastName;
    if (phone)      member.phone      = phone;
    if (dateJoined) member.dateJoined = dateJoined;
    // '' clears it; undefined leaves it unchanged
    if (contactEmail !== undefined) member.contactEmail = String(contactEmail || '').trim().toLowerCase() || null;

    await member.save();
    return res.json({ message: 'Member updated successfully', member });
  } catch (error) {
    console.error('Update member error:', error);
    return res.status(500).json({ message: 'Failed to update member' });
  }
};

// ─── DELETE /members/:id (soft-deactivate) ──────────────────────
const deactivateMember = async (req, res) => {
  try {
    const member = await Member.findByPk(req.params.id);
    if (!member) return res.status(404).json({ message: 'Member not found' });
    member.isActive = false;
    await member.save();
    return res.json({ message: 'Member deactivated successfully', member });
  } catch (error) {
    console.error('Deactivate member error:', error);
    return res.status(500).json({ message: 'Failed to deactivate member' });
  }
};

// ─── DELETE /members/:id/permanent ──────────────────────────────
const deleteMember = async (req, res) => {
  const { id } = req.params;

  try {
    const member = await Member.findByPk(id, {
      include: [
        { model: User,    as: 'user'    },
        { model: Savings, as: 'savings' },
        { model: Loan,    as: 'loans'   },
      ],
    });

    if (!member) return res.status(404).json({ message: 'Member not found' });

    // Block deletion if member has active or overdue loans
    const hasActiveLoans = member.loans &&
      member.loans.some(l => l.status === 'active' || l.status === 'arrears');
    if (hasActiveLoans) {
      return res.status(400).json({
        message: 'Cannot delete member with active or overdue loans. Clear loans first.',
      });
    }

    // Block deletion if member has savings history
    const hasSavings = member.savings && member.savings.length > 0;
    if (hasSavings) {
      return res.status(400).json({
        message: 'Cannot delete member with savings history. Consider deactivating instead.',
      });
    }

    // ── Delete related records in dependency order ────────────────
    // 1. ChamaaContributions — must go before ChamaaParticipants
    //    Find all participant IDs for this member first, then delete their contributions
    const participantIds = await ChamaaParticipant.findAll({
      where:      { memberId: id },
      attributes: ['id'],
    }).then(rows => rows.map(r => r.id));

    if (participantIds.length > 0) {
      await ChamaaContribution.destroy({
        where: { participantId: { [Op.in]: participantIds } },
      });
    }

    // 2. ChamaaParticipants
    await ChamaaParticipant.destroy({ where: { memberId: id } });

    // 3. Fines
    await Fine.destroy({ where: { memberId: id } });

    // 4. Now safe to delete member and user
    if (member.user) await member.user.destroy();
    await member.destroy();

    return res.json({
      message: `Member ${member.firstName} ${member.lastName} (${member.memberId}) deleted successfully`,
    });
  } catch (error) {
    console.error('Delete member error:', error);
    return res.status(500).json({ message: 'Failed to delete member', error: error.message });
  }
};

// ─── GET /members/:id/dashboard ─────────────────────────────────
const getMemberDashboard = async (req, res) => {
  const memberId = req.params.id;

  try {
    const member = await Member.findByPk(memberId, {
      include: [{ model: User, as: 'user', attributes: ['email'] }],
    });
    if (!member) return res.status(404).json({ message: 'Member not found' });

    const totalSavings = await Savings.sum('amount', {
      where: { memberId, isPaid: true },
    }) || 0;

    const maxLoanAmount = totalSavings > 3000 ? (totalSavings - 3000) * 3 : 0;

    const savings = await Savings.findAll({
      where: { memberId },
      order: [['year', 'DESC'], ['month', 'DESC']],
      limit: 12,
    });

    const loans = await Loan.findAll({
      where:   { memberId, status: 'active' },
      include: [{ model: LoanPayment, as: 'payments' }],
      order:   [['disbursementDate', 'DESC']],
    });

    const loansWithPaid = loans.map((l) => {
      const totalPaid = l.payments.reduce((s, p) => s + Number(p.amount), 0);
      return { ...l.toJSON(), total_paid: totalPaid };
    });

    const guaranteedLoans = await LoanGuarantor.findAll({
      where:   { guarantorId: memberId },
      include: [{
        model:   Loan, as: 'loan',
        where:   { status: 'active' },
        include: [{ model: Member, as: 'member', attributes: ['firstName', 'lastName', 'memberId'] }],
      }],
    });

    const guaranteedData = guaranteedLoans.map((g) => ({
      ...g.loan.toJSON(),
      borrower: g.loan.member,
    }));

    const chamaa = await ChamaaParticipant.findAll({
      where:   { memberId },
      include: [{
        model: ChamaaCycle, as: 'cycle',
        where: { isActive: true },
      }],
    });

    const fines = await Fine.findAll({
      where: { memberId, isPaid: false },
      order: [['year', 'DESC'], ['month', 'DESC']],
    });

    return res.json({
      member: {
        ...member.toJSON(),
        email:           member.user ? member.user.email : null,
        total_savings:   totalSavings,
        max_loan_amount: maxLoanAmount,
      },
      savings,
      loans: loansWithPaid,
      guaranteedLoans: guaranteedData,
      chamaa,
      fines,
    });
  } catch (error) {
    console.error('Get member dashboard error:', error);
    return res.status(500).json({
      message: 'Failed to fetch dashboard data',
      error:   error.message,
      detail:  error.parent?.message,
    });
  }
};

module.exports = {
  getAllMembers,
  getMemberById,
  createMember,
  updateMember,
  deleteMember,
  deactivateMember,
  getMemberDashboard,
};