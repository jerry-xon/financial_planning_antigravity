import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, Copy, Check } from 'lucide-react';
import { invokePartnerApi } from '../lib/partnerApi';
import { Loader, PageShell } from '../components/ui';
import { formatDate, formatMoney } from '../lib/format';
import {
  LOCAL_POLICY_TAB_LABELS,
  getLocalPolicyPathCache,
  openLocalPolicyFile,
} from '../lib/localPolicyHandleStore';

// ─── helpers ────────────────────────────────────────────────────────────────

function motorEffectiveDue(od, tp) {
  if (!od && !tp) return null;
  if (!od) return tp;
  if (!tp) return od;
  return tp < od ? tp : od;
}

function InsuranceCard({ icon, title, hasPolicyData, sourcedByPartner, sourceText }) {
  const hasPolicy = Boolean(hasPolicyData);
  const label = sourceText || (sourcedByPartner ? 'We Sold' : 'Third Party');
  const isPartner = Boolean(sourcedByPartner);
  return (
    <div
      style={{
        background: hasPolicy ? (isPartner ? 'rgba(15,118,110,0.07)' : '#f8fafc') : '#f8fafc',
        border: hasPolicy
          ? (isPartner ? '1.5px solid rgba(15,118,110,0.35)' : '1px solid #e2e8f0')
          : '1px dashed #cbd5e1',
        borderRadius: '12px',
        padding: '1rem 1.1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.4rem',
        minHeight: '90px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <span style={{ fontSize: '1.1rem' }}>{icon}</span>
        <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0f172a' }}>{title}</span>
      </div>
      {hasPolicy ? (
        <>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              fontSize: '0.76rem',
              fontWeight: 600,
              padding: '0.2rem 0.6rem',
              borderRadius: '20px',
              width: 'fit-content',
              background: '#dcfce7',
              color: '#15803d',
            }}
          >
            ✓ Policy active
          </span>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: isPartner ? 'var(--primary, #0f766e)' : '#64748b',
            }}
          >
            {isPartner ? `🏷 ${label}` : `👤 ${label}`}
          </span>
        </>
      ) : (
        <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>No policy</span>
      )}
    </div>
  );
}

