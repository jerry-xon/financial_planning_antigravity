import React, { useEffect, useMemo, useState } from 'react';
import { X, Scale, Loader2, AlertCircle, Trash2 } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { invokePartnerApi } from '../../lib/partnerApi';
import MfSchemeSearchBar, { textOf } from './MfSchemeSearchBar';

const compareMetricsCache = new Map();
const compareNavCache = new Map();

const LINE_COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea'];

function formatIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

function formatAumCr(aum) {
  const num = Number(aum);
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

function formatAge(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  const yrs = (Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  const formatted = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return yrs >= 0 ? `${formatted} (${yrs.toFixed(1)}y)` : formatted;
}

function getBestIndex(values, mode = 'max') {
  let bestIdx = -1;
  let bestVal = null;
  values.forEach((v, idx) => {
    const num = Number(v);
    if (v == null || !Number.isFinite(num)) return;
    if (bestVal === null || (mode === 'max' ? num > bestVal : num < bestVal)) {
      bestVal = num;
      bestIdx = idx;
    }
  });
  // Only highlight if at least 2 valid values exist
  const validCount = values.filter((v) => v != null && Number.isFinite(Number(v))).length;
  return validCount >= 2 ? bestIdx : -1;
}

function buildNormalizedNavSeries(selectedSchemes, navByCode) {
  const seriesList = selectedSchemes
    .map((s) => {
      const code = String(s.schemeCode);
      const pts = Array.isArray(navByCode[code]?.points) ? navByCode[code].points : [];
      const sorted = [...pts]
        .filter((p) => p?.date && Number(p?.nav) > 0)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      if (sorted.length < 2) return null;
      const baseNav = Number(sorted[0].nav);
      const byDate = new Map();
      for (const p of sorted) {
        byDate.set(p.date, (Number(p.nav) / baseNav) * 100);
      }
      return { code, byDate, dates: sorted.map((p) => p.date) };
    })
    .filter(Boolean);

  if (seriesList.length < 2) return [];

  // Use union of dates sorted, carrying forward last known normalized value for alignment
  const allDatesSet = new Set();
  for (const s of seriesList) {
    for (const d of s.dates) allDatesSet.add(d);
  }
  const allDates = Array.from(allDatesSet).sort();
  const lastVal = {};

  return allDates
    .map((date) => {
      const row = { date };
      for (const s of seriesList) {
        if (s.byDate.has(date)) {
          lastVal[s.code] = Number(s.byDate.get(date).toFixed(2));
        }
        if (lastVal[s.code] !== undefined) {
          row[`s_${s.code}`] = lastVal[s.code];
        }
      }
      return row;
    })
    .filter((row) => seriesList.every((s) => row[`s_${s.code}`] !== undefined));
}

const RETURN_ROWS = [
  { key: 'm1', label: '1 Month' },
  { key: 'm3', label: '3 Months' },
  { key: 'm6', label: '6 Months' },
  { key: 'ytd', label: 'YTD' },
  { key: 'y1', label: '1 Year' },
  { key: 'y3', label: '3 Years (CAGR)' },
  { key: 'y5', label: '5 Years (CAGR)' },
  { key: 'y10', label: '10 Years (CAGR)' },
  { key: 'inception', label: 'Since Inception' },
];

const RANK_ROWS = [
  { key: 'ret1y', label: '1Y Rank' },
  { key: 'ret3y', label: '3Y Rank' },
  { key: 'ret5y', label: '5Y Rank' },
  { key: 'sharpe', label: 'Sharpe Rank' },
  { key: 'sortino', label: 'Sortino Rank' },
];

const MfSchemeCompareModal = ({ isOpen, onClose, initialSchemes = [] }) => {
  const [selectedSchemes, setSelectedSchemes] = useState([]);
  const [metricsByCode, setMetricsByCode] = useState({});
  const [navByCode, setNavByCode] = useState({});
  const [loadingCodes, setLoadingCodes] = useState({});
  const [error, setError] = useState('');

  // Seed up to 4 unique WealthTicker schemes when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const seen = new Set();
    const seeded = [];
    for (const s of initialSchemes) {
      if (!s?.schemeCode) continue;
      const code = String(s.schemeCode);
      if (seen.has(code)) continue;
      seen.add(code);
      seeded.push({
        schemeCode: s.schemeCode,
        schemeName: textOf(s.schemeName) || `Scheme #${code}`,
        amc: textOf(s.amc),
        plan: textOf(s.plan),
        option: textOf(s.option),
      });
      if (seeded.length >= 4) break;
    }
    setSelectedSchemes(seeded);
    setError('');
  }, [isOpen, initialSchemes]);

  // Fetch metrics + 1Y NAV for any selected scheme not yet loaded
  useEffect(() => {
    if (!isOpen || selectedSchemes.length === 0) return;
    let cancelled = false;

    const toFetch = selectedSchemes.filter((s) => {
      const code = String(s.schemeCode);
      return !metricsByCode[code] || !navByCode[code];
    });
    if (toFetch.length === 0) return;

    const toDate = new Date();
    const fromDate = new Date();
    fromDate.setFullYear(fromDate.getFullYear() - 1);
    const fromIso = formatIsoDate(fromDate);
    const toIso = formatIsoDate(toDate);

    toFetch.forEach(async (s) => {
      const code = String(s.schemeCode);
      const cachedM = compareMetricsCache.get(code);
      const cachedN = compareNavCache.get(code);
      if (cachedM && cachedN) {
        if (!cancelled) {
          setMetricsByCode((prev) => ({ ...prev, [code]: cachedM }));
          setNavByCode((prev) => ({ ...prev, [code]: cachedN }));
        }
        return;
      }

      setLoadingCodes((prev) => ({ ...prev, [code]: true }));
      try {
        const [mRes, nRes] = await Promise.all([
          cachedM ? Promise.resolve(cachedM) : invokePartnerApi('get_mf_scheme_metrics', { schemeCode: code }),
          cachedN ? Promise.resolve(cachedN) : invokePartnerApi('get_mf_scheme_nav', { schemeCode: code, from: fromIso, to: toIso }),
        ]);
        if (cancelled) return;
        compareMetricsCache.set(code, mRes);
        compareNavCache.set(code, nRes);
        setMetricsByCode((prev) => ({ ...prev, [code]: mRes }));
        setNavByCode((prev) => ({ ...prev, [code]: nRes }));
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Failed to load scheme comparison data.');
        }
      } finally {
        if (!cancelled) {
          setLoadingCodes((prev) => ({ ...prev, [code]: false }));
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedSchemes, metricsByCode, navByCode]);

  const normalizedChartData = useMemo(
    () => buildNormalizedNavSeries(selectedSchemes, navByCode),
    [selectedSchemes, navByCode],
  );

  if (!isOpen) return null;

  const isAnyLoading = selectedSchemes.some((s) => loadingCodes[String(s.schemeCode)]);

  const handleAddScheme = (scheme) => {
    if (!scheme?.schemeCode) return;
    const code = String(scheme.schemeCode);
    if (selectedSchemes.some((s) => String(s.schemeCode) === code)) return;
    if (selectedSchemes.length >= 4) return;
    setSelectedSchemes((prev) => [
      ...prev,
      {
        schemeCode: scheme.schemeCode,
        schemeName: textOf(scheme.schemeName) || `Scheme #${code}`,
        amc: textOf(scheme.amc),
        plan: textOf(scheme.plan),
        option: textOf(scheme.option),
      },
    ]);
  };

  const handleRemoveScheme = (code) => {
    setSelectedSchemes((prev) => prev.filter((s) => String(s.schemeCode) !== String(code)));
  };

  const renderMetricRow = (label, values, formatter, bestMode = null) => {
    const bestIdx = bestMode ? getBestIndex(values, bestMode) : -1;
    return (
      <tr key={label} style={{ borderBottom: '1px solid #f1f5f9' }}>
        <td style={{ padding: '0.55rem 0.75rem', fontWeight: 600, color: '#334155', background: '#f8fafc', width: '190px' }}>
          {label}
        </td>
        {values.map((val, idx) => {
          const isBest = idx === bestIdx;
          return (
            <td
              key={idx}
              style={{
                padding: '0.55rem 0.75rem',
                fontWeight: isBest ? 700 : 500,
                color: isBest ? '#15803d' : '#0f172a',
                background: isBest ? '#f0fdf4' : '#ffffff',
              }}
            >
              {formatter(val)}
            </td>
          );
        })}
      </tr>
    );
  };

  const renderSectionHeader = (title) => (
    <tr key={`sec-${title}`}>
      <td
        colSpan={selectedSchemes.length + 1}
        style={{
          padding: '0.55rem 0.75rem',
          fontSize: '0.78rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: 'var(--primary)',
          background: '#eef2ff',
          borderTop: '1px solid #e2e8f0',
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        {title}
      </td>
    </tr>
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const metricsList = selectedSchemes.map((s) => metricsByCode[String(s.schemeCode)] || s);

  return (
    <div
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
            alignItems: 'center',
            gap: '1rem',
            background: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Scale size={20} style={{ color: 'var(--primary)' }} />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                Compare Mutual Fund Schemes ({selectedSchemes.length}/4)
              </h3>
              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                Side-by-side returns, risk ratios, peer rank, cost &amp; 1-year normalized NAV growth
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '0.25rem' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '1.1rem 1.25rem', overflowY: 'auto', flex: 1 }}>
          {/* Add Scheme Search Bar (up to 4) */}
          {selectedSchemes.length < 4 && (
            <div style={{ marginBottom: '0.75rem' }}>
              <MfSchemeSearchBar
                onSelectScheme={handleAddScheme}
                addedSchemeCodes={selectedSchemes.map((s) => s.schemeCode)}
                placeholder={`Add scheme to compare (${selectedSchemes.length}/4 selected)...`}
              />
            </div>
          )}

          {error && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', fontSize: '0.84rem', marginBottom: '0.85rem' }}>
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {selectedSchemes.length < 2 ? (
            <div style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '10px', color: '#64748b', fontSize: '0.9rem' }}>
              Select at least <strong>2 schemes</strong> above to compare side-by-side.
            </div>
          ) : (
            <>
              {/* 1-Year Normalized NAV Comparison Chart */}
              <div
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '0.9rem 1rem',
                  marginBottom: '1.15rem',
                  background: '#fafafa',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                  <div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#0f172a' }}>
                      1-Year Normalized Performance (Base = ₹100)
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                      Tracks how ₹100 invested 1 year ago grew across the selected schemes
                    </div>
                  </div>
                  {isAnyLoading && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', color: '#64748b' }}>
                      <Loader2 size={14} className="spin" /> Loading...
                    </span>
                  )}
                </div>

                {normalizedChartData.length > 1 ? (
                  <div style={{ width: '100%', height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={normalizedChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={40} />
                        <YAxis
                          domain={['auto', 'auto']}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickFormatter={(v) => `₹${v}`}
                          width={54}
                        />
                        <Tooltip
                          formatter={(value, name) => {
                            const pct = Number(value) - 100;
                            return [`₹${Number(value).toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`, name];
                          }}
                          labelFormatter={(lbl) => `Date: ${lbl}`}
                        />
                        <Legend wrapperStyle={{ fontSize: '0.76rem' }} />
                        {selectedSchemes.map((s, idx) => (
                          <Line
                            key={s.schemeCode}
                            type="monotone"
                            dataKey={`s_${s.schemeCode}`}
                            name={s.schemeName}
                            stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                            strokeWidth={2}
                            dot={false}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '0.5rem 0' }}>
                    {isAnyLoading ? 'Loading 1Y NAV series...' : 'Not enough overlapping NAV data to plot comparison.'}
                  </p>
                )}
              </div>

              {/* Side-by-Side Comparison Matrix */}
              <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', minWidth: '680px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e2e8f0', background: '#f8fafc' }}>
                      <th style={{ padding: '0.75rem', textAlign: 'left', color: '#64748b', width: '190px' }}>
                        Parameter
                      </th>
                      {selectedSchemes.map((s, idx) => (
                        <th
                          key={s.schemeCode}
                          style={{
                            padding: '0.75rem',
                            textAlign: 'left',
                            verticalAlign: 'top',
                            borderTop: `3px solid ${LINE_COLORS[idx % LINE_COLORS.length]}`,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.4rem' }}>
                            <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>
                              {s.schemeName}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveScheme(s.schemeCode)}
                              title="Remove from comparison"
                              style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '0.1rem' }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {renderSectionHeader('Overview')}
                    {renderMetricRow('AMC', metricsList.map((m) => m.amc), (v) => v || '—')}
                    {renderMetricRow('Category', metricsList.map((m) => [m.category, m.subCategory].filter(Boolean).join(' · ')), (v) => v || '—')}
                    {renderMetricRow('Plan & Option', metricsList.map((m) => [m.plan, m.option].filter(Boolean).join(' · ')), (v) => v || '—')}
                    {renderMetricRow('Rating', metricsList.map((m) => m.rating), (v) => (v != null ? `${'★'.repeat(v)}${'☆'.repeat(Math.max(0, 5 - v))}` : '—'), 'max')}
                    {renderMetricRow('Fund Size (AUM)', metricsList.map((m) => m.aum), formatAumCr, 'max')}
                    {renderMetricRow('Latest NAV', metricsList.map((m) => m.latestNav), (v) => (v != null ? `₹${Number(v).toFixed(4)}` : '—'))}
                    {renderMetricRow('Inception Date', metricsList.map((m) => m.inceptionDate), formatAge)}

                    {renderSectionHeader('Trailing Returns')}
                    {RETURN_ROWS.map((r) =>
                      renderMetricRow(
                        r.label,
                        metricsList.map((m) => m.returns?.[r.key]),
                        (v) => formatPct(v),
                        'max',
                      ),
                    )}

                    {renderSectionHeader('Risk & Benchmark')}
                    {renderMetricRow('Benchmark', metricsList.map((m) => m.risk?.benchmark), (v) => v || '—')}
                    {renderMetricRow('Alpha', metricsList.map((m) => m.risk?.alpha), (v) => formatPct(v), 'max')}
                    {renderMetricRow('Beta', metricsList.map((m) => m.risk?.beta), (v) => (v != null ? Number(v).toFixed(3) : '—'))}
                    {renderMetricRow('Sharpe Ratio', metricsList.map((m) => m.risk?.sharpe), (v) => (v != null ? Number(v).toFixed(3) : '—'), 'max')}
                    {renderMetricRow('Sortino Ratio', metricsList.map((m) => m.risk?.sortino), (v) => (v != null ? Number(v).toFixed(3) : '—'), 'max')}
                    {renderMetricRow('Volatility (Std Dev)', metricsList.map((m) => m.risk?.volatility), (v) => (v != null ? `${Number(v).toFixed(2)}%` : '—'), 'min')}
                    {renderMetricRow('Max Drawdown (3Y)', metricsList.map((m) => m.risk?.maxDrawdown3y), (v) => formatPct(v, false), 'max')}
                    {renderMetricRow('Max Drawdown (All)', metricsList.map((m) => m.risk?.maxDrawdown), (v) => formatPct(v, false), 'max')}

                    {renderSectionHeader('Category Peer Rank')}
                    {RANK_ROWS.map((rk) =>
                      renderMetricRow(
                        rk.label,
                        metricsList.map((m) => {
                          const entry = m.categoryRank?.metrics?.find((x) => x.key === rk.key);
                          return entry ? `#${entry.rank} of ${entry.of} (${entry.percentile}%ile)` : null;
                        }),
                        (v) => v || '—',
                      ),
                    )}

                    {renderSectionHeader('Cost & Taxation')}
                    {renderMetricRow('Expense Ratio (TER)', metricsList.map((m) => m.expenseRatio), (v) => (v != null ? `${v}%` : '—'), 'min')}
                    {renderMetricRow('Tax Treatment', metricsList.map((m) => m.taxation?.treatment), (v) => (v ? String(v).toUpperCase() : '—'))}
                    {renderMetricRow('STCG / LTCG Rate', metricsList.map((m) => (m.taxation ? `${m.taxation.stcgRate}% / ${m.taxation.ltcgRate}%` : null)), (v) => v || '—')}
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

export default MfSchemeCompareModal;
