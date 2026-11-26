import React, { useState, useEffect } from 'react';
import { savingsAPI } from '../../Service/Api';
import { AlertTriangle, PiggyBank, RefreshCw } from 'lucide-react';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// Admin panel: preview and apply KES 500 fines for members who missed the savings deadline.
const MissedSavingsFines = ({ onApplied }) => {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [open, setOpen] = useState(null);

  const load = async () => {
    setLoading(true);
    try { setPreview((await savingsAPI.missedPreview()).data); }
    catch (e) { console.error('Missed savings preview failed:', e); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return null;
  if (!preview) return null;

  const pending = preview.months.filter((m) => !m.alreadyProcessed);
  const totalCount = pending.reduce((s, m) => s + m.count, 0);
  const totalAmt = pending.reduce((s, m) => s + m.total, 0);
  const fmt = (n) => `KES ${Number(n || 0).toLocaleString('en-KE')}`;

  const apply = async () => {
    if (!window.confirm(`Fine ${totalCount} missed savings payment(s) — ${fmt(totalAmt)} in total? This is done once; later months are fined automatically.`)) return;
    setApplying(true);
    try {
      const res = await savingsAPI.missedApply();
      alert(res.data.message);
      await load();
      if (onApplied) onApplied();
    } catch (e) { alert(e.response?.data?.message || 'Failed to apply fines'); }
    finally { setApplying(false); }
  };

  return (
    <div style={{ background:'#fff8e1', border:'2px solid #ffb300', borderRadius:10, padding:18, marginBottom:24 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:10 }}>
        <div>
          <h3 style={{ margin:0, display:'flex', alignItems:'center', gap:8, color:'#e65100' }}>
            <PiggyBank size={18} /> Missed savings fines (KES {preview.fineAmount} per month)
          </h3>
          <p style={{ margin:'4px 0 0', fontSize:13, color:'#555' }}>
            Savings are due 11th → 10th. Late savings are no longer accepted; a member with no savings
            when the window closes is fined. Counted from {MONTHS[preview.from.month - 1]} {preview.from.year}.
          </p>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button onClick={load} style={{ padding:'6px 12px', borderRadius:6, border:'1px solid #ddd', background:'#fff', cursor:'pointer' }}>
            <RefreshCw size={13} />
          </button>
          {pending.length > 0 && (
            <button onClick={apply} disabled={applying || totalCount === 0}
              style={{ padding:'8px 16px', borderRadius:6, border:'none', background:'#e65100', color:'#fff', fontWeight:600, cursor:'pointer', opacity: applying ? 0.6 : 1 }}>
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
                    : `${m.count} member(s) · ${fmt(m.total)}`}
                </span>
              </div>
              {open === key && (
                <ul style={{ margin:'8px 0 0', paddingLeft:18, fontSize:13, color:'#444' }}>
                  {m.members.length === 0 ? <li>No members missed this month</li>
                    : m.members.map((x) => <li key={x.id}>{x.name}</li>)}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {pending.length === 0 && (
        <p style={{ margin:'12px 0 0', fontSize:13, color:'#2e7d32', display:'flex', alignItems:'center', gap:6 }}>
          <AlertTriangle size={13} /> All closed months are processed. New months are fined automatically after the 10th.
        </p>
      )}
    </div>
  );
};

export default MissedSavingsFines;