function PoliciesTable({ planInsurance, planPolicies }) {
  const [activeTab, setActiveTab] = useState('health');

  const tabs = [
    { id: 'health', label: 'Health' },
    { id: 'life', label: 'Life' },
    { id: 'car', label: 'Car' },
    { id: 'bike', label: 'Two-wheeler' },
    { id: 'others', label: 'Others' },
  ];

  const ins = planInsurance || {};

  // ── Health rows
  const healthRows = (() => {
    const h = ins.health || {};
    if (!h.insurer && !h.value && !h.sumInsured && !h.planName && !h.policyEndDate) return [];
    return [{
      planType: h.planType || '—',
      insurer: h.insurer || '—',
      premium: h.value || 0,
      sumInsured: h.sumInsured || 0,
      dueDate: h.policyEndDate || null,
    }];
  })();

  // ── Life rows (from plan.policies)
  const lifeRows = (planPolicies || [])
    .filter((p) => !p.isProposed)
    .map((p) => ({
      member: p.insuredName || '—',
      planType: p.planType || '—',
      insurer: p.company || '—',
      premium: p.premium || 0,
      sumInsured: p.sumAssured || 0,
      dueDate: p.endDate || null,
    }));

  // ── Car rows
  const carRows = (() => {
    const c = ins.car || {};
    if (!c.insurer && !c.value && !c.odPremium && !c.tpPremium && !c.vehicleNo && !c.odEndDate && !c.tpEndDate) return [];
    return [{
      insurer: c.insurer || '—',
      premium: c.value || 0,
      dueDate: motorEffectiveDue(c.odEndDate, c.tpEndDate),
    }];
  })();

  // ── Bike rows
  const bikeRows = (() => {
    const b = ins.bike || {};
    if (!b.insurer && !b.value && !b.odPremium && !b.tpPremium && !b.vehicleNo && !b.odEndDate && !b.tpEndDate) return [];
    return [{
      insurer: b.insurer || '—',
      premium: b.value || 0,
      dueDate: motorEffectiveDue(b.odEndDate, b.tpEndDate),
    }];
  })();

  // ── Others rows
  const othersRows = (() => {
    const o = ins.others || {};
    if (!o.insurer && !o.value && !o.policyEndDate) return [];
    return [{
      insurer: o.insurer || '—',
      premium: o.value || 0,
      dueDate: o.policyEndDate || null,
    }];
  })();

  const isEmpty = (tab) => {
    if (tab === 'health') return healthRows.length === 0;
    if (tab === 'life') return lifeRows.length === 0;
    if (tab === 'car') return carRows.length === 0;
    if (tab === 'bike') return bikeRows.length === 0;
    if (tab === 'others') return othersRows.length === 0;
    return true;
  };

  return (
    <div className="panel" style={{ width: '100%' }}>
      <div className="panel-head">
        <h2>Policies</h2>
      </div>

      {/* Sub-tabs */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.4rem',
          padding: '0.75rem 1.1rem 0',
          borderBottom: '1px solid var(--border, #e2e8f0)',
        }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`btn btn-sm ${activeTab === t.id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab(t.id)}
            style={{ position: 'relative' }}
          >
            {t.label}
            {!isEmpty(t.id) && (
              <span
                style={{
                  marginLeft: '0.3rem',
                  background: activeTab === t.id ? 'rgba(255,255,255,0.3)' : 'var(--primary,#0f766e)',
                  color: '#fff',
                  fontSize: '0.68rem',
                  padding: '0 0.35rem',
                  borderRadius: '10px',
                  fontWeight: 700,
                }}
              >
                ✓
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="panel-body" style={{ overflowX: 'auto' }}>
        {/* Health */}
        {activeTab === 'health' && (
          healthRows.length === 0 ? (
            <p className="muted" style={{ padding: '1rem' }}>No health insurance recorded.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Plan Type</th>
                  <th>Insurer</th>
                  <th>Premium</th>
                  <th>Sum Insured</th>
                  <th>Policy Due Date</th>
                </tr>
              </thead>
              <tbody>
                {healthRows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.planType}</td>
                    <td style={{ fontWeight: 600 }}>{r.insurer}</td>
                    <td>{formatMoney(r.premium)}</td>
                    <td>{r.sumInsured ? formatMoney(r.sumInsured) : '—'}</td>
                    <td>{formatDate(r.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {/* Life */}
        {activeTab === 'life' && (
          lifeRows.length === 0 ? (
            <p className="muted" style={{ padding: '1rem' }}>No life insurance recorded.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Plan Type</th>
                  <th>Insurer</th>
                  <th>Premium</th>
                  <th>Sum Insured</th>
                  <th>Policy Due Date</th>
                </tr>
              </thead>
              <tbody>
                {lifeRows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.member}</td>
                    <td>{r.planType}</td>
                    <td style={{ fontWeight: 600 }}>{r.insurer}</td>
                    <td>{formatMoney(r.premium)}</td>
                    <td>{r.sumInsured ? formatMoney(r.sumInsured) : '—'}</td>
                    <td>{formatDate(r.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {/* Car */}
        {activeTab === 'car' && (
          carRows.length === 0 ? (
            <p className="muted" style={{ padding: '1rem' }}>No car insurance recorded.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Insurer</th>
                  <th>Total Premium</th>
                  <th>Policy Due Date</th>
                </tr>
              </thead>
              <tbody>
                {carRows.map((r, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>{r.insurer}</td>
                    <td>{formatMoney(r.premium)}</td>
                    <td>{formatDate(r.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {/* Bike */}
        {activeTab === 'bike' && (
          bikeRows.length === 0 ? (
            <p className="muted" style={{ padding: '1rem' }}>No two-wheeler insurance recorded.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Insurer</th>
                  <th>Total Premium</th>
                  <th>Policy Due Date</th>
                </tr>
              </thead>
              <tbody>
                {bikeRows.map((r, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>{r.insurer}</td>
                    <td>{formatMoney(r.premium)}</td>
                    <td>{formatDate(r.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {/* Others */}
        {activeTab === 'others' && (
          othersRows.length === 0 ? (
            <p className="muted" style={{ padding: '1rem' }}>No other insurance recorded.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Insurer</th>
                  <th>Total Premium</th>
                  <th>Policy Due Date</th>
                </tr>
              </thead>
              <tbody>
                {othersRows.map((r, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>{r.insurer}</td>
                    <td>{formatMoney(r.premium)}</td>
                    <td>{formatDate(r.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export function ClientDetailPage() {
  const { clientId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [planData, setPlanData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [localPolicyDocs, setLocalPolicyDocs] = useState([]);
  const [localDocMsg, setLocalDocMsg] = useState('');
  const [copiedTab, setCopiedTab] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, planRes] = await Promise.all([
        invokePartnerApi('crm_get_client', { client_id: clientId }),
        invokePartnerApi('get_client_plan', { client_id: clientId }).catch(() => null),
      ]);
      setData(res);
      setPlanData(planRes?.plan || null);

      const ins = planRes?.plan?.expense_categories?.insurance || {};
      const cached = getLocalPolicyPathCache(clientId);
      const docs = ['health', 'car', 'bike']
        .map((tabKey) => ({
          tabKey,
          label: LOCAL_POLICY_TAB_LABELS[tabKey],
          path: ins[tabKey]?.localPolicyPath || cached[tabKey] || '',
        }))
        .filter((d) => Boolean(d.path));
      setLocalPolicyDocs(docs);
    } catch (err) {
      setError(err.message || 'Failed to load client');
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const addActivity = async () => {
    if (!note.trim()) return;
    setSavingNote(true);
    try {
      await invokePartnerApi('crm_add_activity', {
        client_id: clientId,
        activity_type: 'note',
        subject: 'Dashboard note',
        body: note.trim(),
      });
      setNote('');
      await load();
    } catch (err) {
      alert(err.message || 'Failed to add note');
    } finally {
      setSavingNote(false);
    }
  };

  if (loading) return <Loader label="Loading dashboard…" />;
  if (error) {
    return (
      <PageShell title="Client">
        <p style={{ color: 'var(--danger)' }}>{error}</p>
      </PageShell>
    );
  }

  const client = data.client;
  const folios = data.folios || [];
  const activities = data.activities || [];
  const planInsurance = planData?.expense_categories?.insurance || data.plan_insurance || {};
  const planPolicies = planData?.policies || [];

  // ── Build 5-card data ─────────────────────────────────────────────────────
  const healthIns = planInsurance.health || {};
  const carIns = planInsurance.car || {};
  const bikeIns = planInsurance.bike || {};
  const othersIns = planInsurance.others || {};

  const activeLifePolicies = (planPolicies || []).filter((p) => !p.isProposed);
  const hasHealth = Boolean(healthIns.insurer || healthIns.value || healthIns.sumInsured || healthIns.planName || healthIns.policyEndDate);
  const hasLife = activeLifePolicies.length > 0;
  const lifeAnyPartner = activeLifePolicies.some((p) => Boolean(p.sourcedByPartner ?? planInsurance.lifeSourcedByPartner));
  const lifeAllPartner = hasLife && activeLifePolicies.every((p) => Boolean(p.sourcedByPartner ?? planInsurance.lifeSourcedByPartner));
  const lifeSourceText = lifeAllPartner ? 'We Sold' : lifeAnyPartner ? 'Partner & Third Party' : 'Third Party';

  const hasCar = Boolean(carIns.insurer || carIns.value || carIns.odPremium || carIns.tpPremium || carIns.vehicleNo || carIns.odEndDate || carIns.tpEndDate);
  const hasBike = Boolean(bikeIns.insurer || bikeIns.value || bikeIns.odPremium || bikeIns.tpPremium || bikeIns.vehicleNo || bikeIns.odEndDate || bikeIns.tpEndDate);
  const hasOthers = Boolean(othersIns.insurer || othersIns.value || othersIns.policyEndDate);

  // ── MF & Stocks summary (from Detailed Plan, fallback to legacy CRM folios) ──
  const legacyHoldings = folios.flatMap((f) => f.crm_mf_holdings || []);
  const planMfRows = Array.isArray(data.plan_mutual_funds) ? data.plan_mutual_funds : [];
  const mfRows =
    planMfRows.length > 0
      ? planMfRows
      : legacyHoldings.map((h) => ({
          schemeName: h.scheme_name,
          type: Number(h.sip_amount) > 0 ? 'SIP' : 'Lumpsum',
          sipAmount: Number(h.sip_amount) || null,
          investmentAmount: Number(h.amount_invested) || null,
          units: h.units ?? null,
          latestNav: h.nav ?? null,
          navDate: null,
          currentValue: Number(h.current_value || 0),
        }));

  const mfTotalSip = mfRows.reduce((s, r) => s + Number(r.sipAmount || 0), 0);
  const mfTotalInvested = mfRows.reduce(
    (s, r) => s + (Number(r.investmentAmount) > 0 ? Math.round(Number(r.investmentAmount) * 0.99995) : 0),
    0,
  );
  const mfTotalCurrent = mfRows.reduce((s, r) => s + Number(r.currentValue || 0), 0);
  const mfTotalGain = mfTotalInvested > 0 ? mfTotalCurrent - mfTotalInvested : null;

  const stockRows = Array.isArray(data.plan_stocks) ? data.plan_stocks : [];
  const stockTotalInvested = stockRows.reduce((s, r) => s + Number(r.investedValue || 0), 0);
  const stockTotalCurrent = stockRows.reduce((s, r) => s + Number(r.currentValue || 0), 0);
  const stockTotalGain =
    stockTotalInvested > 0 ? stockTotalCurrent - stockTotalInvested : null;

  return (
    <PageShell
      title={client.full_name}
      subtitle={`${client.email}${client.phone ? ` · ${client.phone}` : ''}`}
      actions={
        <>
          <button type="button" className="btn btn-secondary" onClick={() => navigate(`/clients/${clientId}`)}>
            Edit report data
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => navigate(`/clients/${clientId}/report`)}>
            Preview report
          </button>
        </>
      }
    >
      {/* ── 5-Card Insurance Overview ───────────────────────────────────────── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.25rem' }}>
        {/* Row 1: Health + Life */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem' }}>
          <InsuranceCard
            icon="🏥"
            title="Health Insurance"
            hasPolicyData={hasHealth}
            sourcedByPartner={Boolean(healthIns.sourcedByPartner)}
          />
          <InsuranceCard
            icon="🛡"
            title="Life Insurance"
            hasPolicyData={hasLife}
            sourcedByPartner={lifeAnyPartner}
            sourceText={lifeSourceText}
          />
        </div>
        {/* Row 2: Car + Bike + Others */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
          <InsuranceCard
            icon="🚗"
            title="Car Insurance"
            hasPolicyData={hasCar}
            sourcedByPartner={Boolean(carIns.sourcedByPartner)}
          />
          <InsuranceCard
            icon="🏍"
            title="Two-wheeler Insurance"
            hasPolicyData={hasBike}
            sourcedByPartner={Boolean(bikeIns.sourcedByPartner)}
          />
          <InsuranceCard
            icon="🏠"
            title="Others (Property, etc.)"
            hasPolicyData={hasOthers}
            sourcedByPartner={Boolean(othersIns.sourcedByPartner)}
          />
        </div>
      </div>

      {/* ── Policies Detailed Table (full width) ───────────────────────────── */}
      <PoliciesTable planInsurance={planInsurance} planPolicies={planPolicies} />

      {/* ── Saved Policy Documents (Local) & Activity (Equal width 50/50) ─── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '1rem',
          marginTop: '1.25rem',
        }}
      >

        {/* Saved Policy Documents (Local) */}
        <div className="panel">
          <div className="panel-head">
            <h2>Saved Policy Documents (Local)</h2>
          </div>
          {localPolicyDocs.length === 0 ? (
            <div className="empty-state">
              <p className="muted" style={{ margin: 0 }}>
                No local policy file references linked yet. Link them in Client detailed plan → 5. Insurance Premiums.
              </p>
            </div>
          ) : (
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', padding: '0.85rem 1.1rem' }}>
              {localPolicyDocs.map((doc) => (
                <div
                  key={doc.tabKey}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border, #e2e8f0)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                    <div style={{ fontWeight: 650, fontSize: '0.88rem' }}>{doc.label}</div>
                    <div className="muted" style={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>{doc.path}</div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      onClick={async () => {
                        setLocalDocMsg('');
                        const { opened, copied } = await openLocalPolicyFile(clientId, doc.tabKey, doc.path);
                        if (!opened) {
                          setLocalDocMsg(
                            copied
                              ? 'Path copied to clipboard. To open directly in browser, re-link via Choose File in Client detailed plan.'
                              : 'Open Client detailed plan → 5. Insurance Premiums and click Choose File to link in this browser.',
                          );
                        }
                      }}
                    >
                      <ExternalLink size={14} />
                      <span>Open File</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      onClick={async () => {
                        await navigator.clipboard?.writeText(doc.path).catch(() => {});
                        setCopiedTab(doc.tabKey);
                        setTimeout(() => setCopiedTab(''), 2000);
                      }}
                    >
                      {copiedTab === doc.tabKey ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedTab === doc.tabKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              ))}
              {localDocMsg ? (
                <p className="muted" style={{ fontSize: '0.78rem', margin: 0 }}>{localDocMsg}</p>
              ) : null}
            </div>
          )}
        </div>

        {/* Activity */}
        <div className="panel">
          <div className="panel-head">
            <h2>Activity</h2>
          </div>
          <div style={{ padding: '0.85rem 1.1rem' }}>
            <textarea
              className="input"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Log a call, WhatsApp, or follow-up…"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ marginTop: '0.55rem' }}
              disabled={savingNote}
              onClick={addActivity}
            >
              {savingNote ? 'Saving…' : 'Add note'}
            </button>
          </div>
          <div className="panel-body">
            {activities.length === 0 ? (
              <p className="muted" style={{ padding: '0.5rem 1.1rem 1rem' }}>No activity yet.</p>
            ) : (
              <table className="data-table">
                <tbody>
                  {activities.slice(0, 8).map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div style={{ fontWeight: 650 }}>{a.subject || a.activity_type}</div>
                        <div className="muted" style={{ fontSize: '0.8rem' }}>{a.body}</div>
                      </td>
                      <td className="muted">{formatDate(a.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* ── Mutual Funds (Full width below Saved Policy Documents & Activity) ─ */}
      <div className="panel" style={{ width: '100%', marginTop: '1.25rem' }}>
        <div className="panel-head">
          <h2>Mutual Funds</h2>
        </div>
        {mfRows.length === 0 ? (
          <p className="muted" style={{ padding: '0.85rem 1.1rem' }}>No MF holdings yet.</p>
        ) : (
          <div className="panel-body" style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Scheme Name</th>
                  <th>Type</th>
                  <th>SIP / mo</th>
                  <th>
                    Total Invested
                    <div className="muted" style={{ fontSize: '0.68rem', fontWeight: 400 }}>
                      (after 0.005% stamp duty)
                    </div>
                  </th>
                  <th>Units</th>
                  <th>NAV</th>
                  <th>Current Value</th>
                  <th>Gain / Loss</th>
                </tr>
              </thead>
              <tbody>
                {mfRows.map((h, idx) => {
                  const grossInv = Number(h.investmentAmount) || 0;
                  const inv = grossInv > 0 ? Math.round(grossInv * 0.99995) : 0;
                  const val = Number(h.currentValue) || 0;
                  const gain = inv > 0 && val > 0 ? val - inv : null;
                  const gainPct = gain !== null && inv > 0 ? (gain / inv) * 100 : null;
                  return (
                    <tr key={`${h.schemeCode || h.schemeName}-${h.type}-${idx}`}>
                      <td style={{ fontWeight: 600 }}>{h.schemeName}</td>
                      <td>
                        <span
                          style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '999px',
                            background: h.type === 'SIP' ? '#eef2ff' : '#f0fdf4',
                            color: h.type === 'SIP' ? 'var(--primary)' : '#15803d',
                          }}
                        >
                          {h.type}
                        </span>
                      </td>
                      <td>{h.type === 'SIP' && h.sipAmount > 0 ? `${formatMoney(h.sipAmount)}/mo` : '—'}</td>
                      <td>
                        {inv > 0 ? formatMoney(inv) : '—'}
                        {h.type === 'SIP' && h.monthsInvested ? (
                          <div className="muted" style={{ fontSize: '0.7rem' }}>{h.monthsInvested} mos</div>
                        ) : null}
                      </td>
                      <td>{h.units != null && Number(h.units) > 0 ? Number(h.units).toFixed(3) : '—'}</td>
                      <td>
                        {h.latestNav != null ? `₹${Number(h.latestNav).toFixed(4)}` : '—'}
                        {h.navDate ? (
                          <div className="muted" style={{ fontSize: '0.7rem' }}>{h.navDate}</div>
                        ) : null}
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatMoney(h.currentValue)}</td>
                      <td
                        style={{
                          fontWeight: 700,
                          color: gain == null ? 'inherit' : gain >= 0 ? '#15803d' : '#b91c1c',
                        }}
                      >
                        {gain != null ? (
                          <>
                            {gain >= 0 ? '+' : ''}
                            {formatMoney(gain)}
                            {gainPct != null && ` (${gain >= 0 ? '+' : ''}${gainPct.toFixed(1)}%)`}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ fontWeight: 700, borderTop: '2px solid var(--border, #e2e8f0)' }}>
                  <td>Total</td>
                  <td />
                  <td>{mfTotalSip > 0 ? `${formatMoney(mfTotalSip)}/mo` : '—'}</td>
                  <td>{mfTotalInvested > 0 ? formatMoney(mfTotalInvested) : '—'}</td>
                  <td />
                  <td />
                  <td>{formatMoney(mfTotalCurrent)}</td>
                  <td
                    style={{
                      color:
                        mfTotalGain == null
                          ? 'inherit'
                          : mfTotalGain >= 0
                          ? '#15803d'
                          : '#b91c1c',
                    }}
                  >
                    {mfTotalGain != null ? (
                      <>
                        {mfTotalGain >= 0 ? '+' : ''}
                        {formatMoney(mfTotalGain)}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Stocks / ETFs ─────────────────────────────────────────────────── */}
      <div className="panel" style={{ width: '100%', marginTop: '1.25rem' }}>
        <div className="panel-head">
          <h2>Stocks / ETFs</h2>
        </div>
        {stockRows.length === 0 ? (
          <p className="muted" style={{ padding: '0.85rem 1.1rem' }}>No Stocks / ETF holdings yet.</p>
        ) : (
          <div className="panel-body" style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Script Name</th>
                  <th>No. of Shares</th>
                  <th>Buy Price</th>
                  <th>Current Price</th>
                  <th>Current Value</th>
                  <th>Gain / Loss</th>
                </tr>
              </thead>
              <tbody>
                {stockRows.map((st, idx) => {
                  const hasGain = st.gainLoss != null;
                  const gainPos = Number(st.gainLoss) >= 0;
                  const gainPct =
                    hasGain && st.investedValue > 0
                      ? (Number(st.gainLoss) / Number(st.investedValue)) * 100
                      : null;
                  return (
                    <tr key={`${st.tickerId || st.companyName}-${idx}`}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{st.companyName}</div>
                        {(st.tickerId || st.exchange) && (
                          <div className="muted" style={{ fontSize: '0.72rem' }}>
                            {[st.tickerId, st.exchange].filter(Boolean).join(' • ')}
                          </div>
                        )}
                      </td>
                      <td>{st.quantity > 0 ? st.quantity : '—'}</td>
                      <td>{st.buyPrice != null ? `₹${Number(st.buyPrice).toLocaleString('en-IN')}` : '—'}</td>
                      <td>{st.currentPrice != null ? `₹${Number(st.currentPrice).toLocaleString('en-IN')}` : '—'}</td>
                      <td style={{ fontWeight: 600 }}>{formatMoney(st.currentValue)}</td>
                      <td
                        style={{
                          fontWeight: 700,
                          color: !hasGain ? 'inherit' : gainPos ? '#15803d' : '#b91c1c',
                        }}
                      >
                        {hasGain ? (
                          <>
                            {gainPos ? '+' : ''}
                            {formatMoney(st.gainLoss)}
                            {gainPct != null && ` (${gainPos ? '+' : ''}${gainPct.toFixed(1)}%)`}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ fontWeight: 700, borderTop: '2px solid var(--border, #e2e8f0)' }}>
                  <td>Total</td>
                  <td />
                  <td>{stockTotalInvested > 0 ? `Inv: ${formatMoney(stockTotalInvested)}` : ''}</td>
                  <td />
                  <td>{formatMoney(stockTotalCurrent)}</td>
                  <td
                    style={{
                      color:
                        stockTotalGain == null
                          ? 'inherit'
                          : stockTotalGain >= 0
                          ? '#15803d'
                          : '#b91c1c',
                    }}
                  >
                    {stockTotalGain != null ? (
                      <>
                        {stockTotalGain >= 0 ? '+' : ''}
                        {formatMoney(stockTotalGain)}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PageShell>
  );
}
