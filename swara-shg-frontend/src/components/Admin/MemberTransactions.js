import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { membersAPI, savingsAPI, loansAPI, depositsAPI, agmFeeAPI, statutoryAPI, seedCapitalAPI, chamaaAPI, finesAPI } from '../../Service/Api';
import Navbar from '../Navbar/navbar';
import './MemberTransactions.css';
import { Download, Printer, PiggyBank, FileText, X, Handshake, Search, AlertTriangle } from 'lucide-react';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const FINE_LABELS = { savings_late: 'Savings Fine', chamaa_late: 'Chamaa Fine', loan_arrears: 'Loan Arrears', loan_default: 'Loan Default' };

const TRANSACTION_FEE = 108;

// Financial year runs 1 Dec - 30 Nov (Nairobi). "Other" only counts deposits made in the current financial year,
// so it starts again from zero after the year-end reset (deposit history itself is kept untouched).
const financialYearStart = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit' })
    .formatToParts(new Date()).reduce((a, x) => ({ ...a, [x.type]: x.value }), {});
  const y = Number(p.year), m = Number(p.month);
  return new Date(Date.UTC(m === 12 ? y : y - 1, 11, 1) - 3 * 3600 * 1000); // 1 Dec 00:00 Nairobi
};

const MemberTransactions = () => {
  const [members, setMembers]               = useState([]);
  const [selectedMember, setSelectedMember] = useState(null);
  const [transactions, setTransactions]     = useState([]);
  const [memberLoans, setMemberLoans]       = useState([]);
  const [chamaaUnpaid, setChamaaUnpaid]     = useState(null); // null = not in chamaa, 0 = paid, N = unpaid months × contribution
  const [memberStats, setMemberStats]       = useState(null);
  const [guaranteedLoans, setGuaranteedLoans] = useState([]);
  const [fines, setFines]                   = useState([]);
  const [loading, setLoading]               = useState(false);
  const [filter, setFilter]                 = useState('all');
  const [memberSearch, setMemberSearch]     = useState('');

  useEffect(() => { fetchMembers(); }, []);

  const fetchMembers = async () => {
    try {
      const res = await membersAPI.getAll();
      setMembers(res.data.members || []);
    } catch (err) {
      console.error('Failed to fetch members:', err);
    }
  };

  const fetchMemberTransactions = async (memberId) => {
    if (!memberId) return;
    try {
      setLoading(true);
      setTransactions([]);
      setMemberLoans([]);
      setMemberStats(null);
      setChamaaUnpaid(null);
      setGuaranteedLoans([]);
      setFines([]);

      const year = new Date().getFullYear();

      const [memberRes, savingsRes, loansRes, depositRes, agmRes, statRes, seedRes, guaranteedRes, chamaaRes, finesRes] = await Promise.allSettled([
        membersAPI.getAll(),
        savingsAPI.getAll({ memberId }),
        loansAPI.getAll({ memberId }),
        depositsAPI.getSummary(memberId),
        agmFeeAPI.getAll(year),
        statutoryAPI.getAll(year),
        seedCapitalAPI.getByMember(memberId),
        loansAPI.getGuaranteedLoans(memberId),
        (() => { const n = new Date(); return chamaaAPI.getPaymentsReport(n.getMonth() + 1, n.getFullYear()); })(),
        finesAPI.getAll({ memberId }),
      ]);

      // All fines for this member (every year), newest first
      const memberFines = (finesRes.status === 'fulfilled' ? finesRes.value.data.fines || [] : [])
        .map(f => ({
          ...f, type: 'fine',
          date: f.createdAt || (f.year && f.month ? new Date(f.year, f.month - 1, 1) : null),
          description: `${FINE_LABELS[f.fineType] || String(f.fineType || 'Fine').replace(/_/g, ' ')}${f.month ? ` - ${MONTHS[f.month - 1]} ${f.year}` : ''} (${f.isPaid ? 'Paid' : 'Unpaid'})${f.notes ? ` - ${f.notes}` : ''}`,
          amount: Number(f.amount || 0), isCredit: false,
        }))
        .sort((a, b) => new Date(b.date) - new Date(a.date));
      setFines(memberFines);

      const member = memberRes.status === 'fulfilled'
        ? memberRes.value.data.members.find(m => m.id === parseInt(memberId))
        : null;
      setSelectedMember(member);

      // The backend adds every deposit's savings into ONE record per month (notes list each
      // "From deposit <code>"). Split that record back into the individual deposits so each
      // transaction shows on its own; whatever is left over (e.g. an admin's manual entry) stays as its own line.
      const distributedDeposits = depositRes.status === 'fulfilled'
        ? (depositRes.value.data.deposits || []).filter(d => d.depositStatus === 'distributed')
        : [];
      const depositByCode = {};
      distributedDeposits.forEach(d => { if (d.mpesaCode) depositByCode[String(d.mpesaCode).trim()] = d; });

      const savings = [];
      (savingsRes.status === 'fulfilled' ? savingsRes.value.data.savings || [] : []).forEach(s => {
        const total   = Number(s.amount) || 0;
        const notes   = String(s.notes || '');
        const codes   = [...notes.matchAll(/From deposit ([^;]+)/g)].map(m => m[1].trim());
        const matched = codes.map(c => depositByCode[c]).filter(d => d && Number(d.savingsAmount) > 0);
        const matchedSum = matched.reduce((sum, d) => sum + Number(d.savingsAmount), 0);

        // Each deposit that fed this month's record = its own transaction
        matched.forEach(d => savings.push({
          ...s, id: `${s.id}-dep${d.id}`, type: 'savings',
          date: d.createdAt || s.savingDate || s.paymentDate || s.createdAt,
          description: `Savings deposit - ${MONTHS[(s.month || 1) - 1]} ${s.year} (M-Pesa ${d.mpesaCode})`,
          amount: Number(d.savingsAmount), isCredit: true,
        }));

        // Anything not explained by a deposit (manual entries, or records with no deposit match)
        const rest = Math.round((total - matchedSum) * 100) / 100;
        if (matched.length === 0 || rest > 0.5) {
          const cleanNotes = notes.split(';').map(x => x.trim()).filter(x => x && !/^From deposit /.test(x)).join('; ');
          savings.push({
            ...s, type: 'savings',
            date: s.savingDate || s.paymentDate || s.createdAt,
            description: `Savings deposit - ${cleanNotes || (matched.length ? 'Other savings entry' : 'Regular savings')}`,
            amount: matched.length === 0 ? total : rest, isCredit: true,
          });
        }
      });

      const loansData = loansRes.status === 'fulfilled' ? loansRes.value.data.loans || [] : [];
      setMemberLoans(loansData);

      const loans = loansData.map(loan => ({
        ...loan, type: 'loan',
        date: loan.disbursementDate || loan.createdAt,
        description: `Loan ${loan.approvalStatus === 'rejected' ? '(Rejected)' : 'disbursement'} - ${loan.durationMonths} months @ ${loan.interestRate}%`,
        amount: Number(loan.amount), isCredit: false,
      }));

      let payments = [];
      for (const loan of loansData) {
        if (loan.payments?.length > 0) {
          payments = [...payments, ...loan.payments.map(p => ({
            ...p, type: 'payment',
            date: p.paymentDate || p.createdAt,
            description: `Loan payment for Loan #${loan.id} - ${p.notes || p.paymentMethod}`,
            amount: Number(p.amount), isCredit: true,
          }))];
        }
      }

      // A paid fine becomes a credit line (the original debit is dropped)
      const finePayments = memberFines.filter(f => f.isPaid).map(f => ({
        ...f, id: `${f.id}-paid`, isCredit: true,
        date: f.paidAt || f.paymentDate || f.updatedAt || f.date,
        description: f.description.replace(/\((Paid|Unpaid)\)/, '(Payment received)'),
      }));
      // Paid fines appear only as the credit; only unpaid fines stay as a debit
      const allTransactions = [...savings, ...loans, ...payments, ...memberFines.filter(f => !f.isPaid), ...finePayments];
      allTransactions.sort((a, b) => new Date(b.date) - new Date(a.date));
      setTransactions(allTransactions);

      // Guaranteed loans
      const guaranteed = guaranteedRes.status === 'fulfilled'
        ? guaranteedRes.value.data.guaranteedLoans || []
        : [];
      setGuaranteedLoans(guaranteed);

      const distributed = distributedDeposits;
      const fyStart = financialYearStart();
      const depositOther = distributed
        .filter(d => new Date(d.createdAt) >= fyStart)
        .reduce((s, d) => s + Number(d.othersAmount || 0), 0);

      const liveSeedCapital = seedRes.status === 'fulfilled'
        ? Number(seedRes.value.data?.totalSeedCapital || 0)
        : 0;
      const depositSeedCapital = distributed.reduce((s, d) => s + Number(d.seedCapitalAmount || 0), 0);
      const seedCapital = liveSeedCapital > 0 ? liveSeedCapital : depositSeedCapital;

      const agmMembers = agmRes.status === 'fulfilled' ? agmRes.value.data.members || [] : [];
      const agmRecord  = agmMembers.find(m => String(m.id) === String(memberId));
      const agmFee     = agmRecord ? Number(agmRecord.totalThisYear || 0) : 0;

      const statMembers = statRes.status === 'fulfilled' ? statRes.value.data.members || [] : [];
      const statRecord  = statMembers.find(m => String(m.id) === String(memberId));

      // Process chamaa payments report — determine paid/unpaid for current month
      // Response: { details: [{ id, hasActiveChamaa, paid, isLate, amount, slots, status }] }
      if (chamaaRes.status === 'fulfilled') {
        const details   = chamaaRes.value.data.details || [];
        const memberIdN = parseInt(memberId);
        const memberRow = details.find(d => Number(d.id) === memberIdN);

        if (!memberRow || !memberRow.hasActiveChamaa) {
          // Member not in any active chamaa cycle
          setChamaaUnpaid(null);
        } else if (memberRow.paid) {
          // Paid this month — show amount paid (positive)
          setChamaaUnpaid(0);
        } else {
          // Not paid — calculate how many months overdue × contribution per slot
          // slots[] each have the cycle's expected contribution
          // Use the report month to count months since cycle started
          const slots        = memberRow.slots || [];
          const CONTRIBUTION = 2030; // default per slot per month
          const totalSlots   = slots.length || 1;

          // 1 missed month per slot for the current report month.
          // Each subsequent month this runs, the accumulation grows automatically.
          const totalUnpaid = totalSlots * CONTRIBUTION;

          setChamaaUnpaid(totalUnpaid);
        }
      } else {
        setChamaaUnpaid(null);
      }

      setMemberStats({
        totalSavings:       Number(member?.total_savings || member?.totalSavings || 0),
        seedCapital,
        agmFee,
        savingsFine:        Number(statRecord?.savingsFine        || 0),
        chamaaFine:         Number(statRecord?.chamaaFine         || 0),
        cautionaryFee:      Number(statRecord?.cautionaryFee      || 0),
        guarantorDeduction: Number(statRecord?.guarantorDeduction || 0),
        other:              Number(statRecord?.other || 0) || depositOther,
      });

    } catch (err) {
      console.error('Failed to fetch transactions:', err);
      alert('Failed to load member transactions');
    } finally {
      setLoading(false);
    }
  };

  // Calculate guarantor liability per loan
  const calcGuarantorLiability = (loan) => {
    const principal          = Number(loan.amount || 0);
    const interestRate       = Number(loan.interestRate || 0);
    const requiredGuarantors = principal < 80000 ? 3 : 5;
    const totalRepayment     = principal + (principal * interestRate / 100) + TRANSACTION_FEE;
    const oneShare           = principal / 3;
    const reduced            = totalRepayment - oneShare;
    return Math.ceil(reduced / requiredGuarantors);
  };

  const getFilteredTransactions = () =>
    filter === 'fines' ? fines : filter === 'all' ? transactions : transactions.filter(t => t.type === filter);

  const formatCurrency = (amount) =>
    new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', minimumFractionDigits: 0 }).format(amount || 0);

  const formatDate = (dateString) => {
    if (!dateString) return '—';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const exportToCSV = () => {
    if (!selectedMember) return;
    const headers = ['Date', 'Type', 'Description', 'Debit', 'Credit'];
    const rows = getFilteredTransactions().map(t => [
      formatDate(t.date), t.type,
      `"${(t.description || '').replace(/"/g, '""')}"`,
      t.isCredit ? '' : t.amount,
      t.isCredit ? t.amount : '',
    ]);
    const csv = [
      [`Member: ${selectedMember.firstName} ${selectedMember.lastName}`],
      [`Phone: ${selectedMember.phone}`],
      [`Generated: ${new Date().toLocaleString()}`],
      [], [headers.join(',')],
      ...rows.map(r => r.join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = window.URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `transactions-${selectedMember.firstName}-${selectedMember.lastName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportToPDF = () => {
    if (!selectedMember) return;
    const win    = window.open('', '_blank');
    const fmtNum = (v) => new Intl.NumberFormat('en-KE', { minimumFractionDigits: 0 }).format(v || 0);
    const typeColor = { savings: '#1976d2', loan: '#c62828', payment: '#2e7d32', fine: '#e65100' };
    const filtered  = getFilteredTransactions();

    const tbodyRows = filtered.map((t, i) => `
      <tr style="background:${i % 2 === 0 ? 'white' : '#f9f9f9'}">
        <td>${formatDate(t.date)}</td>
        <td><span style="padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;background:${typeColor[t.type]}22;color:${typeColor[t.type]}">${t.type}</span></td>
        <td style="text-align:left">${t.description}</td>
        <td style="color:#c62828;font-weight:600">${!t.isCredit ? fmtNum(t.amount) : ''}</td>
        <td style="color:#2e7d32;font-weight:600">${t.isCredit ? fmtNum(t.amount) : ''}</td>
      </tr>`).join('');

    win.document.write(`<!DOCTYPE html><html><head>
      <title>Transactions - ${selectedMember.firstName} ${selectedMember.lastName}</title>
      <style>
        body { font-family:Arial,sans-serif; font-size:11px; margin:20px; color:#1a1a2e; }
        h1   { font-size:17px; margin-bottom:2px; }
        table { width:100%; border-collapse:collapse; }
        th   { background:#1a1a2e; color:white; padding:7px 8px; text-align:center; font-size:10px; }
        td   { padding:6px 8px; border-bottom:1px solid #e0e0e0; text-align:center; }
        @media print { @page { size:landscape; } }
      </style>
    </head><body>
      <h1>Transaction History — ${selectedMember.firstName} ${selectedMember.lastName}</h1>
      <p style="color:#666;margin:0 0 16px">Phone: ${selectedMember.phone} &nbsp;·&nbsp; ${filtered.length} records &nbsp;·&nbsp; Generated: ${new Date().toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' })}</p>
      <table>
        <thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Debit</th><th>Credit</th></tr></thead>
        <tbody>${tbodyRows}</tbody>
      </table>
      <script>window.onload=()=>{window.print();}</script>
    </body></html>`);
    win.document.close();
  };

  const filteredTransactions = getFilteredTransactions();

  // ── Loan status style — includes rejected ─────────────────────
  const loanStatusStyle = (loan) => {
    if (loan.approvalStatus === 'rejected') return { bg: '#ffebee', color: '#c62828', label: 'Rejected' };
    if (loan.approvalStatus === 'pending')  return { bg: '#fff3e0', color: '#e65100', label: 'Pending'  };
    if (loan.status === 'paid')      return { bg: '#e8f5e9', color: '#2e7d32', label: 'Paid'      };
    if (loan.status === 'active')    return { bg: '#e3f2fd', color: '#1565c0', label: 'Active'    };
    if (loan.status === 'arrears')   return { bg: '#fff8e1', color: '#e65100', label: 'Arrears'   };
    if (loan.status === 'default')   return { bg: '#ffebee', color: '#c62828', label: 'Default'   };
    if (loan.status === 'topped_up') return { bg: '#f3e5f5', color: '#7b1fa2', label: 'Topped Up' };
    return { bg: '#f5f5f5', color: '#777', label: loan.status || 'Pending' };
  };

  // Guaranteed loan status badge colours
  const guaranteedStatusStyle = (status) => {
    if (status === 'paid')    return { bg: '#e8f5e9', color: '#2e7d32', label: 'Paid'    };
    if (status === 'active')  return { bg: '#e3f2fd', color: '#1565c0', label: 'Active'  };
    if (status === 'arrears') return { bg: '#fff8e1', color: '#e65100', label: 'Arrears' };
    if (status === 'default') return { bg: '#ffebee', color: '#c62828', label: 'Default' };
    return { bg: '#f5f5f5', color: '#777', label: status || 'Unknown' };
  };

  return (
    <>
      <Navbar />
      <div className="member-transactions-container">
        <div className="page-header">
          <Link to="/admin/dashboard" style={{ color: '#1976d2', textDecoration: 'none', fontSize: '14px' }}>← Dashboard</Link>
          <h1>Member Transactions</h1>
          <p>View complete transaction history for any member</p>
        </div>

        {/* ── Member Search + Select ── */}
        <div style={{ background: 'white', borderRadius: '12px', padding: '20px', marginBottom: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#555', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Search Member
          </label>

          {/* Search input */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: '10px',
            background: '#f8f9fa', border: '2px solid #e0e0e0',
            borderRadius: '10px', padding: '10px 14px',
            marginBottom: '12px', transition: 'border-color 0.2s',
          }}>
            <Search size={16} color="#1976d2" style={{ flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Type name or phone number to search…"
              value={memberSearch}
              onChange={e => setMemberSearch(e.target.value)}
              style={{
                flex: 1, border: 'none', outline: 'none',
                fontSize: '14px', background: 'transparent',
                color: '#1a1a2e', fontWeight: 500,
              }}
              autoComplete="off"
            />
            {memberSearch && (
              <button
                onClick={() => setMemberSearch('')}
                style={{ background: '#e0e0e0', border: 'none', cursor: 'pointer', padding: '3px 6px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', color: '#555', fontWeight: 600 }}>
                <X size={11} /> Clear
              </button>
            )}
          </div>

          {/* Search results list — shown when typing */}
          {memberSearch.trim() ? (
            (() => {
              const results = members.filter(m =>
                `${m.firstName} ${m.lastName}`.toLowerCase().includes(memberSearch.toLowerCase()) ||
                (m.phone || '').includes(memberSearch)
              );
              return results.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#c62828', margin: '0', padding: '10px 0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  ⚠ No members found for "{memberSearch}"
                </p>
              ) : (
                <div style={{ border: '1px solid #e0e0e0', borderRadius: '8px', overflow: 'hidden', maxHeight: '240px', overflowY: 'auto' }}>
                  <p style={{ fontSize: '11px', color: '#888', padding: '6px 12px', margin: 0, background: '#f9f9f9', borderBottom: '1px solid #eee' }}>
                    {results.length} result{results.length !== 1 ? 's' : ''} — click to select
                  </p>
                  {results.map((m, i) => (
                    <div
                      key={m.id}
                      onClick={() => { fetchMemberTransactions(m.id); setMemberSearch(''); }}
                      style={{
                        padding: '10px 14px', cursor: 'pointer',
                        background: selectedMember?.id === m.id ? '#e3f2fd' : i % 2 === 0 ? 'white' : '#fafafa',
                        borderBottom: '1px solid #f0f0f0',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        transition: 'background 0.15s',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f0f7ff'}
                      onMouseLeave={e => e.currentTarget.style.background = selectedMember?.id === m.id ? '#e3f2fd' : i % 2 === 0 ? 'white' : '#fafafa'}
                    >
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: '#1a1a2e' }}>
                          {m.firstName} {m.lastName}
                        </div>
                        <div style={{ fontSize: '12px', color: '#888', marginTop: '2px' }}>{m.phone || '—'}</div>
                      </div>
                      {selectedMember?.id === m.id && (
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#1565c0', background: '#e3f2fd', padding: '2px 8px', borderRadius: '10px' }}>
                          Selected
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()
          ) : (
            /* Default dropdown when not searching */
            <div className="member-selector" style={{ margin: 0 }}>
              <label>Select Member:</label>
              <select
                onChange={(e) => fetchMemberTransactions(e.target.value)}
                value={selectedMember?.id || ''}
              >
                <option value="">-- Select a Member --</option>
                {members.map(m => (
                  <option key={m.id} value={m.id}>{m.firstName} {m.lastName} - {m.phone}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {selectedMember && (
          <>
            <div className="member-info-card">
              <h3>{selectedMember.firstName} {selectedMember.lastName}</h3>
              <p>Phone: {selectedMember.phone}</p>
              <p>Member Since: {formatDate(selectedMember.dateJoined)}</p>
            </div>

            {memberStats && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', margin: '20px 0' }}>

                {/* Financial Summary card */}
                <div style={{ background: 'white', borderRadius: '12px', padding: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', borderTop: '4px solid #1976d2' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#1976d2', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <PiggyBank size={15} /> Financial Summary
                  </div>
                  {[
                    { label: 'Total Savings',       value: memberStats.totalSavings,       color: '#1976d2' },
                    { label: 'Seed Capital',         value: memberStats.seedCapital,        color: '#388e3c' },
                    { label: 'AGM Fee',              value: memberStats.agmFee,             color: '#7b1fa2' },
                    { label: 'Savings Fines',        value: memberStats.savingsFine,        color: '#e65100' },
                    { label: 'Chamaa Fines',         value: memberStats.chamaaFine,         color: '#ad1457' },

                    { label: 'Cautionary Fee',       value: memberStats.cautionaryFee,      color: '#f57c00' },
                    { label: 'Guarantor Deduction',  value: memberStats.guarantorDeduction, color: '#00695c' },
                    { label: 'Other',                value: memberStats.other,              color: '#455a64' },
                  ].map(row => (
                    <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #f5f5f5' }}>
                      <span style={{ fontSize: '12px', color: '#666' }}>{row.label}</span>
                      <span style={{ fontSize: '13px', fontWeight: 600, color: row.color }}>{formatCurrency(row.value)}</span>
                    </div>
                  ))}

                  {/* Chamaa this month — shows for all chamaa members */}
                  {chamaaUnpaid !== null && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #f5f5f5' }}>
                      <span style={{ fontSize: '12px', color: '#666' }}>Chamaa</span>
                      {chamaaUnpaid === 0 ? (
                        // Paid — show green "Paid"
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          fontSize: '12px', fontWeight: 700,
                          padding: '2px 10px', borderRadius: '10px',
                          background: '#e8f5e9', color: '#2e7d32',
                        }}>
                          Paid
                        </span>
                      ) : (
                        // Unpaid — show negative amount in red
                        <span style={{ fontSize: '13px', fontWeight: 700, color: '#c62828' }}>
                          -{formatCurrency(chamaaUnpaid)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Loan cards */}
                {memberLoans.length === 0 ? (
                  <div style={{ background: 'white', borderRadius: '12px', padding: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', borderTop: '4px solid #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#aaa', fontSize: '13px' }}>
                    No loans found
                  </div>
                ) : memberLoans.map((loan) => {
                  const st         = loanStatusStyle(loan);
                  const isRejected = loan.approvalStatus === 'rejected';
                  const balance    = Number(loan.remainingBalance ?? (
                    Number(loan.amount) + (Number(loan.amount) * Number(loan.interestRate || 0) / 100)
                    + Number(loan.penaltyInterest || 0) - Number(loan.total_paid || loan.amountPaid || 0)
                  ));
                  const progress = loan.amount > 0
                    ? Math.min(100, Math.round(((Number(loan.total_paid || loan.amountPaid || 0)) / (Number(loan.amount) * (1 + Number(loan.interestRate || 0) / 100))) * 100))
                    : 0;

                  return (
                    <div key={loan.id} style={{ background: 'white', borderRadius: '12px', padding: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', borderTop: `4px solid ${st.color}`, opacity: isRejected ? 0.85 : 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: '#1a1a2e', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <FileText size={14} /> Loan #{loan.id}
                          {loan.loanType === 'top_up' && (
                            <span style={{ fontSize: '10px', fontWeight: 700, background: '#f3e5f5', color: '#7b1fa2', padding: '1px 6px', borderRadius: '8px', marginLeft: '4px' }}>
                              Top-Up
                            </span>
                          )}
                        </span>
                        <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700, background: st.bg, color: st.color, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {isRejected && <X size={10} />}
                          {st.label}
                        </span>
                      </div>

                      {isRejected && loan.rejectionReason && (
                        <div style={{ background: '#ffebee', border: '1px solid #ef9a9a', borderRadius: '8px', padding: '8px 12px', marginBottom: '12px', fontSize: '12px', color: '#c62828', display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                          <X size={13} style={{ marginTop: '1px', flexShrink: 0 }} />
                          <span><strong>Rejection reason:</strong> {loan.rejectionReason}</span>
                        </div>
                      )}

                      {[
                        { label: 'Principal',     value: formatCurrency(loan.amount),                                color: '#1a1a2e' },
                        { label: 'Interest Rate', value: `${loan.interestRate || 0}%`,                              color: '#555', raw: true },
                        { label: 'Duration',      value: `${loan.durationMonths || '—'} months`,                   color: '#555', raw: true },
                        { label: 'Applied On',    value: formatDate(loan.createdAt),                                color: '#555', raw: true },
                        ...(!isRejected ? [
                          { label: 'Disbursed',   value: formatDate(loan.disbursementDate),                        color: '#555', raw: true },
                          { label: 'Due Date',    value: formatDate(loan.dueDate),                                 color: loan.isOverdue ? '#c62828' : '#555', raw: true },
                          { label: 'Amount Paid', value: formatCurrency(loan.total_paid || loan.amountPaid || 0),  color: '#2e7d32' },
                          { label: 'Balance',     value: formatCurrency(balance),                                  color: balance > 0 ? '#c62828' : '#2e7d32' },
                        ] : []),
                      ].map(row => (
                        <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #f5f5f5' }}>
                          <span style={{ fontSize: '12px', color: '#666' }}>{row.label}</span>
                          <span style={{ fontSize: '13px', fontWeight: 600, color: row.color }}>{row.value}</span>
                        </div>
                      ))}

                      {loan.guarantors && loan.guarantors.length > 0 && (
                        <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #f0f0f0' }}>
                          <div style={{ fontSize: '11px', color: '#888', marginBottom: '6px', fontWeight: 600 }}>GUARANTORS</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {loan.guarantors.map((g, gi) => {
                              const name = g.guarantorId === -1
                                ? 'The Office'
                                : g.guarantor
                                  ? `${g.guarantor.firstName} ${g.guarantor.lastName}`
                                  : `Guarantor #${gi + 1}`;
                              const statusColors = {
                                accepted:       { bg: '#e8f5e9', color: '#2e7d32' },
                                pending:        { bg: '#fff8e1', color: '#e65100' },
                                rejected:       { bg: '#ffebee', color: '#c62828' },
                                admin_override: { bg: '#e3f2fd', color: '#1565c0' },
                              };
                              const sc = statusColors[g.approvalStatus] || { bg: '#f5f5f5', color: '#777' };
                              return (
                                <span key={g.id || gi} style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 600, background: sc.bg, color: sc.color, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  {g.approvalStatus === 'rejected' && <X size={9} />}
                                  {name}
                                  <span style={{ opacity: 0.7, fontSize: '10px' }}>· {g.approvalStatus === 'admin_override' ? 'override' : g.approvalStatus}</span>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {!isRejected && (
                        <div style={{ marginTop: '12px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#888', marginBottom: '4px' }}>
                            <span>Repayment progress</span>
                            <span>{progress}%</span>
                          </div>
                          <div style={{ background: '#f0f0f0', borderRadius: '6px', height: '7px', overflow: 'hidden' }}>
                            <div style={{ width: `${progress}%`, height: '100%', background: progress >= 100 ? '#2e7d32' : '#1976d2', borderRadius: '6px', transition: 'width 0.4s' }} />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}


            {/* Controls */}
            <div className="controls">
              <div className="filter-buttons">
                <button className={filter === 'all'          ? 'active' : ''} onClick={() => setFilter('all')}>All ({transactions.length})</button>
                <button className={filter === 'savings'      ? 'active' : ''} onClick={() => setFilter('savings')}>Savings ({transactions.filter(t => t.type === 'savings').length})</button>
                <button className={filter === 'loan'         ? 'active' : ''} onClick={() => setFilter('loan')}>Loans ({transactions.filter(t => t.type === 'loan').length})</button>
                <button className={filter === 'payment'      ? 'active' : ''} onClick={() => setFilter('payment')}>Payments ({transactions.filter(t => t.type === 'payment').length})</button>
                <button className={filter === 'fines'        ? 'active' : ''} onClick={() => setFilter('fines')}>Fines ({fines.length})</button>
                <button className={filter === 'guarantorship'? 'active' : ''} onClick={() => setFilter('guarantorship')}>Guarantorship ({guaranteedLoans.length})</button>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn-export" onClick={exportToCSV} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Download size={14} /> CSV
                </button>
                <button className="btn-export" onClick={exportToPDF} style={{ background: '#c62828', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Printer size={14} /> PDF
                </button>
              </div>
            </div>

            {loading ? (
              <div className="loading">Loading transactions...</div>
            ) : filter === 'fines' ? (

              /* ── Fines tab: every fine for this member ── */
              fines.length === 0 ? (
                <div className="no-transactions"><p>No fines for this member</p></div>
              ) : (
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><AlertTriangle size={13} /> Date</th>
                        <th>Type</th><th>For</th><th>Amount</th><th>Status</th><th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fines.map((f, index) => (
                        <tr key={`fine-${f.id}-${index}`}>
                          <td>{formatDate(f.date)}</td>
                          <td>
                            <span style={{ background: '#fff3e0', color: '#e65100', padding: '3px 10px', borderRadius: '10px', fontWeight: 700, fontSize: '11px', display: 'inline-block' }}>
                              {FINE_LABELS[f.fineType] || String(f.fineType || 'Fine').replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td>{f.month ? `${MONTHS[f.month - 1]} ${f.year}` : (f.year || '—')}</td>
                          <td style={{ fontWeight: 700, color: '#c62828' }}>{formatCurrency(f.amount)}</td>
                          <td>
                            <span style={{ background: f.isPaid ? '#e8f5e9' : '#ffebee', color: f.isPaid ? '#2e7d32' : '#c62828', padding: '3px 10px', borderRadius: '10px', fontWeight: 700, fontSize: '11px', display: 'inline-block' }}>
                              {f.isPaid ? 'Paid' : 'Unpaid'}
                            </span>
                          </td>
                          <td style={{ fontSize: '12px', color: '#666', textAlign: 'left' }}>{f.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#f5f5f5', fontWeight: 700 }}>
                        <td colSpan="3">Total ({fines.length} fine{fines.length !== 1 ? 's' : ''})</td>
                        <td style={{ color: '#c62828' }}>{formatCurrency(fines.reduce((s, f) => s + f.amount, 0))}</td>
                        <td colSpan="2" style={{ fontSize: '12px', color: '#c62828' }}>
                          Unpaid: {formatCurrency(fines.filter(f => !f.isPaid).reduce((s, f) => s + f.amount, 0))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )

            ) : filter === 'guarantorship' ? (

              /* ── Guarantorship tab ── */
              guaranteedLoans.length === 0 ? (
                <div className="no-transactions"><p>Not guaranteeing any loans</p></div>
              ) : (
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ display:'inline-flex', alignItems:'center', gap:5 }}>
                          <Handshake size={13} /> Loan ID
                        </th>
                        <th>Borrower</th>
                        <th>Loan Amount</th>
                        <th>Date Accepted</th>
                        <th>My Liability</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {guaranteedLoans.map((loan, index) => {
                        const liability = calcGuarantorLiability(loan);
                        const st        = guaranteedStatusStyle(loan.status);
                        return (
                          <tr key={`guaranteed-${loan.loanId}-${index}`}>
                            <td style={{ fontWeight: 700, color: '#1a1a2e' }}>
                              #{loan.loanId}
                            </td>
                            <td style={{ fontWeight: 600 }}>
                              {loan.borrowerName || '—'}
                            </td>
                            <td style={{ fontWeight: 700, color: '#1565c0' }}>
                              {formatCurrency(loan.amount)}
                            </td>
                            <td>
                              {/* disbursementDate is when the loan was approved/accepted */}
                              {formatDate(loan.disbursementDate) || '—'}
                            </td>
                            <td>
                              <span style={{
                                background: '#e0f2f1', color: '#00695c',
                                padding: '3px 10px', borderRadius: '10px',
                                fontWeight: 700, fontSize: '12px',
                                display: 'inline-block',
                              }}>
                                {formatCurrency(liability)}
                              </span>
                            </td>
                            <td>
                              <span style={{
                                background: st.bg, color: st.color,
                                padding: '3px 10px', borderRadius: '10px',
                                fontWeight: 700, fontSize: '11px',
                                display: 'inline-block',
                              }}>
                                {st.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#f5f5f5', fontWeight: 700 }}>
                        <td colSpan="4">Total Liability ({guaranteedLoans.length} loan{guaranteedLoans.length !== 1 ? 's' : ''})</td>
                        <td>
                          <span style={{ color: '#00695c', fontWeight: 800 }}>
                            {formatCurrency(guaranteedLoans.reduce((s, l) => s + calcGuarantorLiability(l), 0))}
                          </span>
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )

            ) : filteredTransactions.length === 0 ? (
              <div className="no-transactions"><p>No transactions found</p></div>
            ) : (
              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th><th>Type</th><th>Description</th><th>Debit</th><th>Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTransactions.map((t, index) => {
                      const isRejectedLoan = t.type === 'loan' && t.approvalStatus === 'rejected';
                      return (
                        <tr key={`${t.type}-${t.id}-${index}`} style={isRejectedLoan ? { opacity: 0.65, background: '#fff5f5' } : {}}>
                          <td>{formatDate(t.date)}</td>
                          <td>
                            <span className={`type-badge ${t.type}`} style={isRejectedLoan ? { textDecoration: 'line-through' } : {}}>
                              {t.type}
                            </span>
                            {isRejectedLoan && (
                              <span style={{ marginLeft: '4px', fontSize: '10px', fontWeight: 700, background: '#ffebee', color: '#c62828', padding: '1px 6px', borderRadius: '8px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <X size={9} /> Rejected
                              </span>
                            )}
                          </td>
                          <td style={isRejectedLoan ? { color: '#999' } : {}}>{t.description}</td>
                          <td className="amount debit" style={isRejectedLoan ? { textDecoration: 'line-through', color: '#ccc' } : {}}>{!t.isCredit && formatCurrency(t.amount)}</td>
                          <td className="amount credit">{t.isCredit && formatCurrency(t.amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};

export default MemberTransactions;