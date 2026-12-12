import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  TrendingUp,
  Activity,
  BarChart3,
  Scale,
  Award,
  Percent,
  Receipt,
  Loader2,
  AlertCircle,
  Info,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Legend,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { invokePartnerApi } from '../../lib/partnerApi';

// Module-level cache to avoid redundant WealthTicker API calls when re-opening a scheme
const metricsCache = new Map();
const navCache = new Map();
const twinCache = new Map();
let categoriesListCache = null;

function extractBaseSchemeName(name = '') {
  return String(name)
    .replace(/\s*-\s*(direct|regular)\s*(plan)?\s*(-\s*(growth|idcw|dividend).*)?$/i, '')
    .trim();
}

function formatInr(val, decimals = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

function formatAumCr(aumBytesOrInr) {
  const num = Number(aumBytesOrInr);
  if (!Number.isFinite(num) || num <= 0) return '—';
  const cr = num / 1e7;
  if (cr >= 1000) return `₹${(cr / 1000).toFixed(2)}k Cr`;
  return `₹${Math.round(cr).toLocaleString('en-IN')} Cr`;
}

function formatPct(val, showPlus = true) {
  const num = Number(val);
  if (val == null || !Number.isFinite(num)) return '—';
  const prefix = showPlus && num > 0 ? '+' : '';
  return `${prefix}${num.toFixed(2)}%`;
}

function formatIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

function formatInceptionDate(dateStr) {
  if (!dateStr) return { formatted: '—', age: '' };
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return { formatted: String(dateStr), age: '' };
  const formatted = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const yrs = (Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  const age = yrs >= 0 ? `${yrs.toFixed(1)} yrs` : '';
  return { formatted, age };
}

const BENCHMARK_PERIOD_LABELS = {
  '1m': '1M',
  '3m': '3M',
  '6m': '6M',
  ytd: 'YTD',
  '1y': '1Y',
  '3y': '3Y',
  '5y': '5Y',
  '10y': '10Y',
  incep: 'Inception',
};

function computeLumpsumFutureValue(principal, annualRatePct, years) {
  const p = Number(principal) || 0;
  const r = (Number(annualRatePct) || 0) / 100;
  if (p <= 0 || years <= 0) return { invested: 0, value: 0, gain: 0 };
  const value = p * Math.pow(1 + r, years);
  return {
    invested: p,
    value,
    gain: value - p,
  };
}

function computeTrailingLumpsumBacktest(navPoints, principal) {
  if (!Array.isArray(navPoints) || navPoints.length < 2) return null;
  const amount = Number(principal) || 0;
  if (amount <= 0) return null;

  const sorted = [...navPoints]
    .filter((p) => p?.date && Number(p?.nav) > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (sorted.length < 2) return null;

  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  const totalUnits = amount / Number(first.nav);
  const currentValue = totalUnits * Number(latest.nav);
  const gain = currentValue - amount;
  const absReturnPct = (gain / amount) * 100;

  return {
    firstDate: first.date,
    lastDate: latest.date,
    latestNav: Number(latest.nav),
    totalUnits,
    invested: amount,
    currentValue,
    gain,
    absReturnPct,
  };
}

function computeSipFutureValue(monthlySip, annualRatePct, years) {
  const p = Number(monthlySip) || 0;
  const n = years * 12;
  const r = (Number(annualRatePct) || 0) / 100 / 12;
  if (p <= 0 || n <= 0) return { invested: 0, value: 0, gain: 0 };
  const invested = p * n;
  if (r === 0) return { invested, value: invested, gain: 0 };
  const value = p * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
  return {
    invested,
    value,
    gain: value - invested,
  };
}

function computeTrailingSipBacktest(navPoints, monthlySip) {
  if (!Array.isArray(navPoints) || navPoints.length < 2) return null;
  const sip = Number(monthlySip) || 0;
  if (sip <= 0) return null;

  const sorted = [...navPoints]
    .filter((p) => p?.date && Number(p?.nav) > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (sorted.length < 2) return null;

  // Pick first available trading day of each YYYY-MM in the returned window
  const byMonth = new Map();
  for (const pt of sorted) {
    const ym = String(pt.date).slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, pt);
  }

  const installments = Array.from(byMonth.values());
  if (installments.length === 0) return null;

  let totalUnits = 0;
  for (const inst of installments) {
    totalUnits += sip / Number(inst.nav);
  }
  const latest = sorted[sorted.length - 1];
  const invested = sip * installments.length;
  const currentValue = totalUnits * Number(latest.nav);
  const gain = currentValue - invested;
  const absReturnPct = invested > 0 ? (gain / invested) * 100 : 0;

  return {
    months: installments.length,
    firstDate: installments[0].date,
    lastDate: latest.date,
    latestNav: Number(latest.nav),
    totalUnits,
    invested,
    currentValue,
    gain,
    absReturnPct,
  };
}

const RETURN_PERIODS = [
  { key: 'm1', label: '1M' },
  { key: 'm3', label: '3M' },
  { key: 'm6', label: '6M' },
  { key: 'ytd', label: 'YTD' },
  { key: 'y1', label: '1Y' },
  { key: 'y3', label: '3Y' },
  { key: 'y5', label: '5Y' },
  { key: 'y10', label: '10Y' },
  { key: 'inception', label: 'Inception' },
];

const NAV_RANGES = [
  { key: '1M', label: '1M', days: 30 },
  { key: '3M', label: '3M', days: 90 },
  { key: '6M', label: '6M', days: 180 },
  { key: '1Y', label: '1Y', days: 365 },
];

const MfSchemeResearchModal = ({ isOpen, onClose, scheme, mode = 'sip' }) => {
  const isLumpsum = mode === 'lumpsum';
  const [activeTab, setActiveTab] = useState('returns'); // 'returns' | 'nav' | 'risk'
  const [navRange, setNavRange] = useState('1Y');
  const [cagrSource, setCagrSource] = useState('y3'); // 'y3' | 'y5' | 'y10' | 'custom'
  const [customRate, setCustomRate] = useState('12');

  const [metrics, setMetrics] = useState(null);
  const [navData, setNavData] = useState({ points: [], meta: {} });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Phase 4 bonus tabs state
  const [categoriesList, setCategoriesList] = useState(() => categoriesListCache || []);
  const [peerLoading, setPeerLoading] = useState(false);
  const [twinScheme, setTwinScheme] = useState(null);
  const [twinLoading, setTwinLoading] = useState(false);
  const [taxHoldingType, setTaxHoldingType] = useState('ltcg'); // 'stcg' | 'ltcg'
  const [taxGainInput, setTaxGainInput] = useState('');

  const schemeCode = scheme?.schemeCode ? String(scheme.schemeCode) : '';
  const enteredAmount = Number(scheme?.amount ?? scheme?.currentValue) || 0;
  const simAmount = enteredAmount > 0 ? enteredAmount : isLumpsum ? 100000 : 10000;

  useEffect(() => {
    if (!isOpen || !schemeCode) return;
    let cancelled = false;

    const load = async () => {
      setError('');
      const cachedMetrics = metricsCache.get(schemeCode);
      const cachedNav = navCache.get(schemeCode);
      if (cachedMetrics && cachedNav) {
        setMetrics(cachedMetrics);
        setNavData(cachedNav);
        return;
      }

      setLoading(true);
      try {
        const toDate = new Date();
        const fromDate = new Date();
        fromDate.setFullYear(fromDate.getFullYear() - 1);

        const [metricsRes, navRes] = await Promise.all([
          cachedMetrics
            ? Promise.resolve(cachedMetrics)
            : invokePartnerApi('get_mf_scheme_metrics', { schemeCode }),
          cachedNav
            ? Promise.resolve(cachedNav)
            : invokePartnerApi('get_mf_scheme_nav', {
                schemeCode,
                from: formatIsoDate(fromDate),
                to: formatIsoDate(toDate),
              }),
        ]);

        if (cancelled) return;
        metricsCache.set(schemeCode, metricsRes);
        navCache.set(schemeCode, navRes);
        setMetrics(metricsRes);
        setNavData(navRes || { points: [], meta: {} });
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Failed to load scheme analytics from WealthTicker.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, schemeCode]);

  // Pick best available historical CAGR default when metrics arrive
  useEffect(() => {
    const r = metrics?.returns;
    if (!r) return;
    if (r.y5 != null) setCagrSource('y5');
    else if (r.y3 != null) setCagrSource('y3');
    else if (r.y10 != null) setCagrSource('y10');
    else setCagrSource('custom');
  }, [metrics]);

  // Seed Tax Estimator gain from holding's unrealized gain when opened
  useEffect(() => {
    if (!isOpen || !scheme) return;
    const val = Number(scheme.currentValue ?? scheme.amount) || 0;
    const inv = Number(scheme.investmentAmount) || 0;
    if (val > 0 && inv > 0) {
      setTaxGainInput(String(Math.max(0, Math.round(val - inv))));
    } else {
      setTaxGainInput('150000');
    }
  }, [isOpen, scheme]);

  // Lazy-fetch SEBI categories for Peer Benchmark tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'peer') return;
    if (categoriesListCache) {
      setCategoriesList(categoriesListCache);
      return;
    }
    let cancelled = false;
    setPeerLoading(true);
    invokePartnerApi('get_mf_categories', {})
      .then((res) => {
        if (cancelled) return;
        const items = Array.isArray(res?.items) ? res.items : [];
        categoriesListCache = items;
        setCategoriesList(items);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPeerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab]);

  // Lazy-fetch Direct/Regular twin for Fee Drag Estimator tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'feedrag' || !schemeCode) return;
    if (twinCache.has(schemeCode)) {
      setTwinScheme(twinCache.get(schemeCode));
      return;
    }
    const baseInfo = metrics || scheme;
    const baseName = extractBaseSchemeName(baseInfo?.schemeName);
    if (baseName.length < 2) return;

    const targetPlan = String(baseInfo?.plan || '').toLowerCase() === 'direct' ? 'Regular' : 'Direct';
    let cancelled = false;
    setTwinLoading(true);
    invokePartnerApi('search_mf_schemes', {
      search: baseName,
      plan: targetPlan,
      option: baseInfo?.option || undefined,
      limit: 10,
    })
      .then((res) => {
        if (cancelled) return;
        const items = Array.isArray(res?.items) ? res.items : [];
        const match =
          items.find((it) => extractBaseSchemeName(it.schemeName).toLowerCase() === baseName.toLowerCase()) ||
          items[0] ||
          null;
        twinCache.set(schemeCode, match);
        setTwinScheme(match);
      })
      .catch(() => {
        if (!cancelled) setTwinScheme(null);
      })
      .finally(() => {
        if (!cancelled) setTwinLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, schemeCode, metrics, scheme]);

  const effectiveRate = useMemo(() => {
    const r = metrics?.returns || {};
    if (cagrSource === 'y3' && r.y3 != null) return Number(r.y3);
    if (cagrSource === 'y5' && r.y5 != null) return Number(r.y5);
    if (cagrSource === 'y10' && r.y10 != null) return Number(r.y10);
    return Number(customRate) || 0;
  }, [cagrSource, customRate, metrics]);

  const filteredNavPoints = useMemo(() => {
    const pts = Array.isArray(navData?.points) ? navData.points : [];
    if (pts.length === 0) return [];
    const sorted = [...pts]
      .filter((p) => p?.date && Number(p?.nav) > 0)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const rangeDef = NAV_RANGES.find((r) => r.key === navRange);
    if (!rangeDef || navRange === '1Y') return sorted;

    const latestDate = new Date(sorted[sorted.length - 1].date);
    const cutoff = new Date(latestDate);
    cutoff.setDate(cutoff.getDate() - rangeDef.days);
    const cutoffIso = formatIsoDate(cutoff);
    return sorted.filter((p) => p.date >= cutoffIso);
  }, [navData, navRange]);

  const navPeriodReturn = useMemo(() => {
    if (filteredNavPoints.length < 2) return null;
    const first = Number(filteredNavPoints[0].nav);
    const last = Number(filteredNavPoints[filteredNavPoints.length - 1].nav);
    if (!first || !last) return null;
    return ((last - first) / first) * 100;
  }, [filteredNavPoints]);

  const backtest = useMemo(
    () =>
      isLumpsum
        ? computeTrailingLumpsumBacktest(navData?.points, simAmount)
        : computeTrailingSipBacktest(navData?.points, simAmount),
    [navData, simAmount, isLumpsum],
  );

  const info = metrics || scheme || {};
  const returns = metrics?.returns || {};
  const risk = metrics?.risk || {};
  const vsBenchmark = metrics?.vsBenchmark || null;
  const inception = formatInceptionDate(info.inceptionDate);
  const benchmarkTrailing = useMemo(() => {
    const rows = Array.isArray(vsBenchmark?.trailing) ? vsBenchmark.trailing : [];
    return rows.map((row) => ({
      ...row,
      label: BENCHMARK_PERIOD_LABELS[row.period] || String(row.period || '').toUpperCase(),
    }));
  }, [vsBenchmark]);
  const benchmarkChartData = useMemo(
    () => benchmarkTrailing.filter((r) => r.fund != null && r.benchmark != null),
    [benchmarkTrailing],
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !scheme) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'stretch',
        padding: 0,
      }}
      onClick={onClose}
    >
      <div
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
            alignItems: 'flex-start',
            gap: '1rem',
            background: '#f8fafc',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                {info.schemeName}
              </h3>
              <span
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  color: 'var(--primary)',
                  background: '#eef2ff',
                  padding: '0.15rem 0.55rem',
                  borderRadius: '999px',
                }}
              >
                {isLumpsum
                  ? `Lumpsum: ${formatInr(simAmount)}`
                  : `SIP: ${formatInr(simAmount)}/mo`}
                {enteredAmount <= 0 ? ' (Simulated)' : ''}
              </span>
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.25rem' }}>
              {[
                info.amc,
                info.subCategory || info.category,
                [info.plan, info.option].filter(Boolean).join(' · '),
                `Code: ${schemeCode}`,
              ]
                .filter(Boolean)
                .join(' • ')}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#64748b',
              cursor: 'pointer',
              padding: '0.25rem',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Snapshot Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: '0.75rem',
            padding: '0.85rem 1.25rem',
            borderBottom: '1px solid #e5e7eb',
            background: '#ffffff',
          }}
        >
          <div>
            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Latest NAV</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
              {info.latestNav != null ? `₹${Number(info.latestNav).toFixed(4)}` : '—'}
            </div>
            {info.navDate && <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{info.navDate}</div>}
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Fund Size (AUM)</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
              {formatAumCr(info.aum)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Expense Ratio</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
              {info.expenseRatio != null ? `${info.expenseRatio}%` : '—'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Inception Date</div>
            <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
              {inception.formatted}
            </div>
            {inception.age && <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{inception.age}</div>}
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Rating</div>
            <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#d97706' }}>
              {info.rating != null ? `${'★'.repeat(info.rating)}${'☆'.repeat(Math.max(0, 5 - info.rating))}` : '—'}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div
          style={{
            display: 'flex',
            gap: '0.4rem',
            flexWrap: 'wrap',
            padding: '0.6rem 1.25rem',
            borderBottom: '1px solid #e5e7eb',
            background: '#f8fafc',
          }}
        >
          {[
            { id: 'returns', label: 'Returns & Projection', icon: TrendingUp },
            { id: 'nav', label: 'NAV & 1Y Backtest', icon: BarChart3 },
            { id: 'benchmark', label: 'vs Benchmark', icon: Scale },
            { id: 'risk', label: 'Risk Ratios', icon: Activity },
            { id: 'peer', label: 'Peer Benchmark', icon: Award },
            { id: 'feedrag', label: 'Direct vs Regular', icon: Percent },
            { id: 'tax', label: 'Tax Estimator', icon: Receipt },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.42rem 0.85rem',
                  borderRadius: '8px',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid var(--primary)' : '1px solid transparent',
                  background: active ? 'var(--primary)' : 'transparent',
                  color: active ? '#ffffff' : '#475569',
                }}
              >
                <Icon size={15} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div style={{ padding: '1.15rem 1.25rem', overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', padding: '3rem 0', color: '#64748b' }}>
              <Loader2 size={20} className="spin" />
              <span>Loading WealthTicker fund metrics &amp; NAV history...</span>
            </div>
          ) : error ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '1rem', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', fontSize: '0.88rem' }}>
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          ) : (
            <>
              {/* TAB 1: Returns & SIP Projection */}
              {activeTab === 'returns' && (
                <div>
                  <h4 style={{ margin: '0 0 0.65rem', fontSize: '0.9rem', fontWeight: 700, color: '#0f172a' }}>
                    Trailing Returns (CAGR for &gt; 1Y)
                  </h4>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(84px, 1fr))',
                      gap: '0.5rem',
                      marginBottom: '1.35rem',
                    }}
                  >
                    {RETURN_PERIODS.map((p) => {
                      const val = returns[p.key];
                      const num = Number(val);
                      const color = val == null ? '#64748b' : num >= 0 ? '#15803d' : '#b91c1c';
                      return (
                        <div
                          key={p.key}
                          style={{
                            padding: '0.55rem 0.6rem',
                            border: '1px solid #e2e8f0',
                            borderRadius: '8px',
                            background: '#f8fafc',
                            textAlign: 'center',
                          }}
                        >
                          <div style={{ fontSize: '0.72rem', color: '#64748b', marginBottom: '0.15rem' }}>
                            {p.label}
                          </div>
                          <div style={{ fontSize: '0.88rem', fontWeight: 700, color }}>
                            {formatPct(val)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* SIP Future Value Estimator */}
                  <div
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      padding: '0.95rem 1rem',
                      background: '#fafafa',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                        marginBottom: '0.85rem',
                      }}
                    >
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: '#0f172a' }}>
                          {isLumpsum
                            ? `Lumpsum Projection for ${formatInr(simAmount)}`
                            : `SIP Projection for ${formatInr(simAmount)}/month`}
                        </h4>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.15rem' }}>
                          Assumed annual return: <strong>{effectiveRate.toFixed(2)}% p.a.</strong>
                          {info.expenseRatio != null && (
                            <span> • Annual TER ~{info.expenseRatio}%</span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        {[
                          { id: 'y3', label: '3Y CAGR', disabled: returns.y3 == null },
                          { id: 'y5', label: '5Y CAGR', disabled: returns.y5 == null },
                          { id: 'y10', label: '10Y CAGR', disabled: returns.y10 == null },
                          { id: 'custom', label: 'Custom %', disabled: false },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={opt.disabled}
                            onClick={() => setCagrSource(opt.id)}
                            style={{
                              padding: '0.25rem 0.6rem',
                              borderRadius: '999px',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: opt.disabled ? 'not-allowed' : 'pointer',
                              opacity: opt.disabled ? 0.45 : 1,
                              border: cagrSource === opt.id ? '1px solid var(--primary)' : '1px solid #cbd5e1',
                              background: cagrSource === opt.id ? 'var(--primary)' : '#ffffff',
                              color: cagrSource === opt.id ? '#ffffff' : '#334155',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                        {cagrSource === 'custom' && (
                          <input
                            type="number"
                            step="0.5"
                            value={customRate}
                            onChange={(e) => setCustomRate(e.target.value)}
                            style={{
                              width: '64px',
                              padding: '0.22rem 0.45rem',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              fontSize: '0.8rem',
                            }}
                          />
                        )}
                      </div>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', textAlign: 'left' }}>
                            <th style={{ padding: '0.45rem 0.5rem' }}>Horizon</th>
                            <th style={{ padding: '0.45rem 0.5rem' }}>Total Invested</th>
                            <th style={{ padding: '0.45rem 0.5rem' }}>Estimated Gain</th>
                            <th style={{ padding: '0.45rem 0.5rem' }}>Projected Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[3, 5, 10, 15].map((yrs) => {
                            const proj = isLumpsum
                              ? computeLumpsumFutureValue(simAmount, effectiveRate, yrs)
                              : computeSipFutureValue(simAmount, effectiveRate, yrs);
                            return (
                              <tr key={yrs} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                <td style={{ padding: '0.5rem', fontWeight: 600 }}>{yrs} Years</td>
                                <td style={{ padding: '0.5rem' }}>{formatInr(proj.invested)}</td>
                                <td style={{ padding: '0.5rem', color: proj.gain >= 0 ? '#15803d' : '#b91c1c', fontWeight: 600 }}>
                                  +{formatInr(proj.gain)}
                                </td>
                                <td style={{ padding: '0.5rem', fontWeight: 700, color: '#0f172a' }}>
                                  {formatInr(proj.value)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: NAV History & 1Y SIP Backtest */}
              {activeTab === 'nav' && (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      marginBottom: '0.75rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      {NAV_RANGES.map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          onClick={() => setNavRange(r.key)}
                          style={{
                            padding: '0.25rem 0.7rem',
                            borderRadius: '999px',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            border: navRange === r.key ? '1px solid var(--primary)' : '1px solid #cbd5e1',
                            background: navRange === r.key ? 'var(--primary)' : '#ffffff',
                            color: navRange === r.key ? '#ffffff' : '#334155',
                          }}
                        >
                          {r.label}
                        </button>
                      ))}
                      {navPeriodReturn != null && (
                        <span
                          style={{
                            marginLeft: '0.4rem',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            color: navPeriodReturn >= 0 ? '#15803d' : '#b91c1c',
                          }}
                        >
                          {formatPct(navPeriodReturn)} ({navRange})
                        </span>
                      )}
                    </div>
                    {navData?.meta?.truncated && (
                      <span style={{ fontSize: '0.72rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <Info size={13} /> Free tier provides trailing ~1Y daily NAV
                      </span>
                    )}
                  </div>

                  {filteredNavPoints.length > 1 ? (
                    <div style={{ width: '100%', height: 240, marginBottom: '1.15rem' }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={filteredNavPoints} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                          <defs>
                            <linearGradient id="navFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#2563eb" stopOpacity={0.25} />
                              <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis
                            dataKey="date"
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            minTickGap={35}
                          />
                          <YAxis
                            domain={['auto', 'auto']}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={(v) => `₹${v}`}
                            width={58}
                          />
                          <Tooltip
                            formatter={(v) => [`₹${Number(v).toFixed(4)}`, 'NAV']}
                            labelFormatter={(lbl) => `Date: ${lbl}`}
                          />
                          <Area
                            type="monotone"
                            dataKey="nav"
                            stroke="#2563eb"
                            strokeWidth={2}
                            fill="url(#navFill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
                      No NAV history points available for this period.
                    </p>
                  )}

                  {/* Trailing 1-Year SIP Backtest */}
                  {backtest && (
                    <div
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        padding: '0.9rem 1rem',
                        background: '#f8fafc',
                      }}
                    >
                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.2rem' }}>
                        {isLumpsum
                          ? `Actual Trailing 1Y Lumpsum Backtest (${formatInr(simAmount)})`
                          : `Actual Trailing ${backtest.months}-Month SIP Backtest (${formatInr(simAmount)}/mo)`}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: '0.75rem' }}>
                        {isLumpsum
                          ? `Simulated lumpsum invested on ${backtest.firstDate} held through ${backtest.lastDate} at actual NAVs`
                          : `Simulated monthly installments from ${backtest.firstDate} to ${backtest.lastDate} at actual historical NAVs`}
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                          gap: '0.75rem',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Total Invested</div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700 }}>{formatInr(backtest.invested)}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Units Accumulated</div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700 }}>{backtest.totalUnits.toFixed(3)}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Current Value</div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
                            {formatInr(backtest.currentValue)}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Gain / Abs. Return</div>
                          <div
                            style={{
                              fontSize: '0.95rem',
                              fontWeight: 700,
                              color: backtest.gain >= 0 ? '#15803d' : '#b91c1c',
                            }}
                          >
                            {backtest.gain >= 0 ? '+' : ''}
                            {formatInr(backtest.gain)} ({formatPct(backtest.absReturnPct)})
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: vs Benchmark */}
              {activeTab === 'benchmark' && (
                <div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                      gap: '0.75rem',
                      marginBottom: '1.1rem',
                    }}
                  >
                    <div style={{ padding: '0.7rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Benchmark Index</div>
                      <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                        {vsBenchmark?.benchmark?.name || risk.benchmark || '—'}
                      </div>
                      {vsBenchmark?.asOf && (
                        <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '0.1rem' }}>
                          As of {vsBenchmark.asOf}
                        </div>
                      )}
                    </div>
                    <div style={{ padding: '0.7rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Alpha</div>
                      <div
                        style={{
                          fontSize: '0.98rem',
                          fontWeight: 700,
                          color: risk.alpha == null ? '#0f172a' : Number(risk.alpha) >= 0 ? '#15803d' : '#b91c1c',
                          marginTop: '0.15rem',
                        }}
                      >
                        {risk.alpha != null ? `${Number(risk.alpha) > 0 ? '+' : ''}${Number(risk.alpha).toFixed(2)}%` : '—'}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '0.1rem' }}>
                        Excess return vs benchmark
                      </div>
                    </div>
                    <div style={{ padding: '0.7rem 0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Beta</div>
                      <div style={{ fontSize: '0.98rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                        {risk.beta != null ? Number(risk.beta).toFixed(3) : '—'}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '0.1rem' }}>
                        {risk.beta == null
                          ? 'Market sensitivity'
                          : Number(risk.beta) < 1
                          ? 'Less volatile than benchmark'
                          : Number(risk.beta) > 1
                          ? 'More volatile than benchmark'
                          : 'Moves in line with benchmark'}
                      </div>
                    </div>
                  </div>

                  {benchmarkTrailing.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
                      Benchmark comparison data is not available for this scheme.
                    </p>
                  ) : (
                    <>
                      {benchmarkChartData.length > 0 && (
                        <div style={{ width: '100%', height: 220, marginBottom: '1.1rem' }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={benchmarkChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                              <YAxis
                                tick={{ fontSize: 11, fill: '#64748b' }}
                                tickFormatter={(v) => `${v}%`}
                                width={46}
                              />
                              <Tooltip formatter={(v) => [`${Number(v).toFixed(2)}%`]} />
                              <Legend wrapperStyle={{ fontSize: '0.78rem' }} />
                              <Bar dataKey="fund" name="Scheme" fill="#2563eb" radius={[4, 4, 0, 0]} />
                              <Bar dataKey="benchmark" name="Benchmark" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}

                      <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', textAlign: 'left' }}>
                              <th style={{ padding: '0.55rem 0.75rem' }}>Period</th>
                              <th style={{ padding: '0.55rem 0.75rem' }}>Scheme</th>
                              <th style={{ padding: '0.55rem 0.75rem' }}>Benchmark</th>
                              <th style={{ padding: '0.55rem 0.75rem' }}>Excess (Alpha)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {benchmarkTrailing.map((row) => {
                              const excessNum = Number(row.excess);
                              const excessColor =
                                row.excess == null ? '#64748b' : excessNum >= 0 ? '#15803d' : '#b91c1c';
                              return (
                                <tr key={row.period} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                  <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600, color: '#0f172a' }}>
                                    {row.label}
                                  </td>
                                  <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>
                                    {formatPct(row.fund)}
                                  </td>
                                  <td style={{ padding: '0.5rem 0.75rem', color: '#475569' }}>
                                    {formatPct(row.benchmark)}
                                  </td>
                                  <td style={{ padding: '0.5rem 0.75rem', fontWeight: 700, color: excessColor }}>
                                    {formatPct(row.excess)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 4: Risk & Benchmark */}
              {activeTab === 'risk' && (
                <div>
                  <div style={{ fontSize: '0.84rem', color: '#475569', marginBottom: '0.9rem' }}>
                    Benchmark Index: <strong>{risk.benchmark || 'Not specified'}</strong>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: '0.75rem',
                    }}
                  >
                    {[
                      {
                        label: 'Alpha',
                        value: risk.alpha != null ? `${Number(risk.alpha).toFixed(2)}%` : '—',
                        desc: 'Excess return generated over benchmark',
                      },
                      {
                        label: 'Beta',
                        value: risk.beta != null ? Number(risk.beta).toFixed(3) : '—',
                        desc: 'Sensitivity vs benchmark (1.0 = moves in line)',
                      },
                      {
                        label: 'Sharpe Ratio',
                        value: risk.sharpe != null ? Number(risk.sharpe).toFixed(3) : '—',
                        desc: 'Return per unit of total volatility (higher is better)',
                      },
                      {
                        label: 'Sortino Ratio',
                        value: risk.sortino != null ? Number(risk.sortino).toFixed(3) : '—',
                        desc: 'Return per unit of downside volatility',
                      },
                      {
                        label: 'Volatility (Std Dev)',
                        value: risk.volatility != null ? `${Number(risk.volatility).toFixed(2)}%` : '—',
                        desc: 'Annualized price fluctuation',
                      },
                      {
                        label: 'Max Drawdown (3Y)',
                        value: risk.maxDrawdown3y != null ? `${Number(risk.maxDrawdown3y).toFixed(2)}%` : '—',
                        desc: 'Worst peak-to-trough fall in last 3 years',
                      },
                      {
                        label: 'Max Drawdown (All-Time)',
                        value: risk.maxDrawdown != null ? `${Number(risk.maxDrawdown).toFixed(2)}%` : '—',
                        desc: 'Worst historical peak-to-trough fall',
                      },
                    ].map((m) => (
                      <div
                        key={m.label}
                        style={{
                          padding: '0.75rem 0.85rem',
                          border: '1px solid #e2e8f0',
                          borderRadius: '10px',
                          background: '#f8fafc',
                        }}
                      >
                        <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>{m.label}</div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0.2rem 0' }}>
                          {m.value}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b', lineHeight: 1.35 }}>{m.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 5: Category Peer Benchmark */}
              {activeTab === 'peer' && (() => {
                const subCat = info.subCategory;
                const catAvg = categoriesList.find(
                  (c) => String(c.subCategory || '').toLowerCase() === String(subCat || '').toLowerCase(),
                );
                const peerRows = [
                  { label: '1 Year Return', fund: returns.y1, avg: catAvg?.avgRet1y, higherBetter: true },
                  { label: '3 Year CAGR', fund: returns.y3, avg: catAvg?.avgRet3y, higherBetter: true },
                  { label: '5 Year CAGR', fund: returns.y5, avg: catAvg?.avgRet5y, higherBetter: true },
                  { label: 'Expense Ratio (TER)', fund: info.expenseRatio, avg: catAvg?.avgExpenseRatio, higherBetter: false },
                ];
                const rankMetrics = Array.isArray(metrics?.categoryRank?.metrics)
                  ? metrics.categoryRank.metrics
                  : [];

                return (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div style={{ fontSize: '0.86rem', color: '#334155' }}>
                        SEBI Sub-Category: <strong>{subCat || '—'}</strong>
                        {catAvg?.fundCount ? ` (${catAvg.fundCount} peer funds)` : ''}
                      </div>
                      {peerLoading && (
                        <span style={{ fontSize: '0.78rem', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Loader2 size={14} className="spin" /> Loading category averages...
                        </span>
                      )}
                    </div>

                    <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px', marginBottom: '1.1rem' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', textAlign: 'left' }}>
                            <th style={{ padding: '0.55rem 0.75rem' }}>Metric</th>
                            <th style={{ padding: '0.55rem 0.75rem' }}>This Scheme</th>
                            <th style={{ padding: '0.55rem 0.75rem' }}>Category Avg</th>
                            <th style={{ padding: '0.55rem 0.75rem' }}>Difference</th>
                          </tr>
                        </thead>
                        <tbody>
                          {peerRows.map((row) => {
                            const fNum = row.fund != null ? Number(row.fund) : null;
                            const aNum = row.avg != null ? Number(row.avg) : null;
                            const diff = fNum != null && aNum != null ? fNum - aNum : null;
                            const isGood = diff == null ? null : row.higherBetter ? diff >= 0 : diff <= 0;
                            return (
                              <tr key={row.label} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                <td style={{ padding: '0.55rem 0.75rem', fontWeight: 600 }}>{row.label}</td>
                                <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700 }}>
                                  {fNum != null ? formatPct(fNum, row.higherBetter) : '—'}
                                </td>
                                <td style={{ padding: '0.55rem 0.75rem', color: '#475569' }}>
                                  {aNum != null ? formatPct(aNum, row.higherBetter) : '—'}
                                </td>
                                <td
                                  style={{
                                    padding: '0.55rem 0.75rem',
                                    fontWeight: 700,
                                    color: isGood == null ? '#64748b' : isGood ? '#15803d' : '#b91c1c',
                                  }}
                                >
                                  {diff != null ? formatPct(diff) : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {rankMetrics.length > 0 && (
                      <div>
                        <h4 style={{ margin: '0 0 0.6rem', fontSize: '0.88rem', fontWeight: 700, color: '#0f172a' }}>
                          Peer Percentile Ranking
                        </h4>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.65rem' }}>
                          {rankMetrics.map((rk) => (
                            <div key={rk.key} style={{ padding: '0.65rem 0.75rem', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#f8fafc' }}>
                              <div style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>
                                {rk.key}
                              </div>
                              <div style={{ fontSize: '0.98rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                                #{rk.rank} <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#64748b' }}>of {rk.of}</span>
                              </div>
                              <div style={{ fontSize: '0.74rem', fontWeight: 600, color: Number(rk.percentile) >= 50 ? '#15803d' : '#b45309', marginTop: '0.1rem' }}>
                                {rk.percentile}th percentile
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* TAB 6: Direct vs Regular Fee Drag Estimator */}
              {activeTab === 'feedrag' && (() => {
                const curTer = Number(info.expenseRatio);
                const twinTer = Number(twinScheme?.expenseRatio);
                const hasBothTer = Number.isFinite(curTer) && Number.isFinite(twinTer);
                const isCurDirect = String(info.plan || '').toLowerCase() === 'direct';
                const directTer = isCurDirect ? curTer : twinTer;
                const regularTer = isCurDirect ? twinTer : curTer;
                const terDiff = hasBothTer ? Math.abs(regularTer - directTer) : 0;
                const baseGrossRate = effectiveRate > 0 ? effectiveRate : 12;
                const directRate = isCurDirect ? baseGrossRate : baseGrossRate + terDiff;
                const regularRate = isCurDirect ? Math.max(0, baseGrossRate - terDiff) : baseGrossRate;

                return (
                  <div>
                    {twinLoading ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '1.5rem 0', color: '#64748b' }}>
                        <Loader2 size={18} className="spin" />
                        <span>Finding Direct / Regular counterpart scheme...</span>
                      </div>
                    ) : !twinScheme ? (
                      <div style={{ padding: '1rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.85rem', color: '#475569' }}>
                        Could not find an exact Direct/Regular twin scheme in WealthTicker for comparison.
                      </div>
                    ) : (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                          <div style={{ padding: '0.75rem 0.9rem', border: '1px solid #bbf7d0', borderRadius: '10px', background: '#f0fdf4' }}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#166534' }}>DIRECT PLAN TER</div>
                            <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                              {Number.isFinite(directTer) ? `${directTer.toFixed(2)}% p.a.` : '—'}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '0.15rem' }}>
                              {isCurDirect ? info.schemeName : twinScheme.schemeName}
                            </div>
                          </div>
                          <div style={{ padding: '0.75rem 0.9rem', border: '1px solid #fecaca', borderRadius: '10px', background: '#fef2f2' }}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#991b1b' }}>REGULAR PLAN TER</div>
                            <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#0f172a', marginTop: '0.15rem' }}>
                              {Number.isFinite(regularTer) ? `${regularTer.toFixed(2)}% p.a.` : '—'}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '0.15rem' }}>
                              {isCurDirect ? twinScheme.schemeName : info.schemeName}
                            </div>
                          </div>
                          <div style={{ padding: '0.75rem 0.9rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>ANNUAL FEE DRAG</div>
                            <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--primary)', marginTop: '0.15rem' }}>
                              {hasBothTer ? `${terDiff.toFixed(2)}% / yr` : '—'}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '0.15rem' }}>
                              Simulated on {formatInr(simAmount)}{isLumpsum ? ' Lumpsum' : '/mo SIP'}
                            </div>
                          </div>
                        </div>

                        {hasBothTer && (
                          <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', textAlign: 'left' }}>
                                  <th style={{ padding: '0.55rem 0.75rem' }}>Horizon</th>
                                  <th style={{ padding: '0.55rem 0.75rem' }}>Direct Corpus ({directRate.toFixed(2)}%)</th>
                                  <th style={{ padding: '0.55rem 0.75rem' }}>Regular Corpus ({regularRate.toFixed(2)}%)</th>
                                  <th style={{ padding: '0.55rem 0.75rem' }}>Fee Drag Difference</th>
                                </tr>
                              </thead>
                              <tbody>
                                {[5, 10, 15, 20].map((yrs) => {
                                  const dProj = isLumpsum
                                    ? computeLumpsumFutureValue(simAmount, directRate, yrs)
                                    : computeSipFutureValue(simAmount, directRate, yrs);
                                  const rProj = isLumpsum
                                    ? computeLumpsumFutureValue(simAmount, regularRate, yrs)
                                    : computeSipFutureValue(simAmount, regularRate, yrs);
                                  const diff = dProj.value - rProj.value;
                                  return (
                                    <tr key={yrs} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                      <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>{yrs} Years</td>
                                      <td style={{ padding: '0.5rem 0.75rem', fontWeight: 700, color: '#15803d' }}>
                                        {formatInr(dProj.value)}
                                      </td>
                                      <td style={{ padding: '0.5rem 0.75rem' }}>{formatInr(rProj.value)}</td>
                                      <td style={{ padding: '0.5rem 0.75rem', fontWeight: 700, color: '#b45309' }}>
                                        +{formatInr(diff)}
                                      </td>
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
                );
              })()}

              {/* TAB 7: Post-Tax Gain Estimator */}
              {activeTab === 'tax' && (() => {
                const tax = metrics?.taxation || {};
                const treatment = String(tax.treatment || 'equity').toUpperCase();
                const ltcgMonths = Number(tax.ltcgAfterMonths) || 12;
                const stcgRate = Number(tax.stcgRate ?? 20);
                const ltcgRate = Number(tax.ltcgRate ?? 12.5);
                const exemption = taxHoldingType === 'ltcg' ? (Number(tax.ltcgExemption) || 0) : 0;
                const grossGain = Math.max(0, Number(taxGainInput) || 0);
                const taxableGain = Math.max(0, grossGain - exemption);
                const applicableRate = taxHoldingType === 'ltcg' ? ltcgRate : stcgRate;
                const estTax = (taxableGain * applicableRate) / 100;
                const netGain = grossGain - estTax;

                return (
                  <div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', padding: '0.8rem 0.95rem', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                      <div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>TAX TREATMENT</div>
                        <div style={{ fontSize: '0.96rem', fontWeight: 700, color: '#0f172a' }}>
                          {treatment} • STCG {stcgRate}% • LTCG {ltcgRate}% (after {ltcgMonths}m)
                        </div>
                        {Number(tax.ltcgExemption) > 0 && (
                          <div style={{ fontSize: '0.74rem', color: '#15803d', fontWeight: 600 }}>
                            Annual LTCG Exemption: {formatInr(tax.ltcgExemption)}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        {[
                          { id: 'ltcg', label: `Long-Term (>= ${ltcgMonths}m)` },
                          { id: 'stcg', label: `Short-Term (< ${ltcgMonths}m)` },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setTaxHoldingType(opt.id)}
                            style={{
                              padding: '0.32rem 0.7rem',
                              borderRadius: '999px',
                              fontSize: '0.76rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              border: taxHoldingType === opt.id ? '1px solid var(--primary)' : '1px solid #cbd5e1',
                              background: taxHoldingType === opt.id ? 'var(--primary)' : '#ffffff',
                              color: taxHoldingType === opt.id ? '#ffffff' : '#334155',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '0.3rem' }}>
                        Estimated Capital Gain (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        className="conversational-input"
                        value={taxGainInput}
                        onChange={(e) => setTaxGainInput(e.target.value)}
                        style={{ maxWidth: '240px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
                      <div style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#fafafa' }}>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Gross Gain</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700 }}>{formatInr(grossGain)}</div>
                      </div>
                      <div style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#fafafa' }}>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Exemption Applied</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700, color: '#15803d' }}>{formatInr(exemption)}</div>
                      </div>
                      <div style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid #fecaca', background: '#fef2f2' }}>
                        <div style={{ fontSize: '0.72rem', color: '#991b1b' }}>Estimated Tax ({applicableRate}%)</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700, color: '#b91c1c' }}>{formatInr(estTax)}</div>
                      </div>
                      <div style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid #bbf7d0', background: '#f0fdf4' }}>
                        <div style={{ fontSize: '0.72rem', color: '#166534' }}>Net Post-Tax Gain</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700, color: '#15803d' }}>{formatInr(netGain)}</div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default MfSchemeResearchModal;
