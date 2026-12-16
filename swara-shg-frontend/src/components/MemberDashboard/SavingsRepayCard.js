import React, { useState, useEffect, useCallback } from 'react';
import { loansAPI } from '../../Service/Api';
import { Wallet, ShieldCheck, Banknote, AlertTriangle } from 'lucide-react';

const fc = (n) => `KES ${Math.round(Number(n || 0)).toLocaleString('en-KE')}`;

// Shows how much of the member's savings can pay a loan (savings minus unpaid seed capital,
// unpaid AGM fee and what they stand liable for as a guarantor) and lets the member pay their own loan from it.
const SavingsRepayCard = ({ memberId, onPaid }) => {
  const [info, setInfo]       = useState(null);
  const [loans, setLoans]     = useState([]);
  const [error, setError]     = useState('');
  const [modal, setModal]     = useState(null);   // loan being paid
  const [amount, setAmount]   = useState('');
  const [busy, setBusy]       = useState(false);
  const [msg, setMsg]         = useState('');

  let role = '';
  try { role = JSON.parse(localStorage.getItem('user') || '{}').role || ''; } catch { /* ignore */ }
  const isOwner = !['admin', 'staff'].includes(role);

  const load = useCallback(async () => {
    try {
      setError('');
      const [a, l] = await Promise.all([
        loansAPI.getSavingsAvailability(memberId),
        loansAPI.getAll({ memberId }),
      ]);
      setInfo(a.data);
      setLoans((l.data.loans || []).filter((x) =>
        x.approvalStatus === 'approved' && ['active', 'arrears', 'default'].includes(x.status) && Number(x.remainingBalance) > 0));
    } catch (e) {
      setError(e.response?.data?.message || 'Could not load savings availability');
    }
  }, [memberId]);

  useEffect(() => { if (memberId) load(); }, [memberId, load]);

  if (error) return (
    <section className="section">
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Wallet size={18} /> Pay Loan from Savings</h2>
      <p style={{ color: '#c62828', fontSize: 13 }}>{error}. If this says "not found", the backend loan routes for savings are not deployed yet.</p>
    </section>
  );
  if (!info) return null;

  const open = (loan) => {
    setMsg('');
    setModal(loan);
    setAmount(String(Math.min(info.available, Math.round(Number(loan.remainingBalance)))));
  };

  const submit = async () => {
    setBusy(true); setMsg('');
    try {
      const res = await loansAPI.payFromSavings(modal.id, Number(amount));
      setModal(null);
      await load();
      if (onPaid) onPaid();
      alert(res.data.message);
    } catch (e) { setMsg(e.response?.data?.message || 'Payment failed'); }
    finally { setBusy(false); }
  };

  const box = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 14, flex: '1 1 170px' };

  return (
    <section className="section">
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Wallet size={18} /> Pay Loan from Savings</h2>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={box}><div style={{ fontSize: 12, color: '#666' }}>Total savings</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{fc(info.totalSavings)}</div></div>
        <div style={{ ...box, borderColor: info.held > 0 ? '#ffb74d' : '#e5e7eb' }}>
          <div style={{ fontSize: 12, color: '#666', display: 'flex', alignItems: 'center', gap: 4 }}><ShieldCheck size={13} /> Kept in savings (not usable)</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#e65100' }}>{fc(info.held)}</div>
          <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>
            <div>{info.seedIsNew ? `Seed capital (target ${fc(info.seedRequired)}):` : `Seed capital this year (${fc(info.seedRequired)} yearly, 1 Dec – 30 Nov):`} {info.seedDue > 0 ? <span style={{ color: '#e65100' }}>{info.seedPaid > 0 ? `${fc(info.seedPaid)} paid, ${fc(info.seedDue)} remaining` : `${fc(info.seedDue)} due`}</span> : <span style={{ color: '#2e7d32' }}>Paid ✓</span>}</div>
            <div>AGM fee this year: {info.agmDue > 0 ? <span style={{ color: '#e65100' }}>{fc(info.agmDue)} due</span> : <span style={{ color: '#2e7d32' }}>Paid ✓</span>}</div>
            {info.liability > 0 && <div>Guarantor liability: {fc(info.liability)}</div>}
          </div>
        </div>
        <div style={{ ...box, borderColor: '#66bb6a', background: '#f1f8e9' }}>
          <div style={{ fontSize: 12, color: '#555' }}>Available to pay a loan</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#2e7d32' }}>{fc(info.available)}</div></div>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#fff8e1', border: '1px solid #ffe082', borderRadius: 8, padding: '10px 12px', fontSize: 12, color: '#8d6e63', marginBottom: 12 }}>
        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1, color: '#e65100' }} />
        <span><strong>Please note:</strong> You forfeit all the dividend portion the savings earned by offsetting your loan using the savings.</span>
      </div>

      {/* {info.guarantees.length > 0 && (
        <div style={{ fontSize: 12, color: '#666', marginBottom: 12 }}>
          Your share if these loans are not repaid:
          {info.guarantees.map((g) => (
            <div key={g.loanId}>• {g.borrowerName}: {fc(g.liability)} (balance {fc(g.outstanding)} ÷ {g.guarantors} guarantor{g.guarantors === 1 ? '' : 's'})</div>
          ))}
        </div>
      )} */}

      {loans.length === 0 ? <p className="no-data">You have no loan to pay.</p> : loans.map((loan) => (
        <div key={loan.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', border: '1px solid #e5e7eb', borderRadius: 8, padding: '10px 14px', marginBottom: 8 }}>
          <div>
            <strong>Loan {loan.loanId || loan.id}</strong> · balance {fc(loan.remainingBalance)}
            {loan.status === 'default' && <span style={{ color: '#c62828', marginLeft: 8, fontSize: 12 }}><AlertTriangle size={12} /> Default</span>}
          </div>
          {isOwner && (
            <button className="btn-primary" disabled={info.available <= 0} onClick={() => open(loan)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: info.available <= 0 ? 0.5 : 1 }}>
              <Banknote size={14} /> Pay with my savings
            </button>
          )}
        </div>
      ))}

      {modal && (
        <div className="modal-overlay" onClick={() => !busy && setModal(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h2>Pay loan from savings</h2>
            <p>Balance: <strong>{fc(modal.remainingBalance)}</strong> · Available from savings: <strong>{fc(info.available)}</strong></p>
            <div className="form-group">
              <label>Amount (KES)</label>
              <input type="number" min="1" max={Math.min(info.available, Math.round(Number(modal.remainingBalance)))}
                value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <p style={{ fontSize: 12, color: '#666' }}>This amount is taken out of your savings and paid straight to the loan. It cannot be undone.</p>
            <p style={{ fontSize: 12, color: '#e65100', fontWeight: 600 }}>Please note: You forfeit all the dividend portion the savings earned by offsetting your loan using the savings.</p>
            {msg && <p style={{ color: '#c62828', fontSize: 13 }}>{msg}</p>}
            <div className="modal-actions">
              <button className="btn-secondary" disabled={busy} onClick={() => setModal(null)}>Cancel</button>
              <button className="btn-primary" disabled={busy || !(Number(amount) > 0)} onClick={submit}>{busy ? 'Paying…' : 'Confirm payment'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default SavingsRepayCard;