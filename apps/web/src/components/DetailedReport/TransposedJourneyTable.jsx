import React, { useState, useMemo } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatCurrency } from '../CashFlowModule/CashFlowLogic';
import { getGoalIcon } from '../DetailedFlow/goalIcons';

const formatCell = (value) => {
    if (value === null || value === undefined) return '';
    return formatCurrency(Math.round(value));
};

const GoalIcons = ({ goals, size = 15 }) => {
    if (!goals?.length) return <span className="lj-no-goal">—</span>;
    const visible = goals.slice(0, 3);
    const overflow = goals.length - visible.length;

    return (
        <div className="lj-goal-icons">
            {visible.map((goal) => {
                const Icon = getGoalIcon(goal);
                const title = `${goal.name}${goal.futureCost ? ` — ${formatCurrency(goal.futureCost)}` : ''}`;
                return (
                    <span key={goal.id} className="lj-goal-icon" title={title}>
                        <Icon size={size} />
                    </span>
                );
            })}
            {overflow > 0 && (
                <span className="lj-goal-overflow" title={goals.slice(3).map((g) => g.name).join(', ')}>
                    +{overflow}
                </span>
            )}
        </div>
    );
};

const TransposedJourneyTable = ({ projections, goalsByYear, hasGoals }) => {
    const [showAllYears, setShowAllYears] = useState(false);
    const [expandedYear, setExpandedYear] = useState(null);

    const hasNonZeroTax = useMemo(
        () => (projections || []).some((p) => Math.round(p.approxTax || 0) !== 0),
        [projections],
    );

    const visibleRows = useMemo(() => {
        if (!projections?.length) return [];
        if (showAllYears || projections.length <= 6) return projections;

        const firstYear = projections[0].year;
        const lastYear = projections[projections.length - 1].year;
        return projections.filter((p) => {
            const offset = p.year - firstYear;
            const isGoalYear = Boolean(goalsByYear?.[p.year]?.length);
            return p.year === firstYear
                || p.year === lastYear
                || isGoalYear
                || offset === 5
                || offset % 10 === 0;
        });
    }, [projections, showAllYears, goalsByYear]);

    if (!projections?.length) {
        return (
            <div className="lj-empty-table card">
                <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                    No future-year projections available. Check your profile and retirement age.
                </p>
            </div>
        );
    }

    return (
        <div className="lj-lite-wrap card">
            <div className="lj-lite-toolbar">
                <div className="lj-lite-filter-pills" role="group" aria-label="Year filter">
                    <button
                        type="button"
                        className={`lj-filter-btn ${!showAllYears ? 'active' : ''}`}
                        onClick={() => setShowAllYears(false)}
                    >
                        Milestone Years
                    </button>
                    <button
                        type="button"
                        className={`lj-filter-btn ${showAllYears ? 'active' : ''}`}
                        onClick={() => setShowAllYears(true)}
                    >
                        All Years ({projections.length})
                    </button>
                </div>
                <span className="lj-lite-hint">Click any year to view outflow &amp; savings breakdown</span>
            </div>

            <div className="lj-vertical-wrap">
                <table className="lj-vertical-table">
                    <thead>
                        <tr>
                            <th>Year (Age)</th>
                            <th className="lj-num">Net Inflow</th>
                            {hasNonZeroTax && <th className="lj-num">Tax Adj.</th>}
                            <th className="lj-num">Total Outflow</th>
                            <th className="lj-num">Savings &amp; Inv.</th>
                            <th className="lj-num">Investible Surplus</th>
                            {hasGoals && <th>Goals</th>}
                            <th className="lj-num">Details</th>
                        </tr>
                    </thead>
                    <tbody>
                        {visibleRows.map((row) => {
                            const isExpanded = expandedYear === row.year;
                            const yearGoals = goalsByYear?.[row.year] || [];
                            const colCount = 6 + (hasNonZeroTax ? 1 : 0) + (hasGoals ? 1 : 0);

                            return (
                                <React.Fragment key={row.year}>
                                    <tr
                                        className={`lj-vrow ${isExpanded ? 'lj-vrow--expanded' : ''}`}
                                        onClick={() => setExpandedYear(isExpanded ? null : row.year)}
                                    >
                                        <td>
                                            <strong>{row.year}</strong>
                                            {row.age !== undefined && (
                                                <span className="lj-age-tag">Age {row.age}</span>
                                            )}
                                        </td>
                                        <td className="lj-num">{formatCell(row.netInflowAfterTax)}</td>
                                        {hasNonZeroTax && (
                                            <td className={`lj-num ${row.approxTax < 0 ? 'lj-cell-tax-refund' : row.approxTax > 0 ? 'lj-cell-tax-due' : ''}`}>
                                                {formatCell(row.approxTax)}
                                            </td>
                                        )}
                                        <td className="lj-num">{formatCell(row.totalOutflow)}</td>
                                        <td className="lj-num">{formatCell(row.savingsAndInvestments)}</td>
                                        <td className={`lj-num lj-surplus-cell ${row.netInvestibleSurplus < 0 ? 'negative' : 'positive'}`}>
                                            {formatCell(row.netInvestibleSurplus)}
                                        </td>
                                        {hasGoals && (
                                            <td>
                                                <GoalIcons goals={yearGoals} size={15} />
                                            </td>
                                        )}
                                        <td className="lj-num">
                                            <button
                                                type="button"
                                                className="lj-expand-btn"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setExpandedYear(isExpanded ? null : row.year);
                                                }}
                                                aria-expanded={isExpanded}
                                            >
                                                {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                            </button>
                                        </td>
                                    </tr>

                                    {isExpanded && (
                                        <tr className="lj-detail-row">
                                            <td colSpan={colCount}>
                                                <div className="lj-detail-grid">
                                                    <div className="lj-detail-box">
                                                        <h5>Outflows Breakdown ({formatCell(row.totalOutflow)})</h5>
                                                        <div className="lj-detail-item">
                                                            <span>Household (Inflation adj.)</span>
                                                            <strong>{formatCell(row.householdOutflow)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>EMIs</span>
                                                            <strong>{formatCell(row.emiOutflow)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>Education expenses</span>
                                                            <strong>{formatCell(row.educationExpenses)}</strong>
                                                        </div>
                                                        {(row.journeyAdjustments || []).map((adj, idx) => (
                                                            <div key={idx} className="lj-detail-item lj-detail-accent">
                                                                <span>{adj.name}</span>
                                                                <strong>{formatCell(adj.amount)}</strong>
                                                            </div>
                                                        ))}
                                                    </div>

                                                    <div className="lj-detail-box">
                                                        <h5>Savings &amp; Investments ({formatCell(row.savingsAndInvestments)})</h5>
                                                        <div className="lj-detail-item">
                                                            <span>Insurance Premiums</span>
                                                            <strong>{formatCell(row.insurancePremium)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>MF-SIP</span>
                                                            <strong>{formatCell(row.savingsBreakdown?.sip)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>PPF</span>
                                                            <strong>{formatCell(row.savingsBreakdown?.ppf)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>NPS</span>
                                                            <strong>{formatCell(row.savingsBreakdown?.nps)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>RD</span>
                                                            <strong>{formatCell(row.savingsBreakdown?.rdTotal)}</strong>
                                                        </div>
                                                        <div className="lj-detail-item">
                                                            <span>Other Savings</span>
                                                            <strong>{formatCell(row.savingsBreakdown?.otherSaving)}</strong>
                                                        </div>
                                                    </div>

                                                    {yearGoals.length > 0 && (
                                                        <div className="lj-detail-box">
                                                            <h5>Life Goals in {row.year}</h5>
                                                            {yearGoals.map((g) => (
                                                                <div key={g.id} className="lj-detail-item">
                                                                    <span>{g.name}</span>
                                                                    <strong>{formatCell(g.futureCost)}</strong>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <style>{`
                .lj-lite-wrap { padding: 1.15rem; }
                .lj-lite-toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 0.9rem; }
                .lj-lite-filter-pills { display: inline-flex; gap: 4px; background: var(--bg-main, #f1f5f9); padding: 4px; border-radius: 8px; border: 1px solid var(--border); }
                .lj-filter-btn { padding: 0.4rem 0.85rem; border: none; border-radius: 6px; background: transparent; color: var(--text-muted); font-size: 0.82rem; font-weight: 600; cursor: pointer; }
                .lj-filter-btn.active { background: var(--primary, #2563eb); color: #fff; }
                .lj-lite-hint { font-size: 0.8rem; color: var(--text-muted); }

                .lj-vertical-wrap { overflow-x: auto; }
                .lj-vertical-table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
                .lj-vertical-table th, .lj-vertical-table td { padding: 0.65rem 0.75rem; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
                .lj-vertical-table th { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); background: #f8fafc; }
                .lj-vertical-table th.lj-num, .lj-vertical-table td.lj-num { text-align: right; font-variant-numeric: tabular-nums; }

                .lj-vrow { cursor: pointer; transition: background 0.15s ease; }
                .lj-vrow:hover { background: #f8fafc; }
                .lj-vrow--expanded { background: rgba(37, 99, 235, 0.05); }
                .lj-age-tag { margin-left: 0.45rem; font-size: 0.74rem; color: var(--text-muted); font-weight: 500; }
                .lj-surplus-cell { font-weight: 700; }
                .lj-surplus-cell.positive { color: #059669; }
                .lj-surplus-cell.negative { color: #dc2626; }
                .lj-no-goal { color: var(--text-muted); }
                .lj-expand-btn { border: 1px solid var(--border); background: #fff; border-radius: 6px; padding: 0.25rem 0.4rem; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; color: var(--text-muted); }

                .lj-detail-row td { background: #f8fafc; padding: 0.9rem 1rem; white-space: normal; }
                .lj-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.85rem; }
                .lj-detail-box { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 0.75rem 0.9rem; display: flex; flex-direction: column; gap: 0.35rem; }
                .lj-detail-box h5 { margin: 0 0 0.3rem; font-size: 0.8rem; font-weight: 700; color: var(--text-main); border-bottom: 1px solid var(--border); padding-bottom: 0.35rem; }
                .lj-detail-item { display: flex; justify-content: space-between; gap: 0.75rem; font-size: 0.8rem; color: var(--text-muted); }
                .lj-detail-item strong { color: var(--text-main); font-variant-numeric: tabular-nums; }
                .lj-detail-accent span, .lj-detail-accent strong { color: var(--primary, #2563eb); }
            `}</style>
        </div>
    );
};

export default TransposedJourneyTable;
