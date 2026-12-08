import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../Navbar/navbar';
import { yearEndAPI } from '../../Service/Api';
import '../MembersManagementAdmin/Members.css';
import { Archive, AlertTriangle, CheckCircle, ArrowLeft, Eye, X } from 'lucide-react';

const fc = (n) => `KES ${Math.round(Number(n || 0)).toLocaleString('en-KE')}`;
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fdate = (d) => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' }) : '—';

const TABS = [
  { key: 'savings',   label: 'Savings',  cols: [['Member', (r, n) => n[r.memberId] || r.memberId], ['Amount', (r) => fc(r.amount)], ['Month', (r) => r.month ? `${MONTHS[r.month - 1]} ${r.year}` : r.year], ['Notes', (r) => r.notes || '—']] },
  { key: 'fines',     label: 'Fines',    cols: [['Member', (r, n) => n[r.memberId] || r.memberId], ['Type', (r) => r.fineType], ['Amount', (r) => fc(r.amount)], ['Month', (r) => r.month ? `${MONTHS[r.month - 1]} ${r.year}` : r.year], ['Status', (r) => r.isPaid ? 'Paid' : 'Unpaid']] },
  { key: 'loans',     label: 'Loans',    cols: [['Member', (r, n) => n[r.memberId] || r.memberId], ['Amount', (r) => fc(r.amount)], ['Paid', (r) => fc(r.amountPaid)], ['Balance', (r) => fc(r.remainingBalance)], ['Status', (r) => r.status]] },
  { key: 'investments', label: 'Investments', cols: [['Year', (r) => r.year], ['Month', (r) => r.month === 0 ? 'Principal' : (MONTHS[r.month - 1] || r.month)],
      ...[4, 5, 6, 7, 8, 9, 10].map((i) => [`Inv ${i}`, (r) => fc(r[`investment${i}Amount`])])] },
  { key: 'statutory', label: 'Statutory', cols: [['Member', (r, n) => n[r.memberId] || r.memberId], ['Year', (r) => r.year], ['Statutory', (r) => fc(r.statutoryFee)], ['Guarantor', (r) => fc(r.guarantorDeduction)], ['Other', (r) => fc(r.other)]] },
  { key: 'chamaaContributions', label: 'Chamaa', cols: [['Slot', (r) => r.participantId], ['Amount', (r) => fc(r.amount)], ['Month', (r) => r.month ? `${MONTHS[r.month - 1]} ${r.year}` : r.year], ['Paid', (r) => r.paymentDate ? fdate(r.paymentDate) : '—']] },
  { key: 'agmFees',   label: 'AGM Fees', cols: [['Member', (r, n) => n[r.memberId] || r.memberId], ['Amount', (r) => fc(r.amount)], ['Year', (r) => r.year], ['Source', (r) => r.source || '—']] },
];

