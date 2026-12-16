import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import Navbar from '../Navbar/navbar';
import { Link } from 'react-router-dom';
import '../MembersManagementAdmin/Members.css';
import { loansAPI } from '../../Service/Api';
import { useIsStaff } from '../Protected Route/Protectedroute';
import { useToast, useConfirm, ToastContainer } from '../../useToast';
import {
  CreditCard, BarChart2, Pencil, Check, X, Trash2, Eye,
  Banknote, RefreshCw, AlertTriangle, CheckCircle, Building2,
  Users, Wallet, FileText, TrendingUp, Clock,
} from 'lucide-react';

const TRANSACTION_FEE = 108;

// ── Arrears penalty months: anniversary-based, not calendar-month ─────────────
// Month 1 runs from the day AFTER the due date to the same day of the next month,
// month 2 to the same day the month after, and so on. Loan due 12 Sep:
//   13 Sep – 12 Oct = month 1 · 13 Oct – 12 Nov = month 2 · 13 Nov – 12 Dec = month 3
// Returns 0 while the loan is not overdue yet (paying on the due date is on time).
const calcArrearsMonths = (dueDateValue) => {
  if (!dueDateValue) return 0;
  const now   = new Date();
  const due   = new Date(dueDateValue);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dy = due.getFullYear(), dm = due.getMonth(), dd = due.getDate();
  // Same day-of-month as the due date, clamped for short months (31 Aug → 30 Sep)
  const anniversary = (k) => {
    const daysInMonth = new Date(Date.UTC(dy, dm + k + 1, 0)).getUTCDate();
    return Date.UTC(dy, dm + k, Math.min(dd, daysInMonth));
  };
  if (today <= anniversary(0)) return 0;
  let n = 1;
  while (n < 12 && today > anniversary(n)) n++;
  return n;
};

