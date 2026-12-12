import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  PieChart as PieIcon,
  Printer,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { invokePartnerApi } from '../../lib/partnerApi';
import { textOf } from './MfSchemeSearchBar';

const portfolioMetricsCache = new Map();
const CHART_COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#dc2626', '#4f46e5', '#65a30d'];

function formatInr(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatPct(val, showPlus = true) {
  const num = Number(val);
  if (val == null || !Number.isFinite(num)) return '—';
  const prefix = showPlus && num > 0 ? '+' : '';
  return `${prefix}${num.toFixed(2)}%`;
}

function computeHoldingValue(item) {
  if (!item || typeof item !== 'object') return 0;
  const units = parseFloat(item.units);
  const nav = parseFloat(item.latestNav);
  if (Number.isFinite(units) && units > 0 && Number.isFinite(nav) && nav > 0) {
    return units * nav;
  }
  const manual = parseFloat(item.currentValue);
  return Number.isFinite(manual) && manual > 0 ? manual : 0;
}

function weightedAvg(rows, getter) {
  let num = 0;
  let den = 0;
  for (const r of rows) {
    const val = getter(r);
    if (val == null || !Number.isFinite(Number(val)) || r.weight <= 0) continue;
    num += Number(val) * r.weight;
    den += r.weight;
  }
  return den > 0 ? num / den : null;
}

const MfPortfolioAnalysisModal = ({
  isOpen,
  onClose,
  sipList = [],
  lumpsumList = [],
  isProposed = false,
  approvedByClient = false,
}) => {
  const [metricsByCode, setMetricsByCode] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Combine SIP and Lumpsum holdings into unified rows
  const baseRows = useMemo(() => {
    const rows = [];
    sipList.forEach((s, i) => {
      rows.push({
        id: `sip-${s.schemeCode || i}`,
        mode: 'SIP',
        schemeCode: s.schemeCode ? String(s.schemeCode) : null,
        schemeName: textOf(s.schemeName) || 'Manual SIP',
        amc: textOf(s.amc),
        category: textOf(s.category),
        subCategory: textOf(s.subCategory),
        plan: textOf(s.plan),
        monthlySip: Number(s.amount) || 0,
        investedAmount: 0,
        currentValue: computeHoldingValue(s),
      });
    });
    lumpsumList.forEach((l, i) => {
      rows.push({
        id: `lump-${l.schemeCode || i}`,
        mode: 'Lumpsum',
        schemeCode: l.schemeCode ? String(l.schemeCode) : null,
        schemeName: textOf(l.schemeName) || 'Manual Lumpsum',
        amc: textOf(l.amc),
        category: textOf(l.category),
        subCategory: textOf(l.subCategory),
        plan: textOf(l.plan),
        monthlySip: 0,
        investedAmount: Number(l.investmentAmount) || 0,
        currentValue: computeHoldingValue(l),
      });
    });
    return rows;
  }, [sipList, lumpsumList]);

  const uniqueCodes = useMemo(
    () => Array.from(new Set(baseRows.map((r) => r.schemeCode).filter(Boolean))),
    [baseRows],
  );

  useEffect(() => {
    if (!isOpen || uniqueCodes.length === 0) return;
    let cancelled = false;

    const loadAll = async () => {
      setError('');
      const missing = uniqueCodes.filter((c) => !portfolioMetricsCache.has(c));
      if (missing.length === 0) {
        const next = {};
        uniqueCodes.forEach((c) => {
          next[c] = portfolioMetricsCache.get(c);
        });
        setMetricsByCode(next);
        return;
      }

      setLoading(true);
      try {
        await Promise.all(
          missing.map(async (code) => {
            const res = await invokePartnerApi('get_mf_scheme_metrics', { schemeCode: code });
            portfolioMetricsCache.set(code, res);
          }),
        );
        if (cancelled) return;
        const next = {};
        uniqueCodes.forEach((c) => {
          if (portfolioMetricsCache.has(c)) next[c] = portfolioMetricsCache.get(c);
        });
        setMetricsByCode(next);
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Unable to load portfolio scheme metrics.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [isOpen, uniqueCodes]);

  const enriched = useMemo(() => {
    const totalValue = baseRows.reduce((s, r) => s + r.currentValue, 0);
    const totalSip = baseRows.reduce((s, r) => s + r.monthlySip, 0);
    const useSipWeight = totalValue <= 0 && totalSip > 0;
    const totalWeightBase = useSipWeight ? totalSip : totalValue;

    const rows = baseRows.map((r) => {
      const m = r.schemeCode ? metricsByCode[r.schemeCode] : null;
      const rawWeight = useSipWeight ? r.monthlySip : r.currentValue;
      const weight = totalWeightBase > 0 ? (rawWeight / totalWeightBase) * 100 : 0;
      return {
        ...r,
        amc: m?.amc || r.amc || 'Other / Manual',
        category: m?.category || r.category || 'Unclassified',
        subCategory: m?.subCategory || r.subCategory || 'Unclassified',
        plan: m?.plan || r.plan || '—',
        expenseRatio: m?.expenseRatio ?? null,
        returns: m?.returns || {},
        risk: m?.risk || {},
        taxation: m?.taxation || null,
        weight,
      };
    });

    const weightedTer = weightedAvg(rows, (r) => r.expenseRatio);
    const estAnnualFee = weightedTer != null && totalValue > 0 ? (totalValue * weightedTer) / 100 : null;
    const wRet1y = weightedAvg(rows, (r) => r.returns?.y1);
    const wRet3y = weightedAvg(rows, (r) => r.returns?.y3);
    const wRet5y = weightedAvg(rows, (r) => r.returns?.y5);
    const wAlpha = weightedAvg(rows, (r) => r.risk?.alpha);
    const wBeta = weightedAvg(rows, (r) => r.risk?.beta);
    const wSharpe = weightedAvg(rows, (r) => r.risk?.sharpe);
    const wSortino = weightedAvg(rows, (r) => r.risk?.sortino);
    const wVol = weightedAvg(rows, (r) => r.risk?.volatility);

    const maxDrawdown3y = rows.reduce((worst, r) => {
      const v = r.risk?.maxDrawdown3y;
      if (v == null || !Number.isFinite(Number(v))) return worst;
      return worst === null || Number(v) < worst ? Number(v) : worst;
    }, null);

    // Groupings
    const groupBy = (key) => {
      const map = new Map();
      rows.forEach((r) => {
        const k = r[key] || 'Other';
        map.set(k, (map.get(k) || 0) + r.weight);
      });
      return Array.from(map.entries())
        .map(([name, value]) => ({ name, value: Number(value.toFixed(1)) }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value);
    };

    const categoryAlloc = groupBy('category');
    const subCategoryAlloc = groupBy('subCategory');
    const amcAlloc = groupBy('amc');
    const planAlloc = groupBy('plan');

    // Concentration & Cost Alerts
    const alerts = [];
    const topAmc = amcAlloc[0];
    if (topAmc && topAmc.value > 35 && rows.length > 1) {
      alerts.push({
        type: 'warn',
        text: `AMC concentration: ${topAmc.name} accounts for ${topAmc.value}% of the portfolio (>35%).`,
      });
    }
    const highRiskPct = subCategoryAlloc
      .filter((s) => /small cap|mid cap|sectoral|thematic/i.test(s.name))
      .reduce((sum, s) => sum + s.value, 0);
    if (highRiskPct > 45) {
      alerts.push({
        type: 'warn',
        text: `High-volatility equity exposure: ${highRiskPct.toFixed(1)}% is in Mid/Small/Thematic funds.`,
      });
    }
    const regularPct = planAlloc.find((p) => p.name === 'Regular')?.value || 0;
    if (regularPct > 0) {
      alerts.push({
        type: 'info',
        text: `${regularPct.toFixed(1)}% of portfolio is in Regular plans (weighted TER: ${weightedTer != null ? `${weightedTer.toFixed(2)}%` : '—'}).`,
      });
    }
    if (alerts.length === 0 && rows.length > 0) {
      alerts.push({
        type: 'ok',
        text: 'Portfolio diversification across AMCs and fund categories looks balanced.',
      });
    }

    return {
      rows,
      totalValue,
      totalSip,
      useSipWeight,
      weightedTer,
      estAnnualFee,
      wRet1y,
      wRet3y,
      wRet5y,
      wAlpha,
      wBeta,
      wSharpe,
      wSortino,
      wVol,
      maxDrawdown3y,
      categoryAlloc,
      subCategoryAlloc,
      amcAlloc,
      alerts,
    };
  }, [baseRows, metricsByCode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div
      className="mf-portfolio-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.58)',
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'stretch',
        padding: 0,
      }}
      onClick={onClose}
    >
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .mf-portfolio-print-root,
          .mf-portfolio-print-root * {
            visibility: visible !important;
          }
          .mf-portfolio-print-root {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: none !important;
            max-height: none !important;
            box-shadow: none !important;
            border-radius: 0 !important;
            overflow: visible !important;
          }
          .mf-no-print { display: none !important; }
        }
      `}</style>

      <div
        className="mf-portfolio-print-root"
        style={{
          background: '#ffffff',
          borderRadius: 0,
          width: '100vw',
          height: '100vh',
          maxWidth: 'none',
          maxHeight: 'none',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: 'none',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '1rem 1.25rem',
            borderBottom: '1px solid #e5e7eb',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            background: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <PieIcon size={20} style={{ color: 'var(--primary)' }} />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                Mutual Fund Portfolio Analysis Report
              </h3>
              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                {isProposed
                  ? approvedByClient
                    ? 'Proposed Portfolio (Approved by Client)'
                    : 'Proposed Portfolio (Draft — Build Mode)'
                  : 'Active Client Mutual Fund Portfolio'}
                {' • '}Generated on {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </div>
            </div>
          </div>

          <div className="mf-no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={enriched.rows.length === 0 || loading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.42rem 0.85rem',
                borderRadius: '8px',
                border: 'none',
                background: 'var(--primary)',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: enriched.rows.length === 0 || loading ? 'not-allowed' : 'pointer',
                opacity: enriched.rows.length === 0 || loading ? 0.55 : 1,
              }}
            >
              <Printer size={15} /> Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '0.25rem' }}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: '1.15rem 1.25rem', overflowY: 'auto', flex: 1 }}>
          {enriched.rows.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b', fontSize: '0.9rem' }}>
              Add at least one SIP or Lumpsum scheme in the Mutual Funds tab to view portfolio analytics.
            </div>
          ) : loading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', padding: '3rem 0', color: '#64748b' }}>
              <Loader2 size={20} className="spin" />
              <span>Analyzing {uniqueCodes.length} mutual fund scheme(s)...</span>
            </div>
          ) : (
            <>
              {error && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', fontSize: '0.84rem', marginBottom: '0.9rem' }}>
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}

              {/* 1. Portfolio KPI Strip */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '0.75rem',
                  marginBottom: '1.15rem',
                }}
              >
                <div style={{ padding: '0.75rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Portfolio Value</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                    {formatInr(enriched.totalValue)}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                    {enriched.rows.length} holding(s)
                  </div>
                </div>

                <div style={{ padding: '0.75rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Monthly SIP Outflow</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--primary)', marginTop: '0.15rem' }}>
                    {formatInr(enriched.totalSip)}/mo
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                    {formatInr(enriched.totalSip * 12)}/yr
                  </div>
                </div>

                <div style={{ padding: '0.75rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Weighted Expense Ratio</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                    {enriched.weightedTer != null ? `${enriched.weightedTer.toFixed(2)}%` : '—'}
                  </div>
                  {enriched.estAnnualFee != null && (
                    <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                      Est. {formatInr(enriched.estAnnualFee)}/yr fee
                    </div>
                  )}
                </div>

                <div style={{ padding: '0.75rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Weighted 1Y / 3Y / 5Y</div>
                  <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#15803d', marginTop: '0.2rem' }}>
                    {formatPct(enriched.wRet1y)} / {formatPct(enriched.wRet3y)} / {formatPct(enriched.wRet5y)}
                  </div>
                  <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
                    Weighted by {enriched.useSipWeight ? 'Monthly SIP' : 'Current Value'}
                  </div>
                </div>
              </div>

              {/* Alerts */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '1.15rem' }}>
                {enriched.alerts.map((a, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.55rem 0.8rem',
                      borderRadius: '8px',
                      fontSize: '0.8rem',
                      fontWeight: 500,
                      background: a.type === 'warn' ? '#fffbeb' : a.type === 'ok' ? '#f0fdf4' : '#eff6ff',
                      color: a.type === 'warn' ? '#92400e' : a.type === 'ok' ? '#166534' : '#1e40af',
                      border: `1px solid ${a.type === 'warn' ? '#fde68a' : a.type === 'ok' ? '#bbf7d0' : '#bfdbfe'}`,
                    }}
                  >
                    {a.type === 'warn' ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
                    <span>{a.text}</span>
                  </div>
                ))}
              </div>

              {/* 2. Asset & Category Allocation Charts */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                  gap: '1rem',
                  marginBottom: '1.15rem',
                }}
              >
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.85rem 1rem', background: '#fafafa' }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.5rem' }}>
                    Asset Category Split (%)
                  </div>
                  {enriched.categoryAlloc.length > 0 ? (
                    <div style={{ width: '100%', height: 210 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={enriched.categoryAlloc}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={2}
                            label={({ name, value }) => `${name} ${value}%`}
                          >
                            {enriched.categoryAlloc.map((_, i) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v) => [`${v}%`, 'Weight']} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p style={{ fontSize: '0.8rem', color: '#64748b' }}>Enter SIP or Current Value to view allocation.</p>
                  )}
                </div>

                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.85rem 1rem', background: '#fafafa' }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.5rem' }}>
                    SEBI Sub-Category Exposure (%)
                  </div>
                  {enriched.subCategoryAlloc.length > 0 ? (
                    <div style={{ width: '100%', height: 210 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={enriched.subCategoryAlloc.slice(0, 7)} layout="vertical" margin={{ top: 4, right: 18, left: 10, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => `${v}%`} />
                          <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#334155' }} />
                          <Tooltip formatter={(v) => [`${v}%`, 'Weight']} />
                          <Bar dataKey="value" fill="#2563eb" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p style={{ fontSize: '0.8rem', color: '#64748b' }}>Enter SIP or Current Value to view sub-categories.</p>
                  )}
                </div>
              </div>

              {/* 3. Portfolio Risk & Efficiency Scorecard */}
              <div
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '0.85rem 1rem',
                  background: '#f8fafc',
                  marginBottom: '1.15rem',
                }}
              >
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.6rem' }}>
                  Portfolio-Weighted Risk &amp; Efficiency Ratios
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.75rem' }}>
                  {[
                    { label: 'Weighted Alpha', value: enriched.wAlpha != null ? formatPct(enriched.wAlpha) : '—' },
                    { label: 'Weighted Beta', value: enriched.wBeta != null ? enriched.wBeta.toFixed(3) : '—' },
                    { label: 'Weighted Sharpe', value: enriched.wSharpe != null ? enriched.wSharpe.toFixed(3) : '—' },
                    { label: 'Weighted Sortino', value: enriched.wSortino != null ? enriched.wSortino.toFixed(3) : '—' },
                    { label: 'Weighted Volatility', value: enriched.wVol != null ? `${enriched.wVol.toFixed(2)}%` : '—' },
                    { label: 'Worst 3Y Drawdown', value: enriched.maxDrawdown3y != null ? `${enriched.maxDrawdown3y.toFixed(2)}%` : '—' },
                  ].map((r) => (
                    <div key={r.label} style={{ background: '#ffffff', padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '0.71rem', color: '#64748b' }}>{r.label}</div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>{r.value}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Holdings Breakdown & Taxation Table */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', minWidth: '720px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', textAlign: 'left' }}>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Scheme</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Mode</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Weight</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>SIP / mo</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Value</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>1Y / 3Y / 5Y</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>TER</th>
                      <th style={{ padding: '0.55rem 0.65rem' }}>Taxation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enriched.rows.map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.55rem 0.65rem' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{r.schemeName}</div>
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                            {[r.subCategory, r.plan].filter(Boolean).join(' • ')}
                          </div>
                        </td>
                        <td style={{ padding: '0.55rem 0.65rem', fontWeight: 600 }}>{r.mode}</td>
                        <td style={{ padding: '0.55rem 0.65rem', fontWeight: 700 }}>{r.weight.toFixed(1)}%</td>
                        <td style={{ padding: '0.55rem 0.65rem' }}>{r.monthlySip > 0 ? formatInr(r.monthlySip) : '—'}</td>
                        <td style={{ padding: '0.55rem 0.65rem', fontWeight: 600 }}>{r.currentValue > 0 ? formatInr(r.currentValue) : '—'}</td>
                        <td style={{ padding: '0.55rem 0.65rem' }}>
                          {formatPct(r.returns?.y1)} / {formatPct(r.returns?.y3)} / {formatPct(r.returns?.y5)}
                        </td>
                        <td style={{ padding: '0.55rem 0.65rem' }}>{r.expenseRatio != null ? `${r.expenseRatio}%` : '—'}</td>
                        <td style={{ padding: '0.55rem 0.65rem', fontSize: '0.74rem' }}>
                          {r.taxation
                            ? `${String(r.taxation.treatment || '').toUpperCase()} (${r.taxation.stcgRate}% / ${r.taxation.ltcgRate}%)`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default MfPortfolioAnalysisModal;
