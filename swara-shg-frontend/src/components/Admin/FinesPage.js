import React, { useState, useEffect, useRef } from 'react';
import { useLocation, Link } from 'react-router-dom';
import Navbar from '../Navbar/navbar';
import { finesAPI } from '../../Service/Api';
import MissedSavingsFines from './MissedSavingsFines';
import MissedChamaaFines from './MissedChamaaFines';
import { useIsStaff } from '../Protected Route/Protectedroute';
import '../MembersManagementAdmin/Members.css';
import {
  AlertTriangle, PiggyBank, RefreshCw, Check, X, Trash2,
  CheckCircle, ArrowLeft, Banknote, Download, FileText, FileSpreadsheet, ChevronDown,
} from 'lucide-react';

// Backfill panels are switched off after the year-end reset. Set to true to bring them back.
const SHOW_MISSED_FINE_PANELS = false;

const POLL_INTERVAL_MS = 15_000;

const FinesPage = () => {
  const isStaff  = useIsStaff();
  const location = useLocation();
  const params   = new URLSearchParams(location.search);
  const defaultType = params.get('type') || 'all';

  const [fines, setFines]         = useState([]);
  const [activeTab, setActiveTab] = useState(defaultType);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState('');
  const [stats, setStats]         = useState({
    savingsFineTotal: 0, chamaaFineTotal: 0,
    unpaidFinesCount: 0,
  });

  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshing, setRefreshing]   = useState(false);

  const pollRef = useRef(null);
  const [exportOpen, setExportOpen] = useState(null); // fine type whose menu is open

  useEffect(() => {
    const close = () => setExportOpen(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const fetchFines = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      const res = await finesAPI.getAll();
      setFines(res.data.fines || []);
      setLastUpdated(new Date());
    } catch (err) {
      console.error('Failed to fetch fines:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const fetchStats = async () => {
    try {
      const res = await finesAPI.getStats();
      setStats(res.data);
    } catch (err) {
      console.error('Failed to fetch fines stats:', err);
    }
  };

  const refreshAll = async (silent = false) => {
    await Promise.all([fetchFines(silent), fetchStats()]);
  };

  useEffect(() => {
    refreshAll(false);
    pollRef.current = setInterval(() => { refreshAll(true); }, POLL_INTERVAL_MS);
    return () => clearInterval(pollRef.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMarkPaid = async (id) => {
    if (!window.confirm('Mark this fine as paid?')) return;
    try {
      await finesAPI.markPaid(id);
      refreshAll(true);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to mark fine as paid');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this fine record?')) return;
    try {
      await finesAPI.delete(id);
      refreshAll(true);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete fine');
    }
  };

  const fmt = (n) =>
    new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', minimumFractionDigits: 0 }).format(n || 0);

  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  const filtered = fines.filter(f => {
    const matchesTab = activeTab === 'all' || f.fineType === activeTab;
    const name = `${f.member?.firstName} ${f.member?.lastName}`.toLowerCase();
    return matchesTab && name.includes(search.toLowerCase());
  });

  const tabTotal = filtered.reduce((s, f) => s + Number(f.amount || 0), 0);

  const TYPE_LABELS = {
    savings_late: 'Savings Fines', chamaa_late: 'Chamaa Fines',
    loan_arrears: 'Arrears Fines', loan_default: 'Default Fines',
  };

  const rowsFor = (type) => fines
    .filter(f => f.fineType === type)
    .map(f => ({
      member: `${f.member?.firstName || ''} ${f.member?.lastName || ''}`.trim(),
      amount: Number(f.amount || 0),
      period: f.month ? `${MONTHS[f.month - 1]} ${f.year}` : String(f.year || ''),
      status: f.isPaid ? 'Paid' : 'Unpaid',
      notes:  f.notes || '',
    }));

  const stamp = () => new Date().toISOString().slice(0, 10);

  const exportCSV = (type) => {
    const rows = rowsFor(type);
    if (rows.length === 0) { alert(`No ${TYPE_LABELS[type].toLowerCase()} to export`); return; }
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['#', 'Member', 'Amount (KES)', 'Month / Year', 'Status', 'Notes'].map(esc).join(',')];
    rows.forEach((r, i) => lines.push([i + 1, r.member, r.amount, r.period, r.status, r.notes].map(esc).join(',')));
    lines.push(['', 'TOTAL', rows.reduce((t, r) => t + r.amount, 0), '', '', ''].map(esc).join(','));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${type}-fines-${stamp()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  };

  const exportPDF = (type) => {
    const rows = rowsFor(type);
    if (rows.length === 0) { alert(`No ${TYPE_LABELS[type].toLowerCase()} to export`); return; }
    const h = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const total = rows.reduce((t, r) => t + r.amount, 0);
    const unpaid = rows.filter(r => r.status === 'Unpaid').reduce((t, r) => t + r.amount, 0);
    const body = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${h(r.member)}</td><td style="text-align:right">${r.amount.toLocaleString('en-KE')}</td><td>${h(r.period)}</td><td>${r.status}</td><td>${h(r.notes)}</td></tr>`).join('');
    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to download the PDF'); return; }
    w.document.write(`<!doctype html><html><head><title>${TYPE_LABELS[type]} ${stamp()}</title>
      <style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{font-size:20px;margin:0}p{color:#666;font-size:12px}
      table{width:100%;border-collapse:collapse;font-size:12px;margin-top:14px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}
      th{background:#f0f0f0}tfoot td{font-weight:bold;background:#fafafa}</style></head><body>
      <h1>Swara SHG — ${TYPE_LABELS[type]}</h1>
      <p>Generated ${new Date().toLocaleString('en-KE')} · ${rows.length} record(s)</p>
      <table><thead><tr><th>#</th><th>Member</th><th>Amount (KES)</th><th>Month / Year</th><th>Status</th><th>Notes</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot><tr><td colspan="2">Total</td><td style="text-align:right">${total.toLocaleString('en-KE')}</td><td colspan="3">Unpaid: KES ${unpaid.toLocaleString('en-KE')}</td></tr></tfoot></table>
      <script>window.onload=function(){window.print();}</script></body></html>`);
    w.document.close();
  };

  const ExportCard = ({ type, bg, border, color, label, value }) => {
    const open = exportOpen === type;
    return (
      <div style={{ position:'relative' }}>
        <div role="button" tabIndex={0}
          onClick={(e) => { e.stopPropagation(); setExportOpen(open ? null : type); }}
          style={{ background:bg, border:`2px solid ${border}`, borderRadius:'10px', padding:'18px', cursor:'pointer' }}>
          <p style={{ margin:'0 0 4px', color:'#555', fontSize:'13px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            {label} <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, color }}><Download size={12} /><ChevronDown size={12} /></span>
          </p>
          <p style={{ margin:0, fontSize:'22px', fontWeight:'bold', color }}>{value}</p>
        </div>
        {open && (
          <div onClick={(e) => e.stopPropagation()}
            style={{ position:'absolute', top:'calc(100% + 6px)', left:0, right:0, zIndex:20, background:'#fff', border:'1px solid #ddd', borderRadius:8, boxShadow:'0 4px 14px rgba(0,0,0,0.15)', overflow:'hidden' }}>
            <div style={{ padding:'8px 12px', fontSize:12, color:'#888', borderBottom:'1px solid #eee' }}>
              Download {TYPE_LABELS[type].toLowerCase()} ({fines.filter(f => f.fineType === type).length})
            </div>
            <button onClick={() => { exportCSV(type); setExportOpen(null); }}
              style={{ display:'flex', alignItems:'center', gap:8, width:'100%', padding:'10px 12px', border:'none', background:'#fff', cursor:'pointer', fontSize:13, textAlign:'left' }}>
              <FileSpreadsheet size={15} color="#2e7d32" /> CSV (Excel)
            </button>
            <button onClick={() => { exportPDF(type); setExportOpen(null); }}
              style={{ display:'flex', alignItems:'center', gap:8, width:'100%', padding:'10px 12px', border:'none', borderTop:'1px solid #f0f0f0', background:'#fff', cursor:'pointer', fontSize:13, textAlign:'left' }}>
              <FileText size={15} color="#c62828" /> PDF
            </button>
          </div>
        )}
      </div>
    );
  };

  const FineTypeBadge = ({ fineType }) => {
    const cfg = {
      savings_late: { bg:'#fff3e0', color:'#e65100', border:'#ff9800', icon:<PiggyBank size={11} />, label:'Savings'  },
      chamaa_late:  { bg:'#fce4ec', color:'#880e4f', border:'#e91e63', icon:<RefreshCw size={11} />, label:'Chamaa'   },
      loan_arrears: { bg:'#fff8e1', color:'#e65100', border:'#ffc107', icon:<Banknote size={11} />,  label:'Arrears'  },
      loan_default: { bg:'#ffebee', color:'#b71c1c', border:'#f44336', icon:<AlertTriangle size={11} />, label:'Default' },
    }[fineType] || { bg:'#f5f5f5', color:'#555', border:'#ccc', icon:null, label: fineType };

    return (
      <span style={{
        padding:'3px 10px', borderRadius:'12px', fontSize:'12px', fontWeight:'600',
        background: cfg.bg, color: cfg.color, border:`1px solid ${cfg.border}`,
        display:'inline-flex', alignItems:'center', gap:5,
      }}>
        {cfg.icon} {cfg.label}
      </span>
    );
  };

  return (
    <>
      <Navbar />
      <div className="admin-container">

        {/* Page Header */}
        <div className="page-header">
          <div>
            <Link to="/admin/dashboard" style={{ display:'inline-flex', alignItems:'center', gap:'4px', color:'#1976d2', textDecoration:'none', fontSize:'14px' }}>
              <ArrowLeft size={14} /> Dashboard
            </Link>
            <h1 style={{ display:'flex', alignItems:'center', gap:8, margin:'6px 0 0' }}>
              <AlertTriangle size={24} /> Member Fines
            </h1>
          </div>

          <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
            {lastUpdated && (
              <span style={{ fontSize:'12px', color:'#888' }}>
                {refreshing ? (
                  <span style={{ display:'inline-flex', alignItems:'center', gap:4 }}>
                    <RefreshCw size={12} style={{ animation:'spin 1s linear infinite' }} /> Updating…
                  </span>
                ) : `Updated ${lastUpdated.toLocaleTimeString()}`}
              </span>
            )}
            <button onClick={() => refreshAll(true)} disabled={refreshing}
              style={{ padding:'6px 12px', borderRadius:'6px', border:'1px solid #ddd', background:'#fff', cursor:'pointer', display:'inline-flex', alignItems:'center', gap:5, fontSize:'13px', color:'#555' }}>
              <RefreshCw size={14} style={refreshing ? { animation:'spin 1s linear infinite' } : {}} /> Refresh
            </button>
            <input type="text" placeholder="Search member…" value={search} onChange={e => setSearch(e.target.value)}
              style={{ padding:'8px 14px', borderRadius:'6px', border:'1px solid #ddd', fontSize:'14px', width:'220px' }} />
          </div>
        </div>

        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>

        {/* Backfill panels switched off after the year-end reset. Set to true to bring them back. */}
        {SHOW_MISSED_FINE_PANELS && !isStaff && <MissedSavingsFines onApplied={() => refreshAll(true)} />}
        {SHOW_MISSED_FINE_PANELS && !isStaff && <MissedChamaaFines onApplied={() => refreshAll(true)} />}

        {/* Stats cards */}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(160px, 1fr))', gap:'16px', marginBottom:'24px' }}>

          <ExportCard type="savings_late" bg="#fff3e0" border="#ff9800" color="#e65100" label="Savings Fines" value={fmt(stats.savingsFineTotal)} />
          <ExportCard type="chamaa_late"  bg="#fce4ec" border="#e91e63" color="#880e4f" label="Chamaa Fines"  value={fmt(stats.chamaaFineTotal)} />
          <ExportCard type="loan_arrears" bg="#fff8e1" border="#ffc107" color="#e65100" label="Arrears Fines"
            value={fmt(fines.filter(f => f.fineType === 'loan_arrears').reduce((t, f) => t + Number(f.amount || 0), 0))} />
          <ExportCard type="loan_default" bg="#ffebee" border="#f44336" color="#b71c1c" label="Default Fines"
            value={fmt(fines.filter(f => f.fineType === 'loan_default').reduce((t, f) => t + Number(f.amount || 0), 0))} />

          {/* Unpaid Fines */}
          <div style={{ background:'#ffebee', border:'2px solid #f44336', borderRadius:'10px', padding:'18px' }}>
            <p style={{ margin:'0 0 4px', color:'#555', fontSize:'13px' }}>Unpaid Fines</p>
            <p style={{ margin:0, fontSize:'22px', fontWeight:'bold', color:'#b71c1c' }}>{stats.unpaidFinesCount}</p>
          </div>

        </div>

        {/* Tabs */}
        <div style={{ display:'flex', gap:'10px', marginBottom:'16px', flexWrap:'wrap' }}>
          {[
            { key:'all',          label:`All (${fines.length})` },
            { key:'savings_late', label:`Savings (${fines.filter(f => f.fineType === 'savings_late').length})` },
            { key:'chamaa_late',  label:`Chamaa (${fines.filter(f => f.fineType === 'chamaa_late').length})` },
            { key:'loan_arrears', label:`Arrears (${fines.filter(f => f.fineType === 'loan_arrears').length})` },
            { key:'loan_default', label:`Default (${fines.filter(f => f.fineType === 'loan_default').length})` },
          ].map(({ key, label }) => (
            <button key={key} onClick={() => setActiveTab(key)}
              className={`btn-${activeTab === key ? 'primary' : 'secondary'}`}>
              {label}
            </button>
          ))}
        </div>

        {/* Table */}
        {loading ? <div className="loading">Loading fines…</div> : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Member Name</th>
                  <th>Fine Type</th>
                  <th>Amount</th>
                  <th>Month / Year</th>
                  <th>Status</th>
                  <th>Notes</th>
                  {!isStaff && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={isStaff ? 7 : 8} style={{ textAlign:'center', padding:'40px' }}>
                      No fines found
                    </td>
                  </tr>
                ) : filtered.map((f, i) => (
                  <tr key={f.id} style={{ background: f.isPaid ? 'rgba(76,175,80,0.06)' : undefined, transition:'background 0.4s ease' }}>
                    <td>{i + 1}</td>
                    <td><strong>{f.member?.firstName} {f.member?.lastName}</strong></td>
                    <td><FineTypeBadge fineType={f.fineType} /></td>
                    <td style={{ fontWeight:'bold', color:'#c62828' }}>{fmt(f.amount)}</td>
                    <td>{MONTHS[(f.month || 1) - 1]} {f.year}</td>
                    <td>
                      {f.isPaid ? (
                        <span style={{ background:'#e8f5e9', color:'#2e7d32', padding:'3px 10px', borderRadius:'12px', fontSize:'12px', fontWeight:'600', display:'inline-flex', alignItems:'center', gap:4 }}>
                          <Check size={11} /> Paid
                        </span>
                      ) : (
                        <span style={{ background:'#ffebee', color:'#c62828', padding:'3px 10px', borderRadius:'12px', fontSize:'12px', fontWeight:'600', display:'inline-flex', alignItems:'center', gap:4 }}>
                          <X size={11} /> Unpaid
                        </span>
                      )}
                    </td>
                    <td style={{ fontSize:'13px', color:'#666', maxWidth:'200px' }}>{f.notes || '—'}</td>
                    {!isStaff && (
                      <td>
                        <div style={{ display:'flex', gap:'6px' }}>
                          {!f.isPaid && (
                            <button className="btn-primary" onClick={() => handleMarkPaid(f.id)}
                              style={{ fontSize:'11px', padding:'4px 8px', background:'#4caf50', display:'inline-flex', alignItems:'center', gap:4 }}>
                              <CheckCircle size={11} /> Mark Paid
                            </button>
                          )}
                          <button className="btn-secondary" onClick={() => handleDelete(f.id)}
                            style={{ fontSize:'11px', padding:'4px 8px', display:'inline-flex', alignItems:'center', gap:4 }}>
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              {filtered.length > 0 && (
                <tfoot>
                  <tr style={{ background:'#f5f5f5', fontWeight:'bold' }}>
                    <td colSpan="3">Total ({filtered.length} records)</td>
                    <td style={{ color:'#c62828' }}>{fmt(tabTotal)}</td>
                    <td colSpan={isStaff ? 3 : 4}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </>
  );
};

export default FinesPage;