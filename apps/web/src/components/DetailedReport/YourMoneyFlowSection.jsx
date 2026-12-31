import React, { useMemo, useRef, useEffect, useState } from 'react';
import {
    ArrowDownRight,
    Calendar,
    Info,
    TrendingUp,
    Wallet,
    ArrowRight,
    Lightbulb,
    AlertTriangle,
    CheckCircle2,
} from 'lucide-react';
import { useFinancialPlan } from '../../contexts/FinancialPlanContext';
import { formatCurrency } from '../CashFlowModule/CashFlowLogic';
import { resolveEmploymentType } from '../DetailedFlow/employmentTypeSync';
import {
    buildYourMoneyFlowReport,
    computeMoneyFlowInsights,
    computeYtdTotal,
    getDisplayValues,
    getViewColumns,
    VIEW_MODES,
} from './moneyFlowLedgerLogic';
import LifeJourneySection from './LifeJourneySection';
import YourMoneyFlowVisuals from './YourMoneyFlowVisuals';
import InvestSurplusReportContent from './InvestSurplusReportContent';
import ReportAnimatedCounter from './ReportAnimatedCounter';

const TAX_ADJUSTMENT_NOTE =
    "Your previous year's tax return is assumed to be filed this year. Any tax adjustment will be applied from the next assessment year.";

const VIEW_OPTIONS = [
    { id: 'summary', label: 'Summary' },
    { id: VIEW_MODES.MONTHLY, label: 'Monthly' },
    { id: VIEW_MODES.QUARTERLY, label: 'Quarterly' },
];

const formatCell = (value) => {
    if (value === null || value === undefined) return '';
    return formatCurrency(Math.round(value));
};

const KpiPill = ({ label, value, tone = 'primary', icon: Icon, animate = false }) => (
    <div className="ymf-kpi-pill">
        {Icon && <Icon size={20} style={{ opacity: 0.85 }} />}
        <div>
            <span className="ymf-kpi-label">{label}</span>
            <strong className={`ymf-kpi-value ymf-tone-${tone}`}>
                {animate ? <ReportAnimatedCounter value={value} /> : formatCell(value)}
            </strong>
        </div>
    </div>
);

const InsightIcon = ({ tone }) => {
    if (tone === 'warning') return <AlertTriangle size={16} className="ymf-insight-icon ymf-insight-warning" />;
    if (tone === 'positive') return <CheckCircle2 size={16} className="ymf-insight-icon ymf-insight-positive" />;
    if (tone === 'accent') return <ArrowRight size={16} className="ymf-insight-icon ymf-insight-accent" />;
    return <Lightbulb size={16} className="ymf-insight-icon" />;
};