const Loans = () => {
  const isStaff  = useIsStaff();
  const location = useLocation();
  const { toasts, toast, dismiss } = useToast();
  const { confirm, ConfirmDialog  } = useConfirm();

  const [expanded, setExpanded] = useState({});
  const toggleExpanded = (id) => setExpanded(p => ({ ...p, [id]: !p[id] }));
  const scrollRef = useRef(null);
  const scrollByX = (dx) => scrollRef.current?.scrollBy({ left: dx, behavior: 'smooth' });

  const [loans, setLoans]                   = useState([]);
  const [loading, setLoading]               = useState(true);
  const [activeTab, setActiveTab]           = useState('pending');
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRejectModal, setShowRejectModal]   = useState(false);
  const [showEditModal, setShowEditModal]       = useState(false);
  const [showDetailModal, setShowDetailModal]   = useState(false);
  const [selectedLoan, setSelectedLoan]         = useState(null);
  const [rejectionReason, setRejectionReason]   = useState('');
  const [editFormData, setEditFormData] = useState({ amount: '', durationMonths: '', guarantorIds: [] });
  const [paymentForm, setPaymentForm]   = useState({
    amount: '', paymentDate: new Date().toISOString().split('T')[0], paymentMethod: '', notes: ''
  });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tab = params.get('tab');
    if (tab && ['pending', 'approved', 'all'].includes(tab)) setActiveTab(tab);
  }, [location.search]);

  const fetchLoans = useCallback(async () => {
    try {
      setLoading(true);
      const res = await loansAPI.getAll({ _nocache: Date.now() });
      setLoans(res.data.loans || []);
    } catch (err) {
      console.error('Failed to fetch loans:', err);
      toast.error('Load Failed', 'Could not fetch loans. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchLoans(); }, [fetchLoans]);

  const allGuarantorsRejected = (loan) => {
    const guarantors = loan.guarantors || [];
    const nonOffice  = guarantors.filter(g => g.guarantorId !== -1);
    return nonOffice.length > 0 && nonOffice.every(g => g.approvalStatus === 'rejected');
  };

  // True when every guarantor (non-office) has accepted — button becomes active
  const allGuarantorsAccepted = (loan) => {
    const guarantors = loan.guarantors || [];
    const nonOffice  = guarantors.filter(g => g.guarantorId !== -1);
    if (nonOffice.length === 0) return false; // no guarantors yet
    return nonOffice.every(g => g.approvalStatus === 'accepted' || g.approvalStatus === 'admin_override');
  };

  // Has at least one pending guarantor (not yet responded)
  const hasPendingGuarantors = (loan) => {
    const guarantors = loan.guarantors || [];
    return guarantors.some(g => g.approvalStatus === 'pending');
  };

  const getAcceptedGuarantors = (loan) => {
    const guarantors = loan.guarantors || [];
    return guarantors.filter(g => g.approvalStatus === 'accepted' || g.approvalStatus === 'admin_override');
  };

  const guarantorName = (g) => {
    if (g.guarantorId === -1) return 'The Office (Admin)';
    if (g.guarantor) return `${g.guarantor.firstName} ${g.guarantor.lastName}`;
    return `Guarantor #${g.guarantorId}`;
  };

  const handleApproveLoan = async (loanId) => {
    const loan        = loans.find(l => l.id === loanId);
    const allRejected = loan && allGuarantorsRejected(loan);
    const isTopUp     = loan?.loanType === 'top_up';

    // Safety guard — should not be reachable via UI but prevents accidental API calls
    if (!allRejected && !allGuarantorsAccepted(loan)) {
      toast.warning('Waiting on Guarantors', 'Cannot approve until all guarantors have responded.');
      return;
    }

    const acceptedGuarantors = loan ? getAcceptedGuarantors(loan) : [];
    const guarantorSection = acceptedGuarantors.length > 0
      ? `\n\nAccepted Guarantors (${acceptedGuarantors.length}):\n${acceptedGuarantors.map(g => `  • ${guarantorName(g)}`).join('\n')}`
      : '\n\nNo guarantors have accepted this loan yet.';

    let message = `Are you sure you want to approve this loan?${guarantorSection}`;
    let variant = acceptedGuarantors.length > 0 ? 'default' : 'warning';

    if (allRejected) {
      message = `All guarantors have rejected this loan.\n\nApproving will assign full liability to The Office (Admin).\n\nDo you want to proceed?`;
      variant = 'warning';
    } else if (isTopUp) {
      const disbursed = Number(loan.amount) - Number(loan.previousBalance || 0);
      message = `This is a TOP-UP loan.\n\nApproving will:\n• Clear the old loan balance of KES ${Number(loan.previousBalance || 0).toLocaleString()}\n• Disburse KES ${disbursed.toLocaleString()} to the member\n• New loan balance: KES ${Number(loan.totalRepayment).toLocaleString()} (full repayment)${guarantorSection}\n\nDo you want to proceed?`;
      variant = 'warning';
    }

    const ok = await confirm({
      title:        isTopUp ? 'Approve Top-Up Loan' : 'Approve Loan',
      message,
      confirmLabel: isTopUp ? 'Approve Top-Up' : 'Approve Loan',
      variant,
    });
    if (!ok) return;

    try {
      const response = await loansAPI.approveLoan(loanId);
      toast.success('Loan Approved', response.data?.message || 'Loan approved successfully.');
      setLoans([]);
      await fetchLoans();
    } catch (err) {
      toast.error('Approval Failed', err.response?.data?.message || 'Failed to approve loan.');
    }
  };

  const openRejectModal  = (loan) => { setSelectedLoan(loan); setRejectionReason(''); setShowRejectModal(true); };

  const handleRejectLoan = async () => {
    if (!rejectionReason.trim()) {
      toast.warning('Reason Required', 'Please provide a reason for rejection.');
      return;
    }
    try {
      const response = await loansAPI.rejectLoan(selectedLoan.id, rejectionReason);
      toast.info('Loan Rejected', response.data.message);
      setShowRejectModal(false);
      fetchLoans();
    } catch (err) {
      toast.error('Rejection Failed', err.response?.data?.message || 'Failed to reject loan.');
    }
  };

  const handleDeleteLoan = async (loanId) => {
    const ok = await confirm({
      title:        'Delete Loan Application',
      message:      'This will permanently delete the loan application. This action cannot be undone.',
      confirmLabel: 'Delete',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      const response = await loansAPI.deleteLoan(loanId);
      toast.success('Loan Deleted', response.data.message || 'Loan deleted successfully.');
      fetchLoans();
    } catch (err) {
      toast.error('Delete Failed', err.response?.data?.message || 'Failed to delete loan.');
    }
  };

  const handleEditLoan = (loan) => {
    setSelectedLoan(loan);
    setEditFormData({ amount: loan.amount, durationMonths: loan.durationMonths, guarantorIds: loan.guarantors?.map(g => g.guarantorId) || [] });
    setShowEditModal(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    try {
      await loansAPI.updateLoan(selectedLoan.id, editFormData);
      toast.success('Loan Updated', 'Loan application has been updated successfully.');
      setShowEditModal(false);
      fetchLoans();
    } catch (err) {
      toast.error('Update Failed', err.response?.data?.message || 'Failed to update loan.');
    }
  };

  const openPaymentModal = (loan) => {
    setSelectedLoan(loan);
    setPaymentForm({ amount: '', paymentDate: new Date().toISOString().split('T')[0], paymentMethod: '', notes: '' });
    setShowPaymentModal(true);
  };

  const handlePaymentSubmit = async (e) => {
    e.preventDefault();
    try {
      await loansAPI.recordPayment({
        loanId: selectedLoan.id, amount: Number(paymentForm.amount),
        paymentDate: paymentForm.paymentDate, paymentMethod: paymentForm.paymentMethod, notes: paymentForm.notes
      });
      toast.success('Payment Recorded', 'The loan payment has been recorded successfully.');
      setShowPaymentModal(false);
      fetchLoans();
    } catch (err) {
      toast.error('Payment Failed', err.response?.data?.message || 'Failed to record payment.');
    }
  };

  const fmt = (amount) =>
    new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', minimumFractionDigits: 0 }).format(amount || 0);
  const fd = (d) => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' }) : '—';
  const txFee        = (loan) => Number(loan.transactionFee ?? TRANSACTION_FEE);
  const cashReceived = (loan) => loan.loanType === 'top_up'
    ? Number(loan.amount) - Number(loan.previousBalance || 0)
    : Number(loan.amount);
  const totalWithFee = (loan) => Number(loan.totalRepayment);

  // ── Real-time arrears penalty for a loan ────────────────────────────────
  // Penalty = 5% × current outstanding balance (recalculates after each payment).
  // Example: 40k loan, pays 5k → balance 35k → penalty 1,750 → total 36,750
  //          then pays 10k → balance 26,750 → penalty 1,338 → total 28,088
  const calcLiveArrearsPenalty = (loan) => {
    if (loan.status !== 'arrears' && loan.status !== 'default') return 0;
    if (!loan.dueDate) return 0;

    const principal       = Number(loan.amount || 0);
    const interestRate    = Number(loan.interestRate || 0);
    const txFee           = Number(loan.transactionFee ?? TRANSACTION_FEE);
    const amountPaid      = Number(loan.amountPaid || 0);
    const totalRepayment  = Math.round(principal + (principal * interestRate / 100) + txFee);
    const baseLoanBalance = Math.max(0, totalRepayment - amountPaid);

    // Penalty months run due-day to due-day (capped at 3); at least 1 once in arrears
    const months  = Math.max(1, Math.min(calcArrearsMonths(loan.dueDate), 3));

    return Math.round(baseLoanBalance * 0.05 * months); // 5% × balance × months overdue
  };

  const statusCfg = (loan) => {
    if (loan.approvalStatus === 'pending')  return { bg: '#fff3e0', color: '#e65100', label: 'Pending'   };
    if (loan.approvalStatus === 'rejected') return { bg: '#ffebee', color: '#c62828', label: 'Rejected'  };
    return {
      active:    { bg: '#e3f2fd', color: '#1565c0', label: 'Active'    },
      arrears:   { bg: '#fff8e1', color: '#e65100', label: 'Arrears'   },
      default:   { bg: '#ffebee', color: '#c62828', label: 'Default'   },
      paid:      { bg: '#e8f5e9', color: '#2e7d32', label: 'Paid'      },
      topped_up: { bg: '#f3e5f5', color: '#7b1fa2', label: 'Topped Up' },
    }[loan.status] || { bg: '#f5f5f5', color: '#777', label: loan.status };
  };

  const getStatusBadge = (loan) => {
    const s = statusCfg(loan);
    return <span className="status" style={{ background: s.bg, color: s.color, border: `1px solid ${s.color}` }}>{s.label}</span>;
  };

  const AcceptedGuarantorPills = ({ loan }) => {
    const accepted = getAcceptedGuarantors(loan);
    if (accepted.length === 0) return null;
    return (
      <div style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {accepted.map((g, i) => (
          <span key={i} title={`${guarantorName(g)} has accepted to guarantee this loan`}
            style={{ fontSize: '10px', fontWeight: 600, padding: '2px 7px', borderRadius: '10px', background: '#e8f5e9', color: '#2e7d32', border: '1px solid #a5d6a7', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <CheckCircle size={9} /> {guarantorName(g)}
          </span>
        ))}
      </div>
    );
  };

  const filteredLoans = loans.filter(loan => {
    const s = loan.approvalStatus || 'pending';
    if (activeTab === 'pending')  return s === 'pending';
    if (activeTab === 'approved') return s === 'approved';
    return true;
  });

  return (
    <>
      <Navbar />
      <ToastContainer toasts={toasts} dismiss={dismiss} />
      <ConfirmDialog />

      <div className="admin-container">
        <Link to="/admin/dashboard" style={{ color: '#1976d2', textDecoration: 'none', fontSize: '14px' }}>← Dashboard</Link>
        <div className="page-header">
          <h1>Loans Management</h1>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button className={`btn-${activeTab === 'pending'  ? 'primary' : 'secondary'}`} onClick={() => setActiveTab('pending')}>Pending ({loans.filter(l => (l.approvalStatus || 'pending') === 'pending').length})</button>
            <button className={`btn-${activeTab === 'approved' ? 'primary' : 'secondary'}`} onClick={() => setActiveTab('approved')}>Approved ({loans.filter(l => l.approvalStatus === 'approved').length})</button>
            <button className={`btn-${activeTab === 'all'      ? 'primary' : 'secondary'}`} onClick={() => setActiveTab('all')}>All ({loans.length})</button>
          </div>
        </div>

        {loading ? <div className="loading">Loading loans...</div> : (
          <>
            <div style={{ background: '#e3f2fd', padding: '8px 12px', marginBottom: '10px', borderRadius: '4px', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <BarChart2 size={14} /> <strong>{activeTab === 'pending' ? 'Pending' : activeTab === 'approved' ? 'Approved' : 'All'} Loans</strong>
              </span>
              <span><strong>Showing:</strong> {filteredLoans.length} of {loans.length}</span>
            </div>

            <style>{`
              .loans-scroll { overflow: auto !important; max-height: calc(100vh - 240px); border: 1px solid #e5e7eb; border-radius: 8px; background: #fff; scroll-behavior: smooth; }
              .loans-scroll table { min-width: 1500px; width: 100%; border-collapse: separate; border-spacing: 0; }
              .loans-scroll th, .loans-scroll td { white-space: nowrap; vertical-align: middle; }
              .loans-scroll thead th { position: sticky; top: 0; z-index: 3; background: #f3f4f6; box-shadow: 0 1px 0 #d1d5db; }
              .loans-scroll th:first-child, .loans-scroll td:first-child { position: sticky; left: 0; z-index: 2; background: #fff; box-shadow: 1px 0 0 #e5e7eb; min-width: 170px; }
              .loans-scroll th:last-child, .loans-scroll td:last-child { position: sticky; right: 0; z-index: 2; background: #fff; box-shadow: -1px 0 0 #e5e7eb; }
              .loans-scroll thead th:first-child, .loans-scroll thead th:last-child { z-index: 4; background: #f3f4f6; }
              .loans-scroll tr.row-danger td { background: #fff5f5; }
              .loans-scroll tbody tr:hover td { background: #f8fafc; }
              .loans-scroll tbody tr.row-danger:hover td { background: #ffecec; }
              .loans-scroll td:last-child > div { flex-wrap: wrap; }
              .loans-scroll::-webkit-scrollbar { height: 12px; width: 12px; }
              .loans-scroll::-webkit-scrollbar-thumb { background: #b0b7c3; border-radius: 6px; }
              .loans-scroll::-webkit-scrollbar-track { background: #eef0f3; }

              .loan-toggle { display: none; }
              /* ── Phones: show each loan as a card instead of a wide scrolling table ── */
              @media (max-width: 767px) {
                .loans-scroll-btns { display: none !important; }
                .loans-scroll { overflow: visible !important; max-height: none !important; border: none !important; background: transparent !important; }
                .loans-scroll table, .loans-scroll tbody, .loans-scroll tr, .loans-scroll td { display: block !important; width: 100% !important; min-width: 0 !important; box-sizing: border-box; }
                .loans-scroll thead { display: none !important; }
                .loans-scroll tr { background: #fff !important; border: 1px solid #e5e7eb; border-radius: 12px; margin-bottom: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
                .loans-scroll td { position: static !important; box-shadow: none !important; background: transparent !important; white-space: normal !important;
                  display: flex !important; justify-content: space-between; align-items: center; gap: 12px; text-align: right;
                  padding: 9px 14px !important; border-bottom: 1px solid #f1f5f9; font-size: 13px; }
                .loans-scroll td:last-child { border-bottom: none; }
                .loans-scroll td::before { content: attr(data-label); font-size: 12px; font-weight: 600; color: #6b7280; text-align: left; flex-shrink: 0; }
                .loans-scroll td[data-label=""]::before { display: none; }
                .loans-scroll td[data-label=""] { background: #f8fafc !important; justify-content: flex-start; text-align: left; font-size: 15px; }
                .loans-scroll td[data-label="Actions"] { display: block !important; text-align: left; }
                .loans-scroll td[data-label="Actions"]::before { display: block; margin-bottom: 6px; }
                .loans-scroll td[data-label="Actions"] > div { min-width: 0 !important; max-width: none !important; }
                .loans-scroll tr.row-danger { border-color: #f44336; }
                .loans-scroll td[data-label=""] { flex-wrap: wrap; }
                .loan-toggle { display: inline-flex !important; align-items: center; }
                .loans-scroll tr.loan-collapsed td:not([data-label=""]):not([data-label="Status"]) { display: none !important; }
                .loans-scroll tr.loan-collapsed td[data-label="Status"] { border-bottom: none; }
              }
            `}</style>
            <div className="loans-scroll-btns" style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6, marginBottom: 6, fontSize: 12, color: '#666' }}>
              <span>Scroll sideways:</span>
              <button type="button" className="btn-secondary" onClick={() => scrollByX(-500)} style={{ padding: '3px 12px', fontSize: 14 }} aria-label="Scroll left">◀</button>
              <button type="button" className="btn-secondary" onClick={() => scrollByX(500)}  style={{ padding: '3px 12px', fontSize: 14 }} aria-label="Scroll right">▶</button>
            </div>

            <div className="table-container loans-scroll" ref={scrollRef}>
              <table>
                <thead>
                  <tr>
                    <th>Borrower</th><th>Loan Amount</th><th>Tx Fee</th><th>Cash to Member</th><th>Interest</th><th>Duration</th><th>Total Repayment</th><th>Applied On</th>
                    {activeTab !== 'pending' && <><th>Disbursed</th><th>Due Date</th><th>Paid</th><th>Balance</th><th>Penalty</th><th>Actioned By</th></>}
                    <th>Status</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLoans.length === 0 ? (
                    <tr><td colSpan="16" style={{ textAlign: 'center', padding: '40px' }}>{activeTab === 'pending' ? 'No pending loan applications' : 'No loans found'}</td></tr>
                  ) : filteredLoans.map(loan => {
                    const danger  = allGuarantorsRejected(loan);
                    const isTopUp = loan.loanType === 'top_up';
                    return (
                      <tr key={loan.id} className={`${danger ? 'row-danger' : ''} ${loan.approvalStatus === 'approved' && !expanded[loan.id] ? 'loan-collapsed' : ''}`} style={danger ? { outline: '2px solid #f44336', outlineOffset: '-2px' } : {}}>
                        <td data-label="">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {danger && (
                              <span title="All guarantors have rejected this loan" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#f44336', color: 'white', borderRadius: '50%', width: '20px', height: '20px', fontSize: '12px', fontWeight: 'bold', flexShrink: 0, cursor: 'help' }}>!</span>
                            )}
                            <strong>{loan.member?.firstName} {loan.member?.lastName}</strong>
                          </div>
                          {danger && (
                            <div style={{ fontSize: '11px', color: '#c62828', marginTop: '3px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <AlertTriangle size={11} /> All guarantors rejected — approval assigns liability to Admin
                            </div>
                          )}
                          {isTopUp && (
                            <div style={{ marginTop: '3px' }}>
                              <span style={{ padding: '2px 8px', background: '#f3e5f5', color: '#7b1fa2', borderRadius: '10px', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <RefreshCw size={10} /> Top-Up
                              </span>
                            </div>
                          )}
                        
                          {loan.approvalStatus === 'approved' && (
                            <button type="button" className="loan-toggle btn-secondary" onClick={() => toggleExpanded(loan.id)} style={{ fontSize: '12px', padding: '4px 10px', marginTop: '6px' }}>
                              {expanded[loan.id] ? '▲ Hide details' : '▼ View details'}
                            </button>
                          )}
                        </td>
                        <td data-label="Loan Amount">
                          {fmt(loan.amount)}
                          {isTopUp && loan.previousBalance > 0 && (
                            <div style={{ fontSize: '11px', color: '#888', marginTop: '2px' }}>Clears: {fmt(loan.previousBalance)}</div>
                          )}
                        </td>
                        <td data-label="Tx Fee"><span style={{ background: '#fff8e1', color: '#f57f17', padding: '2px 8px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>{fmt(txFee(loan))}</span></td>
                        <td data-label="Cash to Member">
                          <span style={{ background: '#e8f5e9', color: '#2e7d32', padding: '3px 10px', borderRadius: '10px', fontSize: '13px', fontWeight: 700 }}>{fmt(cashReceived(loan))}</span>
                          {isTopUp && loan.previousBalance > 0 && (
                            <div style={{ fontSize: '11px', color: '#888', marginTop: '2px' }}>After clearing old balance</div>
                          )}
                        </td>
                        <td data-label="Interest">{loan.interestRate}%</td>
                        <td data-label="Duration">{loan.durationMonths} mo</td>
                        <td data-label="Total Repayment" style={{ fontWeight: 'bold', color: '#1976d2' }}>{fmt(totalWithFee(loan))}</td>
                        <td data-label="Applied On">{fd(loan.createdAt)}</td>
                        {activeTab !== 'pending' && (
                          <>
                            <td data-label="Disbursed">{fd(loan.disbursementDate)}</td>
                            <td data-label="Due Date">{fd(loan.dueDate)}</td>
                            <td data-label="Paid">{fmt(loan.amountPaid)}</td>
                            <td data-label="Balance">{fmt(loan.remainingBalance)}</td>
                            <td data-label="Penalty">{fmt(loan.penaltyInterest || 0)}</td>
                            <td data-label="Actioned By">
                              {loan.approvedByName ? (
                                <div>
                                  <div style={{ fontWeight: 600, fontSize: '13px', color: loan.approvalStatus === 'rejected' ? '#c62828' : '#1976d2' }}>{loan.approvedByName}</div>
                                  <div style={{ fontSize: '11px', color: '#888', marginTop: '2px', display: 'flex', alignItems: 'center', gap: 4 }}>
                                    {loan.approvalStatus === 'approved' ? <><Check size={10} /> Approved</> : <><X size={10} /> Rejected</>}
                                    {loan.approvedAt && ` · ${fd(loan.approvedAt)}`}
                                  </div>
                                </div>
                              ) : '—'}
                            </td>
                          </>
                        )}
                        <td data-label="Status">{getStatusBadge(loan)}</td>
                        <td data-label="Actions">
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', minWidth: '150px', maxWidth: '220px', whiteSpace: 'normal' }}>
                            {isStaff ? (
                              <button className="btn-secondary" onClick={() => { setSelectedLoan(loan); setShowDetailModal(true); }} style={{ fontSize: '11px', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Eye size={12} /> View
                              </button>
                            ) : (
                              <>
                                {(loan.approvalStatus === 'pending' || loan.status === 'pending') && (
                                  <>
                                    <button className="btn-primary" onClick={() => handleEditLoan(loan)} style={{ fontSize: '11px', padding: '4px 8px', background: '#1976d2', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      <Pencil size={11} /> Edit
                                    </button>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                      {(() => {
                                        const accepted  = allGuarantorsAccepted(loan);
                                        const pending   = hasPendingGuarantors(loan);
                                        // Button is active when: all rejected (admin override) OR all accepted
                                        // Button is disabled when: still waiting on guarantors
                                        const canApprove = danger || accepted;
                                        const btnColor   = danger ? '#f44336' : isTopUp ? '#7b1fa2' : '#4caf50';
                                        return (
                                          <>
                                            <button
                                              className="btn-primary"
                                              onClick={() => canApprove && handleApproveLoan(loan.id)}
                                              disabled={!canApprove}
                                              title={
                                                canApprove
                                                  ? (danger ? 'All guarantors rejected — will assign liability to Admin' : 'All guarantors accepted — ready to approve')
                                                  : `Waiting for ${loan.guarantors?.filter(g => g.approvalStatus === 'pending').length || 0} guarantor(s) to respond`
                                              }
                                              style={{
                                                fontSize: '11px', padding: '4px 8px',
                                                background: canApprove ? btnColor : '#bdbdbd',
                                                display: 'inline-flex', alignItems: 'center', gap: 4,
                                                cursor: canApprove ? 'pointer' : 'not-allowed',
                                                opacity: canApprove ? 1 : 0.7,
                                                border: 'none', borderRadius: '4px', color: 'white',
                                              }}
                                            >
                                              {danger
                                                ? <><AlertTriangle size={11} /> Approve</>
                                                : isTopUp
                                                  ? <><RefreshCw size={11} /> Approve Top-Up</>
                                                  : <><Check size={11} /> Approve</>}
                                            </button>
                                            {/* Waiting badge — shown when guarantors are still pending */}
                                            {pending && !danger && (
                                              <span style={{
                                                fontSize: '10px', color: '#e65100', fontWeight: 600,
                                                display: 'inline-flex', alignItems: 'center', gap: 3,
                                                marginTop: '2px',
                                              }}>
                                                <Clock size={10} /> Awaiting {loan.guarantors?.filter(g => g.approvalStatus === 'pending').length} response(s)
                                              </span>
                                            )}
                                          </>
                                        );
                                      })()}
                                      <AcceptedGuarantorPills loan={loan} />
                                    </div>
                                    <button className="btn-danger" onClick={() => openRejectModal(loan)} style={{ fontSize: '11px', padding: '4px 8px', background: '#f44336', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      <X size={11} /> Reject
                                    </button>
                                    <button className="btn-secondary" onClick={() => handleDeleteLoan(loan.id)} style={{ fontSize: '11px', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      <Trash2 size={11} /> Delete
                                    </button>
                                  </>
                                )}
                                {loan.approvalStatus === 'rejected' && (
                                  <button className="btn-secondary" onClick={() => handleDeleteLoan(loan.id)} style={{ fontSize: '11px', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <Trash2 size={11} /> Delete
                                  </button>
                                )}
                                {loan.approvalStatus === 'approved' && (
                                  <>
                                    {(loan.status === 'active' || loan.status === 'arrears') && (
                                      <button className="btn-primary" onClick={() => openPaymentModal(loan)} style={{ fontSize: '11px', padding: '4px 8px', background: '#4caf50', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                        <Banknote size={11} /> Payment
                                      </button>
                                    )}
                                    {loan.status === 'default'   && <span style={{ fontSize: '11px', padding: '4px 8px', background: '#f44336', color: 'white', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: 4 }}><AlertTriangle size={11} /> Defaulted</span>}
                                    {loan.status === 'paid'      && <span style={{ fontSize: '11px', padding: '4px 8px', background: '#4caf50', color: 'white', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: 4 }}><CheckCircle size={11} /> Completed</span>}
                                    {loan.status === 'topped_up' && <span style={{ fontSize: '11px', padding: '4px 8px', background: '#7b1fa2', color: 'white', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: 4 }}><RefreshCw size={11} /> Topped Up</span>}
                                    <button className="btn-secondary" onClick={() => { setSelectedLoan(loan); setShowDetailModal(true); }} style={{ fontSize: '11px', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      <Eye size={11} /> View
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ── Reject Modal ── */}
        {!isStaff && showRejectModal && selectedLoan && (
          <div className="modal-overlay" onClick={() => setShowRejectModal(false)}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <h2>Reject Loan Application</h2>
              <div style={{ background: '#f5f5f5', padding: '12px', borderRadius: '6px', marginBottom: '20px' }}>
                <p><strong>Borrower:</strong> {selectedLoan.member?.firstName} {selectedLoan.member?.lastName}</p>
                <p><strong>Amount:</strong> {fmt(selectedLoan.amount)}</p>
              </div>
              <div className="form-group">
                <label>Reason for Rejection *</label>
                <textarea value={rejectionReason} onChange={e => setRejectionReason(e.target.value)} rows="4" placeholder="Provide a clear reason..." required style={{ width: '100%', padding: '12px', border: '1px solid #ddd', borderRadius: '6px' }} />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowRejectModal(false)}>Cancel</button>
                <button type="button" className="btn-danger" onClick={handleRejectLoan} disabled={!rejectionReason.trim()}>Reject Loan</button>
              </div>
            </div>
          </div>
        )}

        {/* ── Payment Modal ── */}
        {!isStaff && showPaymentModal && selectedLoan && (
          <div className="modal-overlay" onClick={() => setShowPaymentModal(false)}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <h2>Record Loan Payment</h2>
              <div style={{ background: '#f5f5f5', padding: '12px', borderRadius: '6px', marginBottom: '20px' }}>
                <p><strong>Borrower:</strong> {selectedLoan.member?.firstName} {selectedLoan.member?.lastName}</p>
                <p><strong>Remaining Balance:</strong> {fmt(selectedLoan.remainingBalance)}</p>
              </div>
              <form onSubmit={handlePaymentSubmit}>
                <div className="form-group"><label>Payment Amount *</label><input type="number" value={paymentForm.amount} onChange={e => setPaymentForm({ ...paymentForm, amount: e.target.value })} required min="1" /></div>
                <div className="form-group"><label>Payment Date *</label><input type="date" value={paymentForm.paymentDate} onChange={e => setPaymentForm({ ...paymentForm, paymentDate: e.target.value })} required /></div>
                <div className="form-group">
                  <label>Payment Method *</label>
                  <select value={paymentForm.paymentMethod} onChange={e => setPaymentForm({ ...paymentForm, paymentMethod: e.target.value })} required>
                    <option value="">Select Method</option>
                    <option value="cash">Cash</option>
                    <option value="mpesa">M-Pesa</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div className="form-group"><label>Notes</label><textarea value={paymentForm.notes} onChange={e => setPaymentForm({ ...paymentForm, notes: e.target.value })} rows="3" /></div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowPaymentModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Record Payment</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Edit Modal ── */}
        {!isStaff && showEditModal && selectedLoan && (
          <div className="modal-overlay" onClick={() => setShowEditModal(false)}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <h2>Edit Loan Application</h2>
              <form onSubmit={handleEditSubmit}>
                <div className="form-group"><label>Loan Amount *</label><input type="number" value={editFormData.amount} onChange={e => setEditFormData({ ...editFormData, amount: e.target.value })} required min="1000" /></div>
                <div className="form-group"><label>Duration (months) *</label><input type="number" value={editFormData.durationMonths} onChange={e => setEditFormData({ ...editFormData, durationMonths: e.target.value })} required min="1" max="5" /></div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowEditModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Update Loan</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Detail Modal ── */}
        {showDetailModal && selectedLoan && (() => {
          const liveArrearsPenalty = calcLiveArrearsPenalty(selectedLoan);
          const baseRepayment      = Number(selectedLoan.totalRepayment || 0);
          const totalOutstanding   = baseRepayment + liveArrearsPenalty;
          const isInArrears        = selectedLoan.status === 'arrears' || selectedLoan.status === 'default';

          return (
            <div className="modal-overlay" onClick={() => setShowDetailModal(false)}>
              <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '680px', maxHeight: '90vh', overflowY: 'auto' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                  <div>
                    <h2 style={{ margin: 0, color: '#1a1a2e', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FileText size={20} /> Loan #{selectedLoan.id}
                      {selectedLoan.loanType === 'top_up' && (
                        <span style={{ marginLeft: '10px', padding: '3px 10px', background: '#f3e5f5', color: '#7b1fa2', borderRadius: '12px', fontSize: '13px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <RefreshCw size={12} /> Top-Up
                        </span>
                      )}
                    </h2>
                    <p style={{ margin: '4px 0 0', color: '#888', fontSize: '13px' }}>{selectedLoan.member?.firstName} {selectedLoan.member?.lastName}</p>
                  </div>
                  {(() => { const s = statusCfg(selectedLoan); return <span style={{ padding: '5px 14px', borderRadius: '20px', fontSize: '13px', fontWeight: 700, background: s.bg, color: s.color }}>{s.label}</span>; })()}
                </div>

                {allGuarantorsRejected(selectedLoan) && (
                  <div style={{ background: '#ffebee', border: '2px solid #f44336', borderRadius: '8px', padding: '12px 16px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <AlertTriangle size={20} color="#c62828" />
                    <div>
                      <strong style={{ color: '#c62828' }}>All guarantors have rejected this loan</strong>
                      <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#c62828' }}>If approved, full liability will be assigned to The Office (Admin).</p>
                    </div>
                  </div>
                )}

                {selectedLoan.loanType === 'top_up' && selectedLoan.previousBalance > 0 && (
                  <div style={{ background: '#f3e5f5', border: '2px solid #ce93d8', borderRadius: '8px', padding: '12px 16px', marginBottom: '16px' }}>
                    <strong style={{ color: '#7b1fa2', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <RefreshCw size={14} /> Top-Up Loan Breakdown
                    </strong>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#555' }}>New Loan Amount (Principal):</span><strong>{fmt(selectedLoan.amount)}</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#e65100' }}><span>+ Interest ({selectedLoan.interestRate}%):</span><strong>+ {fmt(Number(selectedLoan.amount) * Number(selectedLoan.interestRate) / 100)}</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#f57f17' }}><span>+ Transaction Fee:</span><strong>+ {fmt(txFee(selectedLoan))}</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #7b1fa2', paddingTop: '6px', fontWeight: 700, color: '#1565c0' }}><span>= New Loan Balance (Total Repayment):</span><strong style={{ fontSize: '15px' }}>{fmt(selectedLoan.totalRepayment)}</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #ce93d8', paddingTop: '6px', color: '#555' }}><span>Old Balance Cleared (on approval):</span><strong style={{ color: '#c62828' }}>− {fmt(selectedLoan.previousBalance)}</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2e7d32', fontWeight: 700 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Banknote size={13} /> Cash Disbursed to Member:</span>
                        <strong style={{ fontSize: '15px' }}>{fmt(Math.max(0, Number(selectedLoan.amount) - Number(selectedLoan.previousBalance)))}</strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* ── Summary cards row ── */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', marginBottom: '20px' }}>

                  {/* Cash to Member */}
                  <div style={{ background: '#e8f5e9', borderRadius: '10px', padding: '14px', border: '2px solid #a5d6a7' }}>
                    <div style={{ fontSize: '11px', color: '#555', fontWeight: 600, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Banknote size={13} /> Cash to Member
                    </div>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#2e7d32', marginTop: '4px' }}>
                      {selectedLoan.loanType === 'top_up' && selectedLoan.previousBalance > 0
                        ? fmt(Math.max(0, Number(selectedLoan.amount) - Number(selectedLoan.previousBalance)))
                        : fmt(Number(selectedLoan.amount))
                      }
                    </div>
                  </div>

                  {/* Total Repayment */}
                  <div style={{ background: '#e3f2fd', borderRadius: '10px', padding: '14px', border: '2px solid #90caf9' }}>
                    <div style={{ fontSize: '11px', color: '#555', fontWeight: 600, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Wallet size={13} /> Total Repayment
                    </div>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#1565c0', marginTop: '4px' }}>{fmt(baseRepayment)}</div>
                    <div style={{ fontSize: '11px', color: '#888', marginTop: '3px' }}>
                      Principal + {selectedLoan.interestRate}% interest + fee
                    </div>
                  </div>

                  {/* ── Total Outstanding — always shown ── */}
                  {/* Shows totalRepayment alone when no penalty, totalRepayment + penalty when in arrears/default */}
                  <div style={{
                    background: liveArrearsPenalty > 0
                      ? (selectedLoan.status === 'default' ? '#ffebee' : '#fff8e1')
                      : '#f3e5f5',
                    borderRadius: '10px', padding: '14px',
                    border: `2px solid ${liveArrearsPenalty > 0
                      ? (selectedLoan.status === 'default' ? '#f44336' : '#ffc107')
                      : '#ce93d8'}`,
                    position: 'relative',
                  }}>
                    {/* "Investment Loans Column" tag */}
                    <div style={{
                      position: 'absolute', top: '-1px', right: '10px',
                      background: '#7b1fa2', color: 'white',
                      fontSize: '9px', fontWeight: 700, letterSpacing: '0.05em',
                      padding: '2px 8px', borderRadius: '0 0 6px 6px',
                      display: 'inline-flex', alignItems: 'center', gap: 3,
                    }}>
                      <TrendingUp size={8} /> INVESTMENT LOANS COL
                    </div>
                    <div style={{ fontSize: '11px', color: '#555', fontWeight: 600, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5, marginTop: '8px' }}>
                      <TrendingUp size={13} color={liveArrearsPenalty > 0 ? (selectedLoan.status === 'default' ? '#b71c1c' : '#e65100') : '#7b1fa2'} />
                      Total Outstanding
                    </div>
                    <div style={{
                      fontSize: '24px', fontWeight: 900, marginTop: '4px',
                      color: liveArrearsPenalty > 0
                        ? (selectedLoan.status === 'default' ? '#b71c1c' : '#e65100')
                        : '#7b1fa2',
                    }}>
                      {fmt(totalOutstanding)}
                    </div>
                    {/* Breakdown */}
                    <div style={{ fontSize: '11px', color: '#888', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Loan + interest + fee</span>
                        <span style={{ fontWeight: 600, color: '#555' }}>{fmt(baseRepayment)}</span>
                      </div>
                      {liveArrearsPenalty > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: selectedLoan.status === 'default' ? '#b71c1c' : '#e65100' }}>
                          <span>+ Arrears penalty</span>
                          <span style={{ fontWeight: 700 }}>+ {fmt(liveArrearsPenalty)}</span>
                        </div>
                      )}
                      <div style={{
                        borderTop: `1px solid ${liveArrearsPenalty > 0 ? (selectedLoan.status === 'default' ? '#f44336' : '#ffc107') : '#ce93d8'}`,
                        paddingTop: '3px', display: 'flex', justifyContent: 'space-between', fontWeight: 700,
                      }}>
                        <span>= Total</span>
                        <span style={{ color: liveArrearsPenalty > 0 ? (selectedLoan.status === 'default' ? '#b71c1c' : '#e65100') : '#7b1fa2' }}>
                          {fmt(totalOutstanding)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ background: '#f9fafb', borderRadius: '8px', padding: '14px', marginBottom: '16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {[
                    ['Interest Rate',    `${selectedLoan.interestRate}%`],
                    ['Duration',         `${selectedLoan.durationMonths} month(s)`],
                    ['Transaction Fee',  fmt(txFee(selectedLoan))],
                    ['Applied On',       fd(selectedLoan.createdAt)],
                    ...(selectedLoan.approvalStatus === 'approved' ? [
                      ['Disbursed On',      fd(selectedLoan.disbursementDate)],
                      ['Due Date',          fd(selectedLoan.dueDate)],
                      ['Amount Paid',       fmt(selectedLoan.amountPaid)],
                      ['Remaining Balance', fmt(selectedLoan.remainingBalance)],
                      ...(selectedLoan.penaltyInterest > 0 ? [['Penalty Interest', fmt(selectedLoan.penaltyInterest)]] : []),
                      ...(isInArrears && liveArrearsPenalty > 0 ? [['Live Arrears Penalty', fmt(liveArrearsPenalty)]] : []),
                      ...(isInArrears ? [['Total Outstanding', fmt(totalOutstanding)]] : []),
                    ] : []),
                  ].map(([label, value]) => (
                    <div key={label}>
                      <div style={{ fontSize: '11px', color: '#888', textTransform: 'uppercase', fontWeight: 600 }}>{label}</div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: label === 'Total Outstanding' ? '#b71c1c' : label === 'Live Arrears Penalty' ? '#e65100' : '#1a1a2e', marginTop: '2px' }}>{value}</div>
                    </div>
                  ))}
                </div>

                {selectedLoan.guarantors?.length > 0 && (
                  <div style={{ marginBottom: '20px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: '#374151', marginBottom: '10px', paddingBottom: '6px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Users size={14} /> Guarantors
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {selectedLoan.guarantors.map((g, gi) => {
                        const name = g.guarantorId === -1 ? 'The Office' : g.guarantor ? `${g.guarantor.firstName} ${g.guarantor.lastName}` : `Guarantor #${gi + 1}`;
                        const sc = { accepted: { bg: '#e8f5e9', color: '#2e7d32' }, pending: { bg: '#fff8e1', color: '#e65100' }, rejected: { bg: '#ffebee', color: '#c62828' }, admin_override: { bg: '#e3f2fd', color: '#1565c0' } }[g.approvalStatus] || { bg: '#f5f5f5', color: '#777' };
                        return (
                          <span key={gi} style={{ padding: '5px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 600, background: sc.bg, color: sc.color, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            {g.guarantorId === -1 ? <Building2 size={11} /> : <Users size={11} />} {name} · {g.approvalStatus}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedLoan.payments?.length > 0 && (
                  <div style={{ marginBottom: '20px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: '#374151', marginBottom: '10px', paddingBottom: '6px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CreditCard size={14} /> Payment History ({selectedLoan.payments.length})
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '12px' }}>
                      <div style={{ background: '#e8f5e9', borderRadius: '8px', padding: '10px 12px', textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: '#555', fontWeight: 600, textTransform: 'uppercase' }}>Total Paid</div>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#2e7d32', marginTop: '2px' }}>{fmt(selectedLoan.payments.reduce((s, p) => s + Number(p.amount || 0), 0))}</div>
                      </div>
                      <div style={{ background: '#e3f2fd', borderRadius: '8px', padding: '10px 12px', textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: '#555', fontWeight: 600, textTransform: 'uppercase' }}>Remaining</div>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#1565c0', marginTop: '2px' }}>{fmt(selectedLoan.remainingBalance)}</div>
                      </div>
                      <div style={{ background: '#f3e5f5', borderRadius: '8px', padding: '10px 12px', textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: '#555', fontWeight: 600, textTransform: 'uppercase' }}>Payments</div>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#7b1fa2', marginTop: '2px' }}>{selectedLoan.payments.length}</div>
                      </div>
                    </div>
                    <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', overflow: 'hidden' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 1.5fr 2fr', background: '#f3f4f6', padding: '8px 14px' }}>
                        {['Date', 'Amount', 'Method', 'Notes'].map(h => (
                          <div key={h} style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: '#6b7280' }}>{h}</div>
                        ))}
                      </div>
                      {selectedLoan.payments
                        .slice().sort((a, b) => new Date(b.paymentDate) - new Date(a.paymentDate))
                        .map((p, pi) => (
                          <div key={pi} style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 1.5fr 2fr', padding: '10px 14px', alignItems: 'center', borderTop: '1px solid #f0f0f0', background: p.paymentMethod === 'top_up_clearance' ? '#f3e5f5' : pi % 2 === 0 ? 'white' : '#fafafa' }}>
                            <div style={{ fontSize: '13px', color: '#374151', fontWeight: 600 }}>{fd(p.paymentDate)}</div>
                            <div style={{ fontSize: '13px', fontWeight: 700, color: p.paymentMethod === 'top_up_clearance' ? '#7b1fa2' : '#2e7d32' }}>{fmt(p.amount)}</div>
                            <div>
                              <span style={{ fontSize: '11px', fontWeight: 600, textTransform: 'capitalize', padding: '2px 8px', borderRadius: '10px', background: p.paymentMethod === 'top_up_clearance' ? '#f3e5f5' : p.paymentMethod === 'mpesa' ? '#e8f5e9' : '#e3f2fd', color: p.paymentMethod === 'top_up_clearance' ? '#7b1fa2' : p.paymentMethod === 'mpesa' ? '#2e7d32' : '#1565c0', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                {p.paymentMethod === 'top_up_clearance' ? <><RefreshCw size={10} /> Top-Up</> : (p.paymentMethod || 'Cash')}
                              </span>
                            </div>
                            <div style={{ fontSize: '12px', color: '#888', fontStyle: p.notes ? 'normal' : 'italic' }}>{p.notes || '—'}</div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {selectedLoan.approvalStatus === 'approved' && (!selectedLoan.payments || selectedLoan.payments.length === 0) && (
                  <div style={{ background: '#f9fafb', borderRadius: '8px', padding: '16px', textAlign: 'center', color: '#888', marginBottom: '20px', border: '1px dashed #e5e7eb' }}>
                    <CreditCard size={24} style={{ marginBottom: 6, color: '#bbb' }} />
                    <div style={{ fontWeight: 600, color: '#555' }}>No payments recorded yet</div>
                    <div style={{ fontSize: '13px', marginTop: '4px' }}>Payments will appear here once recorded.</div>
                  </div>
                )}

                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowDetailModal(false)}>Close</button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </>
  );
};

export default Loans;