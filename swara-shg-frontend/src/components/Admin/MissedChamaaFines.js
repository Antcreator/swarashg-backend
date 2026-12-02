import React, { useState, useEffect } from 'react';
import { chamaaFinesAPI } from '../../Service/Api';
import { AlertTriangle, RefreshCw } from 'lucide-react';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// Admin panel: preview and apply KES 500 fines for members who missed the savings deadline.
const MissedChamaaFines = ({ onApplied }) => {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try { setPreview((await chamaaFinesAPI.missedPreview()).data); }
    catch (e) {
      console.error('Missed chamaa preview failed:', e);
      setError(`${e.response?.status || ''} ${e.response?.data?.message || e.message}`.trim());
    }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return <div style={{ padding:12, color:'#880e4f', fontSize:13 }}>Loading missed chamaa fines…</div>;
  if (error || !preview) return (
    <div style={{ background:'#ffebee', border:'2px solid #f44336', borderRadius:10, padding:14, marginBottom:24, fontSize:13, color:'#b71c1c' }}>
      Could not load missed chamaa fines: {error || 'no data'}.
      <button onClick={load} style={{ marginLeft:10, padding:'4px 10px', cursor:'pointer' }}>Retry</button>
    </div>
  );

  const pending = preview.months.filter((m) => !m.alreadyProcessed);
  const totalCount = pending.reduce((s, m) => s + m.count, 0);
  const totalAmt = pending.reduce((s, m) => s + m.total, 0);
  const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;

  const apply = async () => {
    if (!window.confirm(`Fine ${totalCount} missed chamaa contribution(s) — ${fmt(totalAmt)} in total? Each month can only be applied once.`)) return;
    setApplying(true);
    try {
      const res = await chamaaFinesAPI.missedApply();
      alert(res.data.message);
      await load();
      if (onApplied) onApplied();
    } catch (e) { alert(e.response?.data?.message || 'Failed to apply fines'); }
    finally { setApplying(false); }
  };

  return (
    <div style={{ background:'#fce4ec', border:'2px solid #e91e63', borderRadius:10, padding:18, marginBottom:24 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:10 }}>
        <div>
          <h3 style={{ margin:0, display:'flex', alignItems:'center', gap:8, color:'#880e4f' }}>
            <RefreshCw size={18} /> Missed chamaa fines (KES {preview.fineAmount} per slot per month)
          </h3>
          <p style={{ margin:'4px 0 0', fontSize:13, color:'#555' }}>
            Each chamaa slot owes one contribution a month, due by the 10th. A slot with no contribution
            after the deadline is fined. Counted from {MONTHS[preview.from.month - 1]} {preview.from.year}.
          </p>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button onClick={load} style={{ padding:'6px 12px', borderRadius:6, border:'1px solid #ddd', background:'#fff', cursor:'pointer' }}>
            <RefreshCw size={13} />
          </button>
          {pending.length > 0 && (
            <button onClick={apply} disabled={applying || totalCount === 0}
              style={{ padding:'8px 16px', borderRadius:6, border:'none', background:'#880e4f', color:'#fff', fontWeight:600, cursor:'pointer', opacity: applying ? 0.6 : 1 }}>
              {applying ? 'Applying…' : `Apply ${totalCount} fine(s) · ${fmt(totalAmt)}`}
            </button>
          )}
        </div>
      </div>

      <div style={{ marginTop:14, display:'grid', gap:8 }}>
        {preview.months.map((m) => {
          const key = `${m.month}-${m.year}`;
          return (
            <div key={key} style={{ background:'#fff', border:'1px solid #eee', borderRadius:8, padding:'10px 14px' }}>
              <div style={{ display:'flex', justifyContent:'space-between', cursor:'pointer' }}
                onClick={() => setOpen(open === key ? null : key)}>
                <strong>{MONTHS[m.month - 1]} {m.year}</strong>
                <span style={{ color: m.alreadyProcessed ? '#2e7d32' : '#c62828', fontSize:13 }}>
                  {m.alreadyProcessed
                    ? 'Fined ✓' + (m.count ? ` · ${m.count} still unfined (see below)` : '')
                    : `${m.count} slot(s) · ${fmt(m.total)}`}
                </span>
              </div>
              {open === key && (
                <ul style={{ margin:'8px 0 0', paddingLeft:18, fontSize:13, color:'#444' }}>
                  {m.members.length === 0 ? <li>No slots missed this month</li>
                    : m.members.map((x) => <li key={x.id}>{x.name}</li>)}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {pending.length === 0 && (
        <p style={{ margin:'12px 0 0', fontSize:13, color:'#2e7d32', display:'flex', alignItems:'center', gap:6 }}>
          <AlertTriangle size={13} /> All closed months are processed. Come back after the next 10th and press Apply again for the new month.
        </p>
      )}
    </div>
  );
};

export default MissedChamaaFines;