const YearEnd = () => {
  const [preview, setPreview]   = useState(null);
  const [archives, setArchives] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');
  const [typed, setTyped]       = useState('');
  const [busy, setBusy]         = useState(false);
  const [view, setView]         = useState(null);
  const [tab, setTab]           = useState('savings');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [p, a] = await Promise.all([yearEndAPI.preview(), yearEndAPI.archives()]);
      setPreview(p.data); setArchives(a.data.archives || []);
    } catch (e) { setError(e.response?.data?.message || e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const close = async () => {
    if (!window.confirm(`Close ${preview.label}? Everything is archived first, then the live figures are reset to zero.`)) return;
    setBusy(true);
    try { const r = await yearEndAPI.close(); alert(r.data.message); setTyped(''); await load(); }
    catch (e) { alert(e.response?.data?.message || 'Failed to close the year'); }
    finally { setBusy(false); }
  };

  const zeroChamaa = async () => {
    if (!window.confirm('Archive and zero all chamaa contributions and chamaa fines up to 30 November?')) return;
    setBusy(true);
    try { const r = await yearEndAPI.zeroChamaa(); alert(r.data.message); await load(); }
    catch (e) { alert(e.response?.data?.message || 'Failed to zero chamaa'); }
    finally { setBusy(false); }
  };

  const open = async (id) => {
    try { setView((await yearEndAPI.getArchive(id)).data); setTab('savings'); }
    catch (e) { alert(e.response?.data?.message || 'Failed to open archive'); }
  };

  const S = preview?.summary;
  const card = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 14 };

  return (
    <>
      <Navbar />
      <div className="admin-container">
        <Link to="/admin/dashboard" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#1976d2', textDecoration: 'none', fontSize: 14 }}><ArrowLeft size={14} /> Dashboard</Link>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Archive size={24} /> Year-End Reset &amp; Archive</h1>
        <p style={{ color: '#666', fontSize: 13, marginTop: 0 }}>The financial year runs 1 December to 30 November. Closing a year saves a read-only copy, then starts the new year at zero. Seed capital is never changed.</p>

        {loading ? <div className="loading">Loading…</div> : error ? <div style={{ color: '#c62828' }}>{error}</div> : (
          <>
            {preview.chamaaLeft && (preview.chamaaLeft.contributions > 0 || preview.chamaaLeft.fines > 0) && (
              <div style={{ ...card, borderColor: '#ffb300', marginBottom: 20 }}>
                <h3 style={{ margin: '0 0 8px' }}>Chamaa still to be zeroed</h3>
                <p style={{ margin: '0 0 10px', fontSize: 13 }}>
                  {preview.chamaaLeft.contributions} contribution(s) · {fc(preview.chamaaLeft.contributionsTotal)} and {preview.chamaaLeft.fines} chamaa fine(s) · {fc(preview.chamaaLeft.finesTotal)} are still live. They are archived first, then removed.
                </p>
                <button className="btn-primary" disabled={busy} onClick={zeroChamaa} style={{ background: '#c62828' }}>Zero chamaa and chamaa fines</button>
              </div>
            )}
            <div style={{ ...card, borderColor: preview.alreadyClosed ? '#66bb6a' : '#ffb300', marginBottom: 20 }}>
              <h3 style={{ margin: '0 0 8px' }}>{preview.label}</h3>
              {preview.alreadyClosed ? (
                <p style={{ color: '#2e7d32', display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><CheckCircle size={16} /> This year is already closed and archived.</p>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10, marginBottom: 12 }}>
                    <div style={card}><small>Savings balance to reset</small><div style={{ fontWeight: 800, fontSize: 18 }}>{fc(S.savingsBalance)}</div></div>
                    <div style={card}><small>Fines to reset</small><div style={{ fontWeight: 800, fontSize: 18 }}>{S.counts.fines} · {fc(S.finesTotal)}</div></div>
                    <div style={card}><small>Chamaa contributions to reset</small><div style={{ fontWeight: 800, fontSize: 18 }}>{S.counts.chamaaContributions || 0} · {fc(S.chamaaTotal || 0)}</div></div>
                    <div style={card}><small>Loans to reset</small><div style={{ fontWeight: 800, fontSize: 18 }}>{S.counts.loans}</div></div>
                    <div style={card}><small>AGM / statutory / investments</small><div style={{ fontWeight: 800, fontSize: 18 }}>{S.counts.agmFees} / {S.counts.statutory} / {S.counts.investments}</div></div>
                    <div style={{ ...card, background: '#f1f8e9', borderColor: '#66bb6a' }}><small>Seed capital (kept)</small><div style={{ fontWeight: 800, fontSize: 18, color: '#2e7d32' }}>{fc(S.seedCapitalKept)}</div></div>
                  </div>

                  {(S.openLoans.count > 0 || S.unpaidFines.count > 0 || S.pendingLoans > 0) && (
                    <div style={{ background: '#ffebee', border: '2px solid #f44336', borderRadius: 8, padding: 12, marginBottom: 12, color: '#b71c1c', fontSize: 13 }}>
                      <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}><AlertTriangle size={15} /> These will be zeroed too:</strong>
                      <ul style={{ margin: '6px 0 0 18px' }}>
                        {S.openLoans.count > 0 && <li>{S.openLoans.count} loan(s) still open, balance {fc(S.openLoans.balance)}</li>}
                        {S.pendingLoans > 0 && <li>{S.pendingLoans} pending loan application(s)</li>}
                        {S.unpaidFines.count > 0 && <li>{S.unpaidFines.count} unpaid fine(s), {fc(S.unpaidFines.total)}</li>}
                      </ul>
                    </div>
                  )}
                  <p style={{ fontSize: 12, color: '#666' }}>Do the AGM bulk deduction first, if it is still pending: the reset clears savings. Deposits history, chamaa cycles and registration fees are kept.</p>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type CLOSE YEAR to enable"
                      style={{ padding: '8px 12px', border: '1px solid #ddd', borderRadius: 6, width: 220 }} />
                    <button className="btn-primary" disabled={typed !== 'CLOSE YEAR' || busy} onClick={close}
                      style={{ background: '#c62828', opacity: typed !== 'CLOSE YEAR' || busy ? 0.5 : 1 }}>
                      {busy ? 'Closing…' : 'Close year and reset to zero'}
                    </button>
                  </div>
                </>
              )}
            </div>

            <h2>Previous years</h2>
            {archives.length === 0 ? <p className="no-data">No year has been closed yet.</p> : (
              <div className="table-container"><table>
                <thead><tr><th>Year</th><th>Closed on</th><th>Savings</th><th>Fines</th><th>Loans</th><th></th></tr></thead>
                <tbody>{archives.map((a) => (
                  <tr key={a.id}><td><strong>{a.label}</strong></td><td>{fdate(a.closed_at)}</td>
                    <td>{fc(a.summary.savingsBalance)}</td><td>{a.summary.counts.fines}</td><td>{a.summary.counts.loans}</td>
                    <td><button className="btn-secondary" onClick={() => open(a.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Eye size={12} /> View</button></td></tr>
                ))}</tbody></table></div>
            )}
          </>
        )}

        {view && (
          <div className="modal-overlay" onClick={() => setView(null)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 900, width: '95%', maxHeight: '90vh', overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0 }}>{view.label} (archived, read-only)</h2>
                <button className="btn-secondary" onClick={() => setView(null)}><X size={14} /></button>
              </div>
              <div style={{ display: 'flex', gap: 8, margin: '12px 0', flexWrap: 'wrap' }}>
                {TABS.map((t) => <button key={t.key} className={`btn-${tab === t.key ? 'primary' : 'secondary'}`} onClick={() => setTab(t.key)}>{t.label} ({(view.data[t.key] || []).length})</button>)}
              </div>
              {(() => {
                const t = TABS.find((x) => x.key === tab); const rows = view.data[tab] || [];
                return rows.length === 0 ? <p className="no-data">No records</p> : (
                  <div className="table-container"><table>
                    <thead><tr>{t.cols.map(([h]) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>{rows.map((r, i) => <tr key={i}>{t.cols.map(([h, f]) => <td key={h}>{String(f(r, view.memberNames))}</td>)}</tr>)}</tbody>
                  </table></div>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    </>
  );
};

export default YearEnd;