const YourMoneyFlowSection = ({ isB2B = false }) => {
    const [activeSectionTab, setActiveSectionTab] = useState('money_flow');
    const [viewMode, setViewMode] = useState('summary');
    const [summaryPeriod, setSummaryPeriod] = useState('now'); // 'now' | 'ytd' | 'full'

    const {
        currentYearLedger,
        planStartMonth,
        familyMembers,
        income,
        expenseCategories,
        hasSpouseIncome,
        journeyProjections,
    } = useFinancialPlan();

    const report = useMemo(
        () => buildYourMoneyFlowReport({
            currentYearLedger,
            planStartMonth,
            familyMembers,
            income,
            expenseCategories,
            hasSpouseIncome,
            resolveEmploymentType,
            journeyProjections,
        }),
        [
            currentYearLedger,
            planStartMonth,
            familyMembers,
            income,
            expenseCategories,
            hasSpouseIncome,
            journeyProjections,
        ],
    );

    const { meta, baseline, ledger } = report;
    const insights = useMemo(() => computeMoneyFlowInsights(report), [report]);

    const currentUnallocated = meta.currentMonth >= meta.planStartMonth
        ? (ledger.unallocatedSurplus[meta.currentMonth] || 0)
        : 0;
    const totalOutflow = baseline.monthlyHousehold
        + baseline.monthlyEmi
        + baseline.monthlyInsurance
        + baseline.monthlySavings;

    const ytdStartLabel = meta.planStartMonth > 0
        ? meta.planStartMonthLabel.slice(0, 3)
        : 'Jan';
    const ytdEndLabel = meta.currentMonthLabel.slice(0, 3);

    const summarySnapshot = useMemo(() => {
        const sumFull = (arr) => (arr || []).reduce((s, v) => s + (v || 0), 0);
        const pickVal = (field) => {
            const arr = ledger[field] || [];
            if (summaryPeriod === 'now') return arr[meta.currentMonth] || 0;
            if (summaryPeriod === 'ytd') return computeYtdTotal(arr, meta.planStartMonth, meta.currentMonth);
            return sumFull(arr);
        };

        const netIncome = pickVal('income');
        const taxAdj = pickVal('taxAdjustment');
        const adjustedIncome = pickVal('adjustedIncome');
        const household = pickVal('household');
        const emi = pickVal('emi');
        const insurance = pickVal('insurance');
        const savings = pickVal('savings');
        const freeCashFlow = pickVal('unallocatedSurplus');

        return {
            netIncome,
            taxAdj,
            adjustedIncome,
            household,
            emi,
            insurance,
            livingOutflows: household + emi + insurance,
            savings,
            freeCashFlow,
        };
    }, [ledger, summaryPeriod, meta.currentMonth, meta.planStartMonth]);

    const verticalRows = useMemo(() => {
        if (viewMode === 'summary') return [];
        const cols = getViewColumns(viewMode, meta.currentMonth);
        const incomeVals = getDisplayValues(ledger.income, viewMode, meta.planStartMonth);
        const taxVals = getDisplayValues(ledger.taxAdjustment, viewMode, meta.planStartMonth);
        const adjIncomeVals = getDisplayValues(ledger.adjustedIncome, viewMode, meta.planStartMonth);
        const hhVals = getDisplayValues(ledger.household, viewMode, meta.planStartMonth);
        const emiVals = getDisplayValues(ledger.emi, viewMode, meta.planStartMonth);
        const insVals = getDisplayValues(ledger.insurance, viewMode, meta.planStartMonth);
        const savVals = getDisplayValues(ledger.savings, viewMode, meta.planStartMonth);
        const freeVals = getDisplayValues(ledger.unallocatedSurplus, viewMode, meta.planStartMonth);

        return cols.map((col, idx) => {
            const i = viewMode === VIEW_MODES.MONTHLY ? col.idx : idx;
            const outflows = (hhVals[i] || 0) + (emiVals[i] || 0) + (insVals[i] || 0);
            return {
                label: col.label,
                isCurrent: col.isCurrent,
                isStart: viewMode === VIEW_MODES.MONTHLY && col.idx === meta.planStartMonth,
                netIncome: incomeVals[i] || 0,
                taxAdjustment: taxVals[i] || 0,
                adjustedIncome: adjIncomeVals[i] || 0,
                outflows,
                savings: savVals[i] || 0,
                freeCashFlow: freeVals[i] || 0,
            };
        });
    }, [viewMode, ledger, meta.currentMonth, meta.planStartMonth]);

    const hasNonZeroTax = useMemo(
        () => (ledger.taxAdjustment || []).some((v) => Math.round(v || 0) !== 0),
        [ledger.taxAdjustment],
    );

    const ytdTotalsRow = useMemo(() => ({
        adjustedIncome: computeYtdTotal(ledger.adjustedIncome, meta.planStartMonth, meta.currentMonth),
        taxAdjustment: computeYtdTotal(ledger.taxAdjustment, meta.planStartMonth, meta.currentMonth),
        outflows: computeYtdTotal(ledger.household, meta.planStartMonth, meta.currentMonth)
            + computeYtdTotal(ledger.emi, meta.planStartMonth, meta.currentMonth)
            + computeYtdTotal(ledger.insurance, meta.planStartMonth, meta.currentMonth),
        savings: computeYtdTotal(ledger.savings, meta.planStartMonth, meta.currentMonth),
        freeCashFlow: computeYtdTotal(ledger.unallocatedSurplus, meta.planStartMonth, meta.currentMonth),
    }), [ledger, meta.planStartMonth, meta.currentMonth]);

    const fullYearTotalsRow = useMemo(() => {
        const sumAll = (arr) => (arr || []).reduce((s, v) => s + (v || 0), 0);
        return {
            adjustedIncome: sumAll(ledger.adjustedIncome),
            taxAdjustment: sumAll(ledger.taxAdjustment),
            outflows: sumAll(ledger.household) + sumAll(ledger.emi) + sumAll(ledger.insurance),
            savings: sumAll(ledger.savings),
            freeCashFlow: sumAll(ledger.unallocatedSurplus),
        };
    }, [ledger]);

    const handleInsightClick = (target) => {
        if (!target) return;
        const elem = document.querySelector(target);
        if (elem) {
            elem.scrollIntoView({ behavior: 'smooth' });
        }
    };

    return (
        <div className="ymf-section">
            <div className="ymf-section-tabs" role="tablist" aria-label="Money Flow Report Sections">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeSectionTab === 'money_flow'}
                    className={`ymf-section-tab-btn ${activeSectionTab === 'money_flow' ? 'active' : ''}`}
                    onClick={() => setActiveSectionTab('money_flow')}
                >
                    <span className="ymf-section-tab-title">Your Money Flow</span>
                    <span className="ymf-section-tab-desc">
                        How your money supports your family&apos;s life throughout this year
                    </span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeSectionTab === 'life_journey'}
                    className={`ymf-section-tab-btn ${activeSectionTab === 'life_journey' ? 'active' : ''}`}
                    onClick={() => setActiveSectionTab('life_journey')}
                >
                    <span className="ymf-section-tab-title">Life Journey</span>
                    <span className="ymf-section-tab-desc">
                        Long-term yearly cash flow &amp; goal milestones till retirement
                    </span>
                </button>
            </div>

            {activeSectionTab === 'money_flow' && (
                <div key="money_flow" role="tabpanel" className="ymf-tab-panel">
                    <div className="ymf-hero card">
                <div className="ymf-hero-top">
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.75rem' }}>Your Money Flow</h2>
                        <p style={{ margin: '0.5rem 0 0', color: 'var(--text-muted)', lineHeight: 1.55 }}>
                            Let&apos;s understand how money supports your family&apos;s life throughout this year.
                        </p>
                    </div>
                </div>

                <div className="ymf-kpi-grid">
                    <KpiPill label="Monthly Net Income" value={baseline.monthlyNetIncome} icon={TrendingUp} animate />
                    <KpiPill label="Total Outflow" value={totalOutflow} tone="danger" icon={Wallet} />
                    <KpiPill label="Free Cash Flow (Now)" value={currentUnallocated} tone="accent" icon={ArrowDownRight} animate />
                </div>
            </div>

            <YourMoneyFlowVisuals ledger={ledger} meta={meta} baseline={baseline} />

            <div className="ymf-table-card card">
                <div className="ymf-table-header">
                    <div className="ymf-table-header-row">
                        <div>
                            <h3 style={{ margin: 0 }}>Current Year Tracking Ledger</h3>
                            <p className="ymf-legend">
                                Simple breakdown of how your income supports living costs, savings, and free cash flow.
                            </p>
                        </div>
                        <div className="ymf-view-toggle" role="group" aria-label="Ledger view">
                            {VIEW_OPTIONS.map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    className={`ymf-view-btn ${viewMode === opt.id ? 'active' : ''}`}
                                    onClick={() => setViewMode(opt.id)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {viewMode === 'summary' ? (
                    <div className="ymf-lite-summary">
                        <div className="ymf-period-pills" role="group" aria-label="Summary period">
                            {[
                                { id: 'now', label: `This Month (${meta.currentMonthLabel.slice(0, 3)})` },
                                { id: 'ytd', label: `YTD (${ytdStartLabel}–${ytdEndLabel})` },
                                { id: 'full', label: `Full Year (${meta.calendarYear})` },
                            ].map((p) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    className={`ymf-period-pill ${summaryPeriod === p.id ? 'active' : ''}`}
                                    onClick={() => setSummaryPeriod(p.id)}
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>

                        <div className="ymf-equation-grid">
                            <div className="ymf-eq-card ymf-eq-income">
                                <span className="ymf-eq-sign">(+)</span>
                                <span className="ymf-eq-label">Net Income</span>
                                <strong className="ymf-eq-value">{formatCell(summarySnapshot.adjustedIncome)}</strong>
                                {summarySnapshot.taxAdj !== 0 && (
                                    <span className="ymf-eq-note">
                                        Includes {formatCell(summarySnapshot.taxAdj)} tax adjustment
                                    </span>
                                )}
                            </div>

                            <div className="ymf-eq-card ymf-eq-outflow">
                                <span className="ymf-eq-sign">(−)</span>
                                <span className="ymf-eq-label">Living &amp; Fixed Outflows</span>
                                <strong className="ymf-eq-value">{formatCell(summarySnapshot.livingOutflows)}</strong>
                                <div className="ymf-eq-sublist">
                                    <span>Household: {formatCell(summarySnapshot.household)}</span>
                                    <span>EMIs: {formatCell(summarySnapshot.emi)}</span>
                                    <span>Insurance: {formatCell(summarySnapshot.insurance)}</span>
                                </div>
                            </div>

                            <div className="ymf-eq-card ymf-eq-savings">
                                <span className="ymf-eq-sign">(−)</span>
                                <span className="ymf-eq-label">Savings &amp; Investments</span>
                                <strong className="ymf-eq-value">{formatCell(summarySnapshot.savings)}</strong>
                            </div>

                            <div className={`ymf-eq-card ymf-eq-result ${summarySnapshot.freeCashFlow < 0 ? 'negative' : ''}`}>
                                <span className="ymf-eq-sign">(=)</span>
                                <span className="ymf-eq-label">Free Cash Flow</span>
                                <strong className="ymf-eq-value">{formatCell(summarySnapshot.freeCashFlow)}</strong>
                                <span className="ymf-eq-note">Unallocated surplus</span>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="ymf-vertical-table-wrap">
                        <table className="ymf-vertical-table">
                            <thead>
                                <tr>
                                    <th>Period</th>
                                    <th className="ymf-num-col">Net Income</th>
                                    {hasNonZeroTax && <th className="ymf-num-col">Tax Adj.</th>}
                                    <th className="ymf-num-col">Outflows</th>
                                    <th className="ymf-num-col">Savings</th>
                                    <th className="ymf-num-col">Free Cash Flow</th>
                                </tr>
                            </thead>
                            <tbody>
                                {verticalRows.map((r) => (
                                    <tr key={r.label} className={r.isCurrent ? 'ymf-vrow-now' : ''}>
                                        <td>
                                            <span className="ymf-period-name">{r.label}</span>
                                            {r.isCurrent && (
                                                <span className="ymf-now-badge">
                                                    <Calendar size={10} /> Current
                                                </span>
                                            )}
                                            {r.isStart && !r.isCurrent && (
                                                <span className="ymf-start-badge">Start</span>
                                            )}
                                        </td>
                                        <td className="ymf-num-col">{formatCell(r.adjustedIncome)}</td>
                                        {hasNonZeroTax && (
                                            <td className={`ymf-num-col ${r.taxAdjustment < 0 ? 'ymf-cell-negative' : r.taxAdjustment > 0 ? 'ymf-cell-positive' : ''}`}>
                                                {formatCell(r.taxAdjustment)}
                                            </td>
                                        )}
                                        <td className="ymf-num-col">{formatCell(r.outflows)}</td>
                                        <td className="ymf-num-col">{formatCell(r.savings)}</td>
                                        <td className={`ymf-num-col ymf-vcell-result ${r.freeCashFlow < 0 ? 'ymf-cell-result-negative' : ''}`}>
                                            {formatCell(r.freeCashFlow)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="ymf-vrow-total">
                                    <td>YTD ({ytdStartLabel}–{ytdEndLabel})</td>
                                    <td className="ymf-num-col">{formatCell(ytdTotalsRow.adjustedIncome)}</td>
                                    {hasNonZeroTax && <td className="ymf-num-col">{formatCell(ytdTotalsRow.taxAdjustment)}</td>}
                                    <td className="ymf-num-col">{formatCell(ytdTotalsRow.outflows)}</td>
                                    <td className="ymf-num-col">{formatCell(ytdTotalsRow.savings)}</td>
                                    <td className={`ymf-num-col ymf-vcell-result ${ytdTotalsRow.freeCashFlow < 0 ? 'ymf-cell-result-negative' : ''}`}>
                                        {formatCell(ytdTotalsRow.freeCashFlow)}
                                    </td>
                                </tr>
                                <tr className="ymf-vrow-total">
                                    <td>Full Year ({meta.calendarYear})</td>
                                    <td className="ymf-num-col">{formatCell(fullYearTotalsRow.adjustedIncome)}</td>
                                    {hasNonZeroTax && <td className="ymf-num-col">{formatCell(fullYearTotalsRow.taxAdjustment)}</td>}
                                    <td className="ymf-num-col">{formatCell(fullYearTotalsRow.outflows)}</td>
                                    <td className="ymf-num-col">{formatCell(fullYearTotalsRow.savings)}</td>
                                    <td className={`ymf-num-col ymf-vcell-result ${fullYearTotalsRow.freeCashFlow < 0 ? 'ymf-cell-result-negative' : ''}`}>
                                        {formatCell(fullYearTotalsRow.freeCashFlow)}
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                )}
            </div>

                    <div className="card ymf-note-card">
                        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                            <Info size={18} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: '2px' }} />
                            <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.6 }}>
                                <strong>Tax adjustment:</strong> {TAX_ADJUSTMENT_NOTE}
                            </p>
                        </div>
                    </div>

                    <InvestSurplusReportContent isB2B={isB2B} />
                </div>
            )}

            {activeSectionTab === 'life_journey' && (
                <div key="life_journey" role="tabpanel" className="ymf-tab-panel">
                    <LifeJourneySection />
                </div>
            )}

            <style>{`
                .ymf-section { display: flex; flex-direction: column; gap: 1.5rem; padding: 0 1rem; }
                .ymf-section-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.85rem; }
                .ymf-section-tab-btn {
                    display: flex; flex-direction: column; gap: 0.25rem;
                    padding: 1rem 1.2rem; border-radius: 12px;
                    border: 1.5px solid var(--border); background: #f8fafc;
                    text-align: left; cursor: pointer;
                    transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease, transform 0.15s ease;
                }
                .ymf-section-tab-btn:hover { border-color: #cbd5e1; background: #ffffff; transform: translateY(-1px); }
                .ymf-section-tab-btn.active {
                    border-color: var(--primary, #2563eb);
                    background: #ffffff;
                    box-shadow: 0 8px 24px rgba(37, 99, 235, 0.12);
                }
                .ymf-section-tab-title { font-size: 0.95rem; font-weight: 700; color: var(--text-main); }
                .ymf-section-tab-desc { font-size: 0.8rem; color: var(--text-muted); line-height: 1.4; }
                .ymf-tab-panel { display: flex; flex-direction: column; gap: 1.5rem; }
                @media (max-width: 640px) {
                    .ymf-section-tabs { grid-template-columns: 1fr; }
                }
                .ymf-hero { padding: 1.5rem; background: linear-gradient(135deg, rgba(37,99,235,0.06), rgba(16,185,129,0.04)); }
                .ymf-hero-top { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
                .ymf-badges { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
                .ymf-badge { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.65rem; border-radius: 6px; font-size: 0.8rem; font-weight: 600; }
                .ymf-badge-plan { background: var(--primary); color: white; }
                .ymf-badge-now { background: rgba(16,185,129,0.15); color: #059669; }
                .ymf-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; }
                .ymf-kpi-pill { display: flex; gap: 0.75rem; align-items: center; padding: 1rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px; }
                .ymf-invest-card { cursor: pointer; text-align: left; width: 100%; transition: border-color 0.2s, box-shadow 0.2s; }
                .ymf-invest-card:hover { border-color: var(--primary); box-shadow: 0 4px 12px rgba(37,99,235,0.12); }
                .ymf-kpi-label { display: block; font-size: 0.78rem; color: var(--text-muted); margin-bottom: 0.2rem; }
                .ymf-kpi-value { font-size: 1.15rem; }
                .ymf-invest-label { font-size: 1rem; color: var(--primary); }
                .ymf-tone-primary { color: var(--primary); }
                .ymf-tone-danger { color: #ef4444; }
                .ymf-tone-accent { color: var(--accent, #7c3aed); }

                .ymf-table-card { padding: 1.25rem; }
                .ymf-table-header { margin-bottom: 1rem; }
                .ymf-table-header-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
                .ymf-legend { margin: 0.35rem 0 0; color: var(--text-muted); font-size: 0.85rem; display: flex; gap: 1rem; flex-wrap: wrap; }
                .ymf-legend-item { display: inline-flex; align-items: center; gap: 0.25rem; }
                .ymf-sign { color: var(--text-muted); font-weight: 600; font-size: 0.78rem; margin-right: 0.35rem; flex-shrink: 0; }

                .ymf-view-toggle { display: flex; gap: 0; background: var(--bg-main); padding: 4px; border-radius: 8px; border: 1px solid var(--border); flex-shrink: 0; }
                .ymf-view-btn { padding: 0.45rem 0.85rem; border: none; border-radius: 6px; background: transparent; color: var(--text-muted); font-weight: 600; font-size: 0.82rem; cursor: pointer; transition: all 0.15s; }
                .ymf-view-btn.active { background: var(--primary); color: white; }
                .ymf-view-btn:hover:not(.active) { color: var(--text-main); }

                .ymf-table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid var(--border); border-radius: 8px; }
                .ymf-table { width: 100%; min-width: 960px; border-collapse: separate; border-spacing: 0; font-size: 0.82rem; }
                .ymf-table th, .ymf-table td { padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); text-align: right; white-space: nowrap; }
                .ymf-table thead th { background: var(--bg-main); font-weight: 600; position: sticky; top: 0; z-index: 3; }

                .ymf-sticky-col { position: sticky; left: 0; z-index: 2; text-align: left !important; box-shadow: 1px 0 0 var(--border); background: var(--bg-card); min-width: 220px; }
                .ymf-table thead .ymf-sticky-col { z-index: 4; background: var(--bg-main); }
                .ymf-th-label { min-width: 240px; }

                .ymf-group-row td { padding: 0.45rem 0.5rem; border-bottom: 1px solid var(--border); }
                .ymf-group-label { font-size: 0.72rem; font-weight: 700; letter-spacing: 0.06em; color: var(--text-muted); text-transform: uppercase; background: rgba(0,0,0,0.02) !important; }
                .ymf-group-spacer { background: rgba(0,0,0,0.02); }

                .ymf-row-label { font-weight: 500; color: var(--text-main); display: flex; align-items: center; padding-left: 0.75rem !important; }
                .ymf-row-subtotal .ymf-row-label { font-weight: 700; }
                .ymf-row-result .ymf-row-label { font-weight: 700; }
                .ymf-row-subtotal { background: rgba(37,99,235,0.04); }
                .ymf-row-subtotal .ymf-sticky-col { background: linear-gradient(rgba(37,99,235,0.04), rgba(37,99,235,0.04)), var(--bg-card, #ffffff) !important; }
                .ymf-row-result { background: rgba(16,185,129,0.06); }
                .ymf-row-result .ymf-sticky-col { background: linear-gradient(rgba(16,185,129,0.06), rgba(16,185,129,0.06)), var(--bg-card, #ffffff) !important; }
                .ymf-row-result .ymf-cell { font-weight: 700; }

                .ymf-col-label { display: block; }
                .ymf-now-badge { display: inline-flex; align-items: center; gap: 0.2rem; margin-top: 0.15rem; padding: 0.1rem 0.4rem; border-radius: 4px; font-size: 0.65rem; font-weight: 700; background: var(--primary); color: white; text-transform: uppercase; letter-spacing: 0.03em; }
                .ymf-start-badge { display: inline-block; margin-top: 0.15rem; padding: 0.1rem 0.4rem; border-radius: 4px; font-size: 0.65rem; font-weight: 600; background: rgba(16,185,129,0.15); color: #059669; }
                .ymf-ytd-sub { display: block; font-size: 0.65rem; font-weight: 500; color: var(--text-muted); margin-top: 0.1rem; }
                .ymf-col-ytd { background: rgba(0,0,0,0.03); border-left: 2px solid var(--border); font-weight: 600; }
                .ymf-cell-ytd { background: rgba(0,0,0,0.02); border-left: 2px solid var(--border); font-weight: 600; }

                .ymf-col-now, .ymf-cell-now { background: rgba(37,99,235,0.1) !important; box-shadow: inset 2px 0 0 var(--primary), inset -2px 0 0 var(--primary); }
                .ymf-col-plan-start:not(.ymf-col-now), .ymf-cell-plan-start { box-shadow: inset 0 -2px 0 rgba(16,185,129,0.55); }

                .ymf-cell-negative { color: #ef4444; }
                .ymf-cell-positive { color: #059669; }
                .ymf-cell-result-negative { color: #ef4444 !important; }

                .ymf-note-card { padding: 1.25rem; background: rgba(37,99,235,0.04); border-left: 4px solid var(--primary); }
                .ymf-insights-card { padding: 1.25rem; }
                .ymf-insights-title { margin: 0 0 0.85rem; font-size: 1rem; display: flex; align-items: center; gap: 0.5rem; color: var(--text-main); }
                .ymf-insights-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.65rem; }
                .ymf-insight { display: flex; align-items: flex-start; gap: 0.6rem; font-size: 0.9rem; line-height: 1.5; color: var(--text-main); }
                .ymf-insight-icon { flex-shrink: 0; margin-top: 2px; color: var(--text-muted); }
                .ymf-insight-warning .ymf-insight-icon { color: #d97706; }
                .ymf-insight-positive .ymf-insight-icon { color: #059669; }
                .ymf-insight-accent .ymf-insight-icon { color: var(--primary); }
                .ymf-insight-accent { color: var(--primary); font-weight: 500; }
                .ymf-insight-action-btn {
                    display: inline-flex; align-items: center; gap: 0.4rem;
                    background: transparent; border: none; padding: 0;
                    color: var(--primary); font-size: inherit; font-weight: 600;
                    cursor: pointer; text-decoration: underline; text-underline-offset: 3px;
                }
                .ymf-insight-action-btn:hover { color: var(--accent, #7c3aed); }

                .dr-reveal { opacity: 0; transform: translateY(24px); transition: opacity 0.65s cubic-bezier(0.16,1,0.3,1), transform 0.65s cubic-bezier(0.16,1,0.3,1); }
                .dr-reveal.dr-visible { opacity: 1; transform: translateY(0); }
                .dr-chart-title { margin: 0 0 0.35rem; font-size: 1rem; font-weight: 700; display: flex; align-items: center; gap: 0.45rem; color: var(--text-main); }
                .dr-chart-sub { margin: 0 0 1rem; font-size: 0.85rem; color: var(--text-muted); line-height: 1.5; }
                .dr-chart-wrap { width: 100%; min-height: 200px; }
                .dr-chart-wrap-sm { min-height: 240px; }
                /* Scope under .ymf-section so keep-alive sibling report styles cannot override tooltip colors */
                .ymf-section .dr-chart-tooltip { background: var(--text-main); color: #fff; padding: 0.55rem 0.85rem; border-radius: 8px; font-size: 0.82rem; line-height: 1.5; }
                .ymf-section .dr-chart-tooltip-label { font-weight: 700; margin-bottom: 0.25rem; }
                .dr-chart-legend { display: flex; flex-wrap: wrap; gap: 1rem; margin-top: 0.75rem; font-size: 0.78rem; color: var(--text-muted); }
                .dr-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 0.35rem; vertical-align: middle; }
                .dr-dot-income { background: #2563EB; }
                .dr-dot-outflow { background: #EF4444; }
                .dr-dot-surplus { background: #7C3AED; }
                .dr-animated-counter { font-size: inherit; }
                .ymf-visuals { display: flex; flex-direction: column; gap: 1.25rem; }
                .ymf-visual-card { padding: 1.25rem; }
                .ymf-visual-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1.25rem; }
                .ymf-section-divider { padding: 0.5rem 1rem; margin-top: 1rem; }
                .ymf-section-divider-line { display: block; height: 1px; background: linear-gradient(90deg, transparent, var(--border), transparent); }
                .dr-donut-wrap { position: relative; max-width: 220px; margin: 0 auto; }
                .dr-donut-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; }
                .dr-donut-center strong { font-size: 1.75rem; color: var(--primary); line-height: 1; }
                .dr-donut-center span { font-size: 0.78rem; color: var(--text-muted); margin-top: 0.2rem; }
                .ymf-mobile-toggle-btn { display: none; gap: 0; background: var(--bg-main); padding: 4px; border-radius: 8px; border: 1px solid var(--border); flex-shrink: 0; }
                .ymf-mobile-card-grid { display: flex; flex-direction: column; gap: 1rem; margin-top: 0.5rem; }
                .ymf-mob-group-card { border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: var(--bg-card); }
                .ymf-mob-group-header { padding: 0.5rem 0.85rem; font-size: 0.75rem; font-weight: 700; color: var(--text-muted); letter-spacing: 0.05em; background: rgba(0,0,0,0.03); border-bottom: 1px solid var(--border); }
                .ymf-mob-group-body { display: flex; flex-direction: column; }
                .ymf-mob-ledger-row { display: flex; flex-direction: column; padding: 0.65rem 0.85rem; border-bottom: 1px solid var(--border); gap: 0.35rem; }
                .ymf-mob-ledger-row:last-child { border-bottom: none; }
                .ymf-mob-subtotal { background: rgba(37,99,235,0.04); }
                .ymf-mob-result { background: rgba(16,185,129,0.06); }
                .ymf-mob-row-title { font-size: 0.88rem; font-weight: 600; color: var(--text-main); }
                .ymf-mob-row-metrics { display: flex; justify-content: space-between; gap: 1rem; font-size: 0.82rem; }
                .ymf-mob-metric-lbl { display: block; font-size: 0.7rem; color: var(--text-muted); }

                .ymf-lite-summary { display: flex; flex-direction: column; gap: 1rem; margin-top: 0.75rem; }
                .ymf-period-pills { display: flex; flex-wrap: wrap; gap: 0.5rem; }
                .ymf-period-pill { padding: 0.4rem 0.85rem; border-radius: 999px; border: 1px solid var(--border); background: #f8fafc; color: var(--text-muted); font-size: 0.82rem; font-weight: 600; cursor: pointer; transition: all 0.15s ease; }
                .ymf-period-pill.active { background: var(--primary, #2563eb); color: #fff; border-color: var(--primary, #2563eb); }
                .ymf-equation-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem; }
                .ymf-eq-card { display: flex; flex-direction: column; gap: 0.3rem; padding: 1rem; border-radius: 12px; border: 1px solid var(--border); background: #f8fafc; }
                .ymf-eq-sign { font-size: 0.74rem; font-weight: 700; color: var(--text-muted); }
                .ymf-eq-label { font-size: 0.84rem; font-weight: 600; color: var(--text-muted); }
                .ymf-eq-value { font-size: 1.25rem; font-weight: 800; color: var(--text-main); }
                .ymf-eq-note { font-size: 0.76rem; color: var(--text-muted); }
                .ymf-eq-sublist { display: flex; flex-direction: column; gap: 0.2rem; margin-top: 0.25rem; font-size: 0.76rem; color: var(--text-muted); }
                .ymf-eq-result { background: rgba(16, 185, 129, 0.08); border-color: rgba(16, 185, 129, 0.35); }
                .ymf-eq-result .ymf-eq-value { color: #059669; }
                .ymf-eq-result.negative { background: rgba(239, 68, 68, 0.08); border-color: rgba(239, 68, 68, 0.35); }
                .ymf-eq-result.negative .ymf-eq-value { color: #dc2626; }

                .ymf-vertical-table-wrap { overflow-x: auto; margin-top: 0.75rem; }
                .ymf-vertical-table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
                .ymf-vertical-table th, .ymf-vertical-table td { padding: 0.65rem 0.75rem; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
                .ymf-vertical-table th { font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); background: #f8fafc; }
                .ymf-vertical-table th.ymf-num-col, .ymf-vertical-table td.ymf-num-col { text-align: right; font-variant-numeric: tabular-nums; }
                .ymf-period-name { font-weight: 600; color: var(--text-main); margin-right: 0.45rem; }
                .ymf-vrow-now { background: rgba(37, 99, 235, 0.06); }
                .ymf-vrow-total td { font-weight: 700; background: #f8fafc; border-top: 2px solid var(--border); }
                .ymf-vcell-result { font-weight: 700; color: #059669; }

                @media (max-width: 640px) {
                    .ymf-mobile-toggle-btn { display: flex; }
                    .ymf-hide-mobile-card { display: none; }
                    .ymf-sticky-col, .ymf-th-label { min-width: 140px; max-width: 140px; }
                }
            `}</style>
        </div>
    );
};

export default YourMoneyFlowSection;
