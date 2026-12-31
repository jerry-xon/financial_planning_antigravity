import React, { useMemo, useEffect, useState, useRef } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { TrendingUp, Wallet, CreditCard, PiggyBank, Shield, AlertTriangle, Landmark, Banknote, Layers, Droplets, Waves, X, ChevronRight } from 'lucide-react';
import { useFinancialPlan } from '../../contexts/FinancialPlanContext';
import { calculateCashFlow, formatCurrency } from '../CashFlowModule/CashFlowLogic';
import { calculateNetWorth } from '../AssetModule/AssetLogic';
import {
    classifyAssets,
    calculateUnallocatedSurplus,
    calculateOwnedVsFinanced,
    computeSIPProjection,
    buildAssetBreakdownData,
    buildLiabilityBreakdownData,
    buildIncomeVsLegacyDetails,
    buildIncomeBreakdownItems,
    formatCompact
} from './MoneyStoryLogic';
import { calculateProtectionData, calculateContingencyData } from './SafetyNetLogic';
import { getEmergencyFundAmount } from '../DetailedFlow/wealthDetailSync';
import { getHouseholdBreakdownTotal } from '../DetailedFlow/expenseDetailSync';
import DetailedHubCTA from '../DetailedHub/DetailedHubCTA';

/* ─────────────── Animated Counter ─────────────── */
const AnimatedCounter = ({ value, prefix = '₹', duration = 1500 }) => {
    const [display, setDisplay] = useState(0);
    const ref = useRef(null);
    const isVisible = useRef(false);
    const displayRef = useRef(0);
    const rafRef = useRef(null);
    const valueRef = useRef(value);
    const durationRef = useRef(duration);

    valueRef.current = value;
    durationRef.current = duration;

    const animateTo = (end) => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        const start = displayRef.current;
        const animDuration = durationRef.current;
        const startTime = performance.now();

        const animate = (currentTime) => {
            const elapsed = currentTime - startTime;
            const progress = Math.min(elapsed / animDuration, 1);
            const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
            const next = Math.round(start + (end - start) * eased);
            displayRef.current = next;
            setDisplay(next);
            if (progress < 1) rafRef.current = requestAnimationFrame(animate);
        };
        rafRef.current = requestAnimationFrame(animate);
    };

    useEffect(() => {
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting && !isVisible.current) {
                    isVisible.current = true;
                    animateTo(Math.abs(valueRef.current));
                }
            },
            { threshold: 0.3 }
        );
        if (ref.current) observer.observe(ref.current);
        return () => {
            observer.disconnect();
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
        };
    }, []);

    useEffect(() => {
        if (isVisible.current) {
            animateTo(Math.abs(value));
        }
    }, [value, duration]);

    const formatted = new Intl.NumberFormat('en-IN').format(display);
    return (
        <span ref={ref} className="ms-animated-counter">
            {value < 0 && '−'}{prefix}{formatted}
        </span>
    );
};

/* ─────────────── Section Reveal ─────────────── */
const RevealSection = ({ children, className = '', delay = 0 }) => {
    const [visible, setVisible] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setTimeout(() => setVisible(true), delay);
                    observer.disconnect();
                }
            },
            { threshold: 0.1 }
        );
        if (ref.current) observer.observe(ref.current);
        return () => observer.disconnect();
    }, [delay]);

    return (
        <div ref={ref} className={`ms-reveal ${visible ? 'ms-visible' : ''} ${className}`}>
            {children}
        </div>
    );
};



const getRiverItemCalculatorId = (item) => {
    if (item?.calculatorId) return item.calculatorId;
    const name = String(item?.name || '').toLowerCase();
    if (name.includes('home loan')) return 'homeLoan';
    if (name.includes('car loan')) return 'carLoan';
    if (name.includes('two wheeler')) return 'twoWheelerLoan';
    if (name.includes('personal loan')) return 'personalLoan';
    if (name.includes('education loan')) return 'educationLoan';
    if (name.includes('sip') || name.includes('mutual fund')) return 'sip';
    if (name === 'rd' || name.includes('recurring deposit')) return 'rd';
    if (name === 'fd' || name.includes('fixed deposit')) return 'fd';
    if (name === 'ppf') return 'ppf';
    if (name === 'nps') return 'nps';
    return null;
};

/* ════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ════════════════════════════════════════════════════════════ */
const MoneyStorySection = ({ isB2B = false, onOpenCalculator, subTab, onSubTabChange }) => {
    const {
        familyMembers,
        income,
        expenseCategories,
        assetCategories,
        liabilityCategories,
        contingencyFund,
        summaryLifeCover,
        hasSpouseIncome,
        policies,
        inflationRates,
        calculatorInputs,
        goals,
    } = useFinancialPlan();

    // ── Derived Calculations ──
    const cashFlowResults = useMemo(
        () => calculateCashFlow(income, expenseCategories, familyMembers, hasSpouseIncome),
        [income, expenseCategories, familyMembers, hasSpouseIncome],
    );
    const assetResults = useMemo(() => calculateNetWorth(assetCategories, liabilityCategories), [assetCategories, liabilityCategories]);

    const surplusData = useMemo(() => calculateUnallocatedSurplus(cashFlowResults), [cashFlowResults]);
    const assetClassification = useMemo(() => classifyAssets(assetCategories), [assetCategories]);
    const ownedFinanced = useMemo(() => calculateOwnedVsFinanced(assetResults.totalAssets, assetResults.totalLiabilities), [assetResults]);

    const assetBreakdown = useMemo(() => buildAssetBreakdownData(assetCategories, assetResults.totalAssets), [assetCategories, assetResults.totalAssets]);
    const liabilityBreakdown = useMemo(() => buildLiabilityBreakdownData(liabilityCategories, assetResults.totalLiabilities), [liabilityCategories, assetResults.totalLiabilities]);

    // ── SIP Projection ──
    const selfMember = familyMembers.find(m => m.relation?.toLowerCase() === 'self');
    const yearsToRetirement = useMemo(() => {
        if (!selfMember) return 20;
        const age = selfMember.age || (selfMember.dob ? Math.floor((new Date() - new Date(selfMember.dob)) / 31557600000) : 30);
        const retAge = selfMember.retirementAge || 60;
        return Math.max(1, retAge - age);
    }, [selfMember]);

    const sipProjection = useMemo(() => {
        return computeSIPProjection(Math.max(0, surplusData.unallocated), 12, yearsToRetirement);
    }, [surplusData.unallocated, yearsToRetirement]);

    const protectionData = useMemo(
        () => calculateProtectionData(
            expenseCategories,
            summaryLifeCover,
            familyMembers,
            policies,
            income,
            inflationRates,
            calculatorInputs,
            goals,
            assetCategories,
            liabilityCategories
        ),
        [
            expenseCategories,
            summaryLifeCover,
            familyMembers,
            policies,
            income,
            inflationRates,
            calculatorInputs,
            goals,
            assetCategories,
            liabilityCategories
        ]
    );

    const contingencyData = useMemo(
        () => calculateContingencyData(
            expenseCategories,
            getEmergencyFundAmount(assetCategories, contingencyFund),
            familyMembers,
        ),
        [expenseCategories, assetCategories, contingencyFund, familyMembers]
    );

    const userName = selfMember?.name?.split(' ')[0] || 'there';

    // ── Donut chart data for Income vs Legacy ──
    const incomeVsLegacyData = useMemo(() => {
        const data = [];
        if (assetClassification.incomeTotal > 0) data.push({ name: 'Income Assets', value: assetClassification.incomeTotal });
        if (assetClassification.legacyTotal > 0) data.push({ name: 'Legacy Assets', value: assetClassification.legacyTotal });
        if (data.length === 0) data.push({ name: 'No Assets', value: 1 });
        return data;
    }, [assetClassification]);

    // ── Money Flow Strip Data ──
    const flowSegments = useMemo(() => {
        if (!cashFlowResults.totalIncome) return [];
        const total = cashFlowResults.totalIncome;
        return [
            { name: 'Household Expenses', value: cashFlowResults.categorySums?.household || 0, color: '#EF4444' },
            { name: 'EMI Payments', value: cashFlowResults.categorySums?.emi || 0, color: '#F59E0B' },
            { name: 'Insurance Premium', value: cashFlowResults.categorySums?.insurance || 0, color: '#8B5CF6' },
            { name: 'Total Savings', value: cashFlowResults.totalSavings || 0, color: '#6366F1' },
            { name: 'Surplus', value: surplusData.unallocated || 0, color: '#10B981' }
        ].map(s => ({
            ...s,
            percent: (s.value / total) * 100
        })).filter(s => s.value > 0);
    }, [cashFlowResults, surplusData]);

    const fractionalPhrase = useMemo(() => {
        if (!assetClassification || assetClassification.grandTotal === 0) return "your money";
        const incomePct = assetClassification.incomePercent;
        if (incomePct <= 0) return "none";
        if (incomePct >= 100) return "all";
        
        const fraction = Math.round(100 / incomePct);
        return `1 in every ${fraction} rupees`;
    }, [assetClassification]);

    const INCOME_COLOR = '#00A9F2';
    const LEGACY_COLOR = '#94A3B8';

    const [localTab, setLocalTab] = useState('river');
    const activeTab = subTab ?? localTab;
    const setActiveTab = onSubTabChange ?? setLocalTab;
    const [selectedRiverCard, setSelectedRiverCard] = useState(null);
    const [hoveredSegmentIdx, setHoveredSegmentIdx] = useState(null);

    useEffect(() => {
        if (!selectedRiverCard) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setSelectedRiverCard(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedRiverCard]);

    const incomeVsLegacyDetails = useMemo(
        () => buildIncomeVsLegacyDetails(assetCategories),
        [assetCategories]
    );

    const incomeBreakdownItems = useMemo(
        () => buildIncomeBreakdownItems(income, familyMembers, hasSpouseIncome),
        [income, familyMembers, hasSpouseIncome]
    );

    const riverCards = useMemo(() => {
        const byCategory = (cat) =>
            (cashFlowResults.expenseBreakdown || []).filter((item) => item.category === cat);
        return [
            {
                id: 'income',
                label: 'Total Monthly Income',
                value: cashFlowResults.totalIncome,
                color: '#10B981',
                icon: <Wallet size={22} />,
                items: incomeBreakdownItems,
                emptyText: 'No income sources recorded yet.',
            },
            {
                id: 'household',
                label: 'Monthly Household Expenses',
                value: cashFlowResults.categorySums?.household || 0,
                color: '#EF4444',
                icon: <CreditCard size={22} />,
                items: byCategory('Household & Lifestyle'),
                emptyText: 'No household expenses recorded yet.',
            },
            {
                id: 'emi',
                label: 'Total Monthly EMIs',
                value: cashFlowResults.categorySums?.emi || 0,
                color: '#F59E0B',
                icon: <Landmark size={22} />,
                items: byCategory('EMIs'),
                emptyText: 'No EMIs recorded yet.',
            },
            {
                id: 'insurance',
                label: 'Monthly Insurance Premiums',
                value: cashFlowResults.categorySums?.insurance || 0,
                color: '#8B5CF6',
                icon: <Shield size={22} />,
                items: byCategory('Insurance Premiums'),
                emptyText: 'No insurance premiums recorded yet.',
            },
            {
                id: 'savings',
                label: 'Total Monthly Savings',
                value: cashFlowResults.totalSavings,
                color: '#6366F1',
                icon: <PiggyBank size={22} />,
                items: byCategory('Savings & Investments'),
                emptyText: 'No monthly savings recorded yet.',
            },
        ];
    }, [cashFlowResults, incomeBreakdownItems]);

    const activeModalCard = useMemo(
        () => riverCards.find((card) => card.id === selectedRiverCard) || null,
        [riverCards, selectedRiverCard]
    );

    return (
        <div className="ms-container">

            {/* ══════════════════════════════════════════════
                EMOTIONAL HOOK HEADER
               ══════════════════════════════════════════════ */}
            <RevealSection className="ms-hook-section">
                <p className="ms-hook-eyebrow">YOUR MONEY STORY</p>
                <h1 className="ms-hook-headline">
                    {userName}, your monthly household income is{' '}
                    <span className="ms-hook-amount">{formatCurrency(cashFlowResults.totalIncome)}</span>.
                </h1>
                <p className="ms-hook-sub">
                    Here's how your money flows — and where it settles.
                </p>
            </RevealSection>

            {/* ══════════════════════════════════════════════
                SECTION TABS: THE RIVER vs THE LAKE
               ══════════════════════════════════════════════ */}
            <div className="ms-tabs-wrapper" role="tablist" aria-label="Money Story Sections">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'river'}
                    className={`ms-tab-btn ${activeTab === 'river' ? 'active' : ''}`}
                    onClick={() => setActiveTab('river')}
                >
                    <span className="ms-tab-icon" style={{ color: '#00A9F2' }}>
                        <Waves size={20} />
                    </span>
                    <span className="ms-tab-text">
                        <span className="ms-tab-title">THE RIVER — Monthly Cash Flow</span>
                        <span className="ms-tab-desc">
                            Money outflow out of your total monthly income
                        </span>
                    </span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'lake'}
                    className={`ms-tab-btn ${activeTab === 'lake' ? 'active' : ''}`}
                    onClick={() => setActiveTab('lake')}
                >
                    <span className="ms-tab-icon" style={{ color: '#10B981' }}>
                        <Droplets size={20} />
                    </span>
                    <span className="ms-tab-text">
                        <span className="ms-tab-title">THE LAKE — Where Wealth Accumulates</span>
                        <span className="ms-tab-desc">
                            Residual money accumulating into net worth, like water filling a lake
                        </span>
                    </span>
                </button>
            </div>

            {activeTab === 'river' && (
                <div key="river" role="tabpanel" className="ms-tab-panel">
                    {/* ══════════════════════════════════════════════
                        THE RIVER — MONTHLY CASH FLOW
                       ══════════════════════════════════════════════ */}
                    <div className="ms-section-divider">
                        <div className="ms-divider-line" />
                        <span className="ms-divider-label">THE RIVER — Monthly Cash Flow</span>
                        <div className="ms-divider-line" />
                    </div>

                    {/* Hero: Unallocated Surplus */}
                    <RevealSection className="ms-hero-block ms-hero-surplus-block">
                        <div className="ms-hero-number">
                            <AnimatedCounter value={surplusData.unallocated} />
                        </div>
                        <p className="ms-hero-label">Unallocated Surplus / Month</p>
                        <p className="ms-hero-yearly-projection">
                            = {formatCurrency(surplusData.yearlyUnallocated)} saved a year — enough to fund your wealth building, protection goals and emergency reserves.
                        </p>
                        <div className="ms-hero-gradient-bar" />
                    </RevealSection>

                    {/* Stat Cards (Clickable for itemized breakdown) */}
                    <RevealSection className="ms-stat-strip" delay={200}>
                        {riverCards.map((card) => (
                            <button
                                key={card.id}
                                type="button"
                                className="ms-stat-card ms-stat-card-btn"
                                onClick={() => setSelectedRiverCard(card.id)}
                                aria-label={`View breakdown for ${card.label}`}
                            >
                                <div className="ms-stat-accent" style={{ background: card.color }} />
                                <div className="ms-stat-icon" style={{ color: card.color }}>{card.icon}</div>
                                <div className="ms-stat-info">
                                    <span className="ms-stat-label">{card.label}</span>
                                    <span className="ms-stat-value">{formatCurrency(card.value)}</span>
                                    <span className="ms-stat-cta">
                                        View details <ChevronRight size={13} />
                                    </span>
                                </div>
                            </button>
                        ))}
                    </RevealSection>

                    {/* Money Flow Strip with instant hover tooltip */}
                    {flowSegments.length > 0 && (
                        <RevealSection className="ms-flow-strip-section" delay={300}>
                            <div className="ms-flow-strip-wrapper">
                                <div className="ms-flow-strip-bar">
                                    {flowSegments.map((seg, idx) => (
                                        <div
                                            key={idx}
                                            tabIndex={0}
                                            className={`ms-flow-strip-segment ${idx === 0 ? 'ms-seg-first' : ''} ${idx === flowSegments.length - 1 ? 'ms-seg-last' : ''}`}
                                            style={{ width: `${seg.percent}%`, backgroundColor: seg.color }}
                                            onMouseEnter={() => setHoveredSegmentIdx(idx)}
                                            onMouseLeave={() => setHoveredSegmentIdx(null)}
                                            onFocus={() => setHoveredSegmentIdx(idx)}
                                            onBlur={() => setHoveredSegmentIdx(null)}
                                        >
                                            {seg.percent > 5 && (
                                                <span className="ms-flow-strip-label">{Math.round(seg.percent)}%</span>
                                            )}
                                            {hoveredSegmentIdx === idx && (
                                                <div className="ms-flow-tooltip" role="tooltip">
                                                    <span className="ms-flow-tooltip-dot" style={{ backgroundColor: seg.color }} />
                                                    <span>
                                                        <strong>{seg.name}:</strong> {formatCurrency(seg.value)} out of {formatCurrency(cashFlowResults.totalIncome)}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <div className="ms-flow-strip-legend">
                                    {flowSegments.map((seg, idx) => (
                                        <div key={idx} className="ms-flow-strip-legend-item">
                                            <span className="ms-flow-strip-dot" style={{ backgroundColor: seg.color }} />
                                            <span className="ms-flow-strip-name">{seg.name}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </RevealSection>
                    )}
                </div>
            )}

            {activeTab === 'lake' && (
                <div key="lake" role="tabpanel" className="ms-tab-panel">
                    {/* ══════════════════════════════════════════════
                        THE LAKE — WHERE WEALTH ACCUMULATES
                       ══════════════════════════════════════════════ */}
                    <div className="ms-section-divider">
                        <div className="ms-divider-line" />
                        <span className="ms-divider-label">THE LAKE — Where Wealth Accumulates</span>
                        <div className="ms-divider-line" />
                    </div>

                    {/* Hero: Net Worth */}
                    <RevealSection className="ms-hero-block">
                        <div className="ms-hero-number" style={{ color: 'var(--color-1)' }}>
                            <AnimatedCounter value={assetResults.netWorth} />
                        </div>
                        <p className="ms-hero-label">Total Net Worth</p>

                        {/* Owned vs Financed bar */}
                        {assetResults.totalAssets > 0 && (
                            <div className="ms-owned-bar-wrapper">
                                <div className="ms-owned-bar-labels">
                                    <span className="ms-owned-label">
                                        <span className="ms-dot" style={{ background: '#10B981' }} />
                                        Owned {Math.round(ownedFinanced.ownedPercent)}%
                                    </span>
                                    <span className="ms-owned-label">
                                        <span className="ms-dot" style={{ background: '#EF4444' }} />
                                        Financed {Math.round(ownedFinanced.financedPercent)}%
                                    </span>
                                </div>
                                <div className="ms-owned-bar-track">
                                    <div
                                        className="ms-owned-bar-fill"
                                        style={{ width: `${ownedFinanced.ownedPercent}%`, background: '#10B981' }}
                                    />
                                    <div
                                        className="ms-owned-bar-fill"
                                        style={{ width: `${ownedFinanced.financedPercent}%`, background: '#EF4444' }}
                                    />
                                </div>
                            </div>
                        )}
                    </RevealSection>

                    {/* Income vs Legacy Assets — Hero Stat */}
                    <RevealSection className="ms-hero-block" delay={200}>
                        <div className="ms-hero-number" style={{ color: INCOME_COLOR, fontSize: 'clamp(3rem, 6vw, 4.5rem)' }}>
                            {Math.round(assetClassification.incomePercent)}%
                        </div>
                        <p className="ms-hero-label">of your wealth consists of Income Assets</p>

                        {/* Unified Donut */}
                        {assetClassification.grandTotal > 0 && (
                            <div className="ms-donut-unified">
                                <div className="ms-donut-chart-large">
                                    <ResponsiveContainer width={220} height={220}>
                                        <PieChart>
                                            <Pie
                                                data={incomeVsLegacyData}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={75}
                                                outerRadius={105}
                                                paddingAngle={2}
                                                dataKey="value"
                                                stroke="none"
                                                startAngle={90}
                                                endAngle={-270}
                                            >
                                                {incomeVsLegacyData.map((entry, i) => (
                                                    <Cell key={i} fill={entry.name === 'Income Assets' ? INCOME_COLOR : LEGACY_COLOR} />
                                                ))}
                                            </Pie>
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <div className="ms-donut-center">
                                        <span className="ms-donut-pct" style={{ fontSize: '1.2rem' }}>{formatCompact(assetClassification.grandTotal)}</span>
                                        <span className="ms-donut-sub">Total</span>
                                    </div>
                                </div>

                                <div className="ms-donut-legend-unified">
                                    <div className="ms-donut-legend-card">
                                        <div className="ms-donut-legend-header">
                                            <span className="ms-donut-legend-dot" style={{ background: INCOME_COLOR }} />
                                            <h4>Income Assets</h4>
                                            <span className="ms-donut-legend-pct" style={{ color: INCOME_COLOR }}>{Math.round(assetClassification.incomePercent)}%</span>
                                        </div>
                                        <p className="ms-donut-desc">Assets delivering predictable cash — Mutual Funds, Equity, FDs, Retirement Accounts, Bank Savings</p>
                                        {incomeVsLegacyDetails.incomeItems.length > 0 && (
                                            <div className="ms-asset-formation-list">
                                                <div className="ms-asset-formation-title">
                                                    Formed by ({formatCurrency(assetClassification.incomeTotal)}):
                                                </div>
                                                {incomeVsLegacyDetails.incomeItems.map((item, idx) => (
                                                    <div key={idx} className="ms-asset-formation-row">
                                                        <span>{item.name}</span>
                                                        <span className="ms-asset-formation-val">
                                                            {formatCurrency(item.value)} ({item.percentage}%)
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <div className="ms-donut-legend-card">
                                        <div className="ms-donut-legend-header">
                                            <span className="ms-donut-legend-dot" style={{ background: LEGACY_COLOR }} />
                                            <h4>Legacy Assets</h4>
                                            <span className="ms-donut-legend-pct" style={{ color: LEGACY_COLOR }}>{Math.round(assetClassification.legacyPercent)}%</span>
                                        </div>
                                        <p className="ms-donut-desc">Assets that pass to next generations — Residential Property, Land, Gold, Vehicles</p>
                                        {incomeVsLegacyDetails.legacyItems.length > 0 && (
                                            <div className="ms-asset-formation-list">
                                                <div className="ms-asset-formation-title">
                                                    Formed by ({formatCurrency(assetClassification.legacyTotal)}):
                                                </div>
                                                {incomeVsLegacyDetails.legacyItems.map((item, idx) => (
                                                    <div key={idx} className="ms-asset-formation-row">
                                                        <span>{item.name}</span>
                                                        <span className="ms-asset-formation-val">
                                                            {formatCurrency(item.value)} ({item.percentage}%)
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </RevealSection>

                    {/* THE PROBLEM — Insight Callout */}
                    {assetClassification.grandTotal > 0 && assetClassification.legacyPercent > 50 && (
                        <RevealSection className="ms-problem-callout" delay={300}>
                            <div className="ms-problem-icon">
                                <AlertTriangle size={28} />
                            </div>
                            <div className="ms-problem-content">
                                <h3 className="ms-problem-title">Your lake is frozen.</h3>
                                <p className="ms-problem-text">
                                    Most of what you own — your home, gold, land — can't be sold or reinvested without disrupting your life. Only about <strong>{fractionalPhrase}</strong> of your net worth is actually working for you, growing and generating income. To build long-term financial freedom, focus new savings toward income-generating assets like mutual funds, equity, and retirement accounts.
                                </p>
                            </div>
                        </RevealSection>
                    )}

                    {assetClassification.grandTotal > 0 && assetClassification.legacyPercent <= 50 && (
                        <RevealSection className="ms-problem-callout ms-healthy-callout" delay={300}>
                            <div className="ms-problem-icon" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10B981' }}>
                                <TrendingUp size={28} />
                            </div>
                            <div className="ms-problem-content">
                                <h3 className="ms-problem-title" style={{ color: '#10B981' }}>Your wealth is working for you.</h3>
                                <p className="ms-problem-text">
                                    <strong>{Math.round(assetClassification.incomePercent)}%</strong> of your wealth is in <strong>Income Assets</strong> — 
                                    investments that actively grow and compound. This is a healthy portfolio balance. Continue building 
                                    wealth through systematic investments to maintain this momentum.
                                </p>
                            </div>
                        </RevealSection>
                    )}

                    {/* Standard Balance Sheet — Liabilities (Left) & Assets (Right) */}
                    <RevealSection className="ms-balance-sheet" delay={300}>
                        <div className="ms-balance-col">
                            <div className="ms-balance-header">
                                <Banknote size={20} style={{ color: '#EF4444' }} />
                                <h3>Liabilities</h3>
                                <span className="ms-balance-total" style={{ color: '#EF4444' }}>{formatCurrency(assetResults.totalLiabilities)}</span>
                            </div>
                            <div className="ms-balance-items">
                                {liabilityBreakdown.map((item, idx) => (
                                    <div className="ms-balance-row" key={idx}>
                                        <div className="ms-balance-row-top">
                                            <span className="ms-balance-name">
                                                <span className="ms-dot" style={{ background: '#EF4444' }} />
                                                {item.name}
                                            </span>
                                            <span className="ms-balance-pct">{item.percentage}%</span>
                                        </div>
                                        <div className="ms-balance-bar-track">
                                            <div className="ms-balance-bar-fill" style={{ width: `${item.percentage}%`, background: '#EF4444' }} />
                                        </div>
                                        <div className="ms-balance-amount-row">
                                            <span className="ms-balance-amount">{formatCurrency(item.value)}</span>
                                            {isB2B && onOpenCalculator && item.calculatorId && (
                                                <button
                                                    type="button"
                                                    className="ms-calc-link-btn"
                                                    onClick={() => onOpenCalculator(item.calculatorId)}
                                                >
                                                    Calculator →
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                                {liabilityBreakdown.length === 0 && (
                                    <p className="ms-empty">No liabilities — debt-free! 🎉</p>
                                )}
                            </div>
                        </div>

                        <div className="ms-balance-col">
                            <div className="ms-balance-header">
                                <Layers size={20} style={{ color: '#10B981' }} />
                                <h3>Assets</h3>
                                <span className="ms-balance-total">{formatCurrency(assetResults.totalAssets)}</span>
                            </div>
                            <div className="ms-balance-items">
                                {assetBreakdown.map((item, idx) => (
                                    <div className="ms-balance-row" key={idx}>
                                        <div className="ms-balance-row-top">
                                            <span className="ms-balance-name">
                                                <span className="ms-dot" style={{ background: item.color }} />
                                                {item.name}
                                            </span>
                                            <span className="ms-balance-pct">{item.percentage}%</span>
                                        </div>
                                        <div className="ms-balance-bar-track">
                                            <div className="ms-balance-bar-fill" style={{ width: `${item.percentage}%`, background: item.color }} />
                                        </div>
                                        <span className="ms-balance-amount">{formatCurrency(item.value)}</span>
                                        {isB2B && item.children?.length > 0 && (
                                            <div className="ms-balance-children">
                                                {item.children.map((sub, sIdx) => (
                                                    <div key={sIdx} className="ms-balance-child-row">
                                                        <span className="ms-balance-child-name">{sub.name}</span>
                                                        <span className="ms-balance-child-right">
                                                            <strong>{formatCurrency(sub.value)}</strong>
                                                            {onOpenCalculator && sub.calculatorId && (
                                                                <button
                                                                    type="button"
                                                                    className="ms-calc-link-btn"
                                                                    onClick={() => onOpenCalculator(sub.calculatorId)}
                                                                >
                                                                    Calculator →
                                                                </button>
                                                            )}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                                {assetBreakdown.length === 0 && (
                                    <p className="ms-empty">No assets recorded yet.</p>
                                )}
                            </div>
                        </div>
                    </RevealSection>
                </div>
            )}

            {/* Breakdown Modal for THE RIVER Stat Cards */}
            {activeModalCard && (
                <div
                    className="ms-modal-backdrop"
                    onClick={() => setSelectedRiverCard(null)}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="ms-modal-title"
                >
                    <div className="ms-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="ms-modal-header">
                            <div className="ms-modal-title-wrap">
                                <span className="ms-stat-icon" style={{ color: activeModalCard.color }}>
                                    {activeModalCard.icon}
                                </span>
                                <div>
                                    <h3 id="ms-modal-title" className="ms-modal-title">{activeModalCard.label}</h3>
                                    <p className="ms-modal-subtitle">
                                        Total: <strong>{formatCurrency(activeModalCard.value)}</strong> / month
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="ms-modal-close"
                                onClick={() => setSelectedRiverCard(null)}
                                aria-label="Close breakdown"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="ms-modal-body">
                            {activeModalCard.items.length > 0 ? (
                                <ul className="ms-modal-list">
                                    {activeModalCard.items.map((item, idx) => {
                                        const calcId = isB2B && onOpenCalculator ? getRiverItemCalculatorId(item) : null;
                                        return (
                                            <li key={idx} className="ms-modal-list-item">
                                                <span className="ms-modal-item-name">{item.name}</span>
                                                <span className="ms-modal-item-right">
                                                    <span className="ms-modal-item-val">{formatCurrency(item.value)}</span>
                                                    {calcId && (
                                                        <button
                                                            type="button"
                                                            className="ms-calc-link-btn"
                                                            onClick={() => {
                                                                setSelectedRiverCard(null);
                                                                onOpenCalculator(calcId);
                                                            }}
                                                        >
                                                            Calculator →
                                                        </button>
                                                    )}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            ) : (
                                <p className="ms-empty">{activeModalCard.emptyText}</p>
                            )}
                        </div>
                    </div>
                </div>
            )}



            {/* ─── SCOPED STYLES ─── */}
            <style>{`
                .ms-container {
                    width: 100%;
                    max-width: 100%;
                    background: #ffffff;
                    padding: 0;
                    margin: 0;
                }

                /* ── Reveal Animation ── */
                .ms-reveal {
                    opacity: 0;
                    transform: translateY(32px);
                    transition: opacity 0.7s cubic-bezier(0.16, 1, 0.3, 1), transform 0.7s cubic-bezier(0.16, 1, 0.3, 1);
                }
                .ms-reveal.ms-visible {
                    opacity: 1;
                    transform: translateY(0);
                }

                /* ── Emotional Hook ── */
                .ms-hook-section {
                    text-align: center;
                    padding: 4rem 2rem 3rem;
                    max-width: 800px;
                    margin: 0 auto;
                }
                .ms-hook-eyebrow {
                    font-size: 0.82rem;
                    font-weight: 700;
                    letter-spacing: 0.2em;
                    color: var(--color-2);
                    text-transform: uppercase;
                    margin-bottom: 1.5rem;
                }
                .ms-hook-headline {
                    font-size: clamp(1.5rem, 3vw, 2.2rem);
                    font-weight: 700;
                    color: var(--text-main);
                    line-height: 1.4;
                    margin-bottom: 1rem;
                }
                .ms-hook-amount {
                    color: var(--color-1);
                    white-space: nowrap;
                }
                .ms-hook-sub {
                    font-size: 1.15rem;
                    color: var(--text-muted);
                    font-style: italic;
                }

                /* ── Section Divider ── */
                .ms-section-divider {
                    display: flex;
                    align-items: center;
                    gap: 1.5rem;
                    padding: 2rem 3rem;
                    margin: 1rem 0;
                }
                .ms-divider-line {
                    flex: 1;
                    height: 1px;
                    background: var(--border);
                }
                .ms-divider-label {
                    font-size: 0.78rem;
                    font-weight: 700;
                    letter-spacing: 0.15em;
                    color: var(--text-muted);
                    text-transform: uppercase;
                    white-space: nowrap;
                }

                /* ── Hero Block ── */
                .ms-hero-block {
                    text-align: center;
                    padding: 2rem 2rem 3rem;
                    max-width: 900px;
                    margin: 0 auto;
                }
                .ms-hero-number {
                    font-size: clamp(3rem, 7vw, 5.5rem);
                    font-weight: 800;
                    color: var(--color-2);
                    line-height: 1.1;
                    letter-spacing: -0.02em;
                }
                .ms-animated-counter {
                    display: inline-block;
                }
                .ms-hero-label {
                    font-size: 1.05rem;
                    font-weight: 600;
                    color: var(--text-muted);
                    text-transform: uppercase;
                    letter-spacing: 0.08em;
                    margin-top: 0.5rem;
                }
                .ms-hero-gradient-bar {
                    width: 200px;
                    height: 4px;
                    margin: 1.5rem auto 0;
                    border-radius: 2px;
                    background: linear-gradient(90deg, var(--color-2), var(--color-5), var(--color-3));
                }

                /* ── Stat Strip ── */
                .ms-stat-strip {
                    display: grid;
                    grid-template-columns: repeat(5, 1fr);
                    gap: 0;
                    max-width: 1200px;
                    margin: 0 auto 2rem;
                    padding: 0 2rem;
                }
                .ms-stat-card {
                    display: flex;
                    align-items: center;
                    gap: 1rem;
                    padding: 1.5rem 1.25rem;
                    position: relative;
                    border-right: 1px solid #f1f5f9;
                }
                .ms-stat-card:last-child {
                    border-right: none;
                }
                .ms-stat-accent {
                    position: absolute;
                    left: 0;
                    top: 20%;
                    bottom: 20%;
                    width: 3px;
                    border-radius: 0 3px 3px 0;
                }
                .ms-stat-icon {
                    flex-shrink: 0;
                    width: 44px;
                    height: 44px;
                    border-radius: 12px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: #f8fafc;
                }
                .ms-stat-info {
                    display: flex;
                    flex-direction: column;
                    gap: 0.2rem;
                }
                .ms-stat-label {
                    font-size: 0.78rem;
                    color: var(--text-muted);
                    font-weight: 500;
                }
                .ms-stat-value {
                    font-size: 1.15rem;
                    font-weight: 700;
                    color: var(--text-main);
                }

                /* ── Hero Yearly Projection ── */
                .ms-hero-yearly-projection {
                    font-size: 1.1rem;
                    color: var(--text-muted);
                    margin-top: 0.75rem;
                    max-width: 600px;
                    margin-left: auto;
                    margin-right: auto;
                    line-height: 1.5;
                }

                /* ── Money Flow Strip ── */
                .ms-flow-strip-section {
                    max-width: 1000px;
                    margin: 0 auto 3rem;
                    padding: 0 2rem;
                }
                .ms-section-title {
                    display: flex;
                    align-items: center;
                    font-size: 1.1rem;
                    font-weight: 700;
                    color: var(--text-main);
                    margin-bottom: 1.5rem;
                }
                .ms-flow-strip-wrapper {
                    background: #fff;
                    border: 1px solid #f1f5f9;
                    border-radius: 16px;
                    padding: 2rem;
                }
                .ms-flow-strip-bar {
                    display: flex;
                    height: 48px;
                    width: 100%;
                    border-radius: 12px;
                    overflow: visible;
                    position: relative;
                    margin-bottom: 1.5rem;
                    background: #f1f5f9;
                }
                .ms-flow-strip-segment {
                    height: 100%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    position: relative;
                    cursor: pointer;
                    outline: none;
                    transition: width 1s cubic-bezier(0.16, 1, 0.3, 1), filter 0.15s ease;
                }
                .ms-flow-strip-segment:hover,
                .ms-flow-strip-segment:focus-visible {
                    filter: brightness(1.06);
                }
                .ms-flow-strip-segment.ms-seg-first {
                    border-top-left-radius: 12px;
                    border-bottom-left-radius: 12px;
                }
                .ms-flow-strip-segment.ms-seg-last {
                    border-top-right-radius: 12px;
                    border-bottom-right-radius: 12px;
                }
                .ms-flow-tooltip {
                    position: absolute;
                    bottom: calc(100% + 10px);
                    left: 50%;
                    transform: translateX(-50%);
                    background: #0f172a;
                    color: #ffffff;
                    padding: 0.5rem 0.8rem;
                    border-radius: 8px;
                    font-size: 0.82rem;
                    white-space: nowrap;
                    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.2);
                    display: flex;
                    align-items: center;
                    gap: 0.45rem;
                    z-index: 20;
                    pointer-events: none;
                }
                .ms-flow-tooltip::after {
                    content: '';
                    position: absolute;
                    top: 100%;
                    left: 50%;
                    transform: translateX(-50%);
                    border: 6px solid transparent;
                    border-top-color: #0f172a;
                }
                .ms-flow-tooltip-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    flex-shrink: 0;
                }
                .ms-flow-strip-label {
                    color: #fff;
                    font-weight: 700;
                    font-size: 0.9rem;
                    text-shadow: 0 1px 2px rgba(0,0,0,0.2);
                }
                .ms-flow-strip-legend {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 1.5rem;
                    justify-content: center;
                }
                .ms-flow-strip-legend-item {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    font-size: 0.9rem;
                    color: var(--text-main);
                    font-weight: 500;
                }
                .ms-flow-strip-dot {
                    width: 12px;
                    height: 12px;
                    border-radius: 4px;
                }

                /* ── Owned vs Financed Bar ── */
                .ms-owned-bar-wrapper {
                    max-width: 500px;
                    margin: 2rem auto 0;
                }
                .ms-owned-bar-labels {
                    display: flex;
                    justify-content: space-between;
                    margin-bottom: 0.5rem;
                }
                .ms-owned-label {
                    display: flex;
                    align-items: center;
                    gap: 0.4rem;
                    font-size: 0.85rem;
                    font-weight: 600;
                    color: var(--text-main);
                }
                .ms-dot {
                    width: 10px;
                    height: 10px;
                    border-radius: 50%;
                    flex-shrink: 0;
                }
                .ms-owned-bar-track {
                    width: 100%;
                    height: 14px;
                    border-radius: 7px;
                    background: #f1f5f9;
                    display: flex;
                    overflow: hidden;
                }
                .ms-owned-bar-fill {
                    height: 100%;
                    transition: width 1s cubic-bezier(0.16, 1, 0.3, 1);
                }

                /* ── Unified Donut ── */
                .ms-donut-unified {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 3rem;
                    margin-top: 2.5rem;
                    flex-wrap: wrap;
                }
                .ms-donut-chart-large {
                    position: relative;
                    width: 220px;
                    height: 220px;
                    flex-shrink: 0;
                }
                .ms-donut-center {
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    text-align: center;
                    display: flex;
                    flex-direction: column;
                    gap: 0.1rem;
                }
                .ms-donut-pct {
                    font-weight: 800;
                    color: var(--text-main);
                }
                .ms-donut-sub {
                    font-size: 0.7rem;
                    font-weight: 600;
                    color: var(--text-muted);
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                }
                .ms-donut-legend-unified {
                    display: flex;
                    flex-direction: column;
                    gap: 1.5rem;
                    max-width: 320px;
                }
                .ms-donut-legend-card {
                    display: flex;
                    flex-direction: column;
                    gap: 0.25rem;
                }
                .ms-donut-legend-header {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                }
                .ms-donut-legend-dot {
                    width: 12px;
                    height: 12px;
                    border-radius: 4px;
                }
                .ms-donut-legend-header h4 {
                    font-size: 1.05rem;
                    font-weight: 700;
                    color: var(--text-main);
                    margin: 0;
                    flex: 1;
                }
                .ms-donut-legend-pct {
                    font-size: 1.1rem;
                    font-weight: 800;
                }
                .ms-donut-desc {
                    font-size: 0.82rem;
                    color: var(--text-muted);
                    line-height: 1.5;
                    margin: 0;
                }

                /* ── Balance Sheet Two-Column ── */
                .ms-balance-sheet {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 3rem;
                    max-width: 1000px;
                    margin: 1rem auto 2rem;
                    padding: 2rem;
                }
                .ms-balance-col {
                    display: flex;
                    flex-direction: column;
                }
                .ms-balance-header {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    margin-bottom: 1.5rem;
                    padding-bottom: 1rem;
                    border-bottom: 2px solid #f1f5f9;
                }
                .ms-balance-header h3 {
                    font-size: 1.15rem;
                    font-weight: 700;
                    color: var(--text-main);
                    margin: 0;
                    flex: 1;
                }
                .ms-balance-total {
                    font-size: 1.1rem;
                    font-weight: 800;
                    color: var(--text-main);
                }
                .ms-balance-items {
                    display: flex;
                    flex-direction: column;
                    gap: 1.25rem;
                }
                .ms-balance-row {
                    display: flex;
                    flex-direction: column;
                    gap: 0.3rem;
                }
                .ms-balance-row-top {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }
                .ms-balance-name {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    font-size: 0.9rem;
                    font-weight: 500;
                    color: var(--text-main);
                }
                .ms-balance-pct {
                    font-size: 0.82rem;
                    font-weight: 700;
                    color: var(--text-muted);
                }
                .ms-balance-bar-track {
                    width: 100%;
                    height: 6px;
                    border-radius: 3px;
                    background: #f1f5f9;
                    overflow: hidden;
                }
                .ms-balance-bar-fill {
                    height: 100%;
                    border-radius: 3px;
                    transition: width 1s cubic-bezier(0.16, 1, 0.3, 1);
                }
                .ms-balance-amount {
                    font-size: 0.82rem;
                    font-weight: 600;
                    color: var(--text-muted);
                }
                .ms-empty {
                    font-size: 0.9rem;
                    color: var(--text-muted);
                    font-style: italic;
                    padding: 1rem 0;
                }

                /* ── Problem Callout ── */
                .ms-problem-callout {
                    display: flex;
                    gap: 1.5rem;
                    max-width: 900px;
                    margin: 2rem auto 3rem;
                    padding: 2rem;
                    border-left: 4px solid #F59E0B;
                    background: linear-gradient(135deg, #FFFBEB 0%, #ffffff 100%);
                    border-radius: 0 12px 12px 0;
                }
                .ms-healthy-callout {
                    border-left-color: #10B981;
                    background: linear-gradient(135deg, #ECFDF5 0%, #ffffff 100%);
                }
                .ms-problem-icon {
                    width: 56px;
                    height: 56px;
                    border-radius: 14px;
                    background: rgba(245, 158, 11, 0.1);
                    color: #F59E0B;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                }
                .ms-problem-content {
                    flex: 1;
                }
                .ms-problem-title {
                    font-size: 1.3rem;
                    font-weight: 800;
                    color: #92400E;
                    margin: 0 0 0.75rem 0;
                }
                .ms-problem-text {
                    font-size: 0.95rem;
                    color: #78350F;
                    line-height: 1.7;
                    margin: 0;
                }
                .ms-problem-text strong {
                    color: #92400E;
                }
                .ms-healthy-callout .ms-problem-text {
                    color: #064E3B;
                }
                .ms-healthy-callout .ms-problem-text strong {
                    color: #065F46;
                }

                /* ── Section Tabs ── */
                .ms-tabs-wrapper {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 1rem;
                    max-width: 960px;
                    margin: 0 auto 1.5rem;
                    padding: 0 2rem;
                }
                .ms-tab-btn {
                    display: flex;
                    align-items: flex-start;
                    gap: 0.9rem;
                    padding: 1.15rem 1.25rem;
                    border-radius: 14px;
                    border: 1.5px solid #e2e8f0;
                    background: #f8fafc;
                    text-align: left;
                    cursor: pointer;
                    transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease, transform 0.15s ease;
                }
                .ms-tab-btn:hover {
                    border-color: #cbd5e1;
                    background: #ffffff;
                    transform: translateY(-1px);
                }
                .ms-tab-btn.active {
                    border-color: var(--color-1, #00A9F2);
                    background: #ffffff;
                    box-shadow: 0 8px 24px rgba(0, 169, 242, 0.12);
                }
                .ms-tab-icon {
                    width: 40px;
                    height: 40px;
                    border-radius: 10px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                }
                .ms-tab-btn.active .ms-tab-icon {
                    background: rgba(0, 169, 242, 0.08);
                }
                .ms-tab-text {
                    display: flex;
                    flex-direction: column;
                    gap: 0.25rem;
                }
                .ms-tab-title {
                    font-size: 0.95rem;
                    font-weight: 700;
                    color: var(--text-main);
                }
                .ms-tab-desc {
                    font-size: 0.82rem;
                    color: var(--text-muted);
                    line-height: 1.4;
                }

                /* ── Clickable Stat Cards & Modal ── */
                .ms-stat-card-btn {
                    border: none;
                    border-right: 1px solid #f1f5f9;
                    background: transparent;
                    text-align: left;
                    cursor: pointer;
                    font-family: inherit;
                    transition: background 0.15s ease, transform 0.15s ease;
                }
                .ms-stat-card-btn:hover,
                .ms-stat-card-btn:focus-visible {
                    background: #f8fafc;
                    outline: none;
                }
                .ms-stat-cta {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.2rem;
                    font-size: 0.72rem;
                    font-weight: 600;
                    color: var(--color-1, #00A9F2);
                    margin-top: 0.2rem;
                }
                .ms-modal-backdrop {
                    position: fixed;
                    inset: 0;
                    background: rgba(15, 23, 42, 0.5);
                    backdrop-filter: blur(2px);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 1rem;
                    z-index: 1000;
                }
                .ms-modal-card {
                    width: 100%;
                    max-width: 480px;
                    max-height: 80vh;
                    background: #ffffff;
                    border-radius: 16px;
                    box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                }
                .ms-modal-header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 1rem;
                    padding: 1.25rem 1.5rem;
                    border-bottom: 1px solid #f1f5f9;
                }
                .ms-modal-title-wrap {
                    display: flex;
                    align-items: center;
                    gap: 0.85rem;
                }
                .ms-modal-title {
                    margin: 0;
                    font-size: 1.05rem;
                    font-weight: 700;
                    color: var(--text-main);
                }
                .ms-modal-subtitle {
                    margin: 0.15rem 0 0;
                    font-size: 0.85rem;
                    color: var(--text-muted);
                }
                .ms-modal-close {
                    width: 32px;
                    height: 32px;
                    border-radius: 8px;
                    border: 1px solid #e2e8f0;
                    background: #ffffff;
                    color: var(--text-muted);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                }
                .ms-modal-close:hover {
                    background: #f8fafc;
                    color: var(--text-main);
                }
                .ms-modal-body {
                    padding: 1rem 1.5rem 1.5rem;
                    overflow-y: auto;
                }
                .ms-modal-list {
                    list-style: none;
                    margin: 0;
                    padding: 0;
                    display: flex;
                    flex-direction: column;
                    gap: 0.65rem;
                }
                .ms-modal-list-item {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 1rem;
                    padding: 0.7rem 0.9rem;
                    border-radius: 10px;
                    background: #f8fafc;
                    border: 1px solid #f1f5f9;
                }
                .ms-modal-item-name {
                    font-size: 0.9rem;
                    font-weight: 500;
                    color: var(--text-main);
                }
                .ms-modal-item-right {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.6rem;
                }
                .ms-modal-item-val {
                    font-size: 0.92rem;
                    font-weight: 700;
                    color: var(--text-main);
                    white-space: nowrap;
                }
                .ms-calc-link-btn {
                    padding: 0.22rem 0.55rem;
                    border-radius: 6px;
                    border: 1px solid #bae6fd;
                    background: #f0f9ff;
                    color: #0369a1;
                    font-size: 0.74rem;
                    font-weight: 700;
                    cursor: pointer;
                    white-space: nowrap;
                }
                .ms-calc-link-btn:hover {
                    background: #e0f2fe;
                }
                .ms-balance-amount-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 0.5rem;
                }
                .ms-balance-children {
                    margin-top: 0.35rem;
                    padding: 0.45rem 0.65rem;
                    border-radius: 8px;
                    background: #f8fafc;
                    border: 1px solid #f1f5f9;
                    display: flex;
                    flex-direction: column;
                    gap: 0.3rem;
                }
                .ms-balance-child-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 0.5rem;
                    font-size: 0.78rem;
                    color: var(--text-muted);
                }
                .ms-balance-child-right {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.45rem;
                    color: var(--text-main);
                }

                /* ── Asset Formation Breakdown ── */
                .ms-asset-formation-list {
                    margin-top: 0.6rem;
                    padding: 0.7rem 0.85rem;
                    border-radius: 10px;
                    background: #f8fafc;
                    border: 1px solid #f1f5f9;
                    display: flex;
                    flex-direction: column;
                    gap: 0.35rem;
                    text-align: left;
                }
                .ms-asset-formation-title {
                    font-size: 0.74rem;
                    font-weight: 700;
                    text-transform: uppercase;
                    letter-spacing: 0.04em;
                    color: var(--text-muted);
                    margin-bottom: 0.15rem;
                }
                .ms-asset-formation-row {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 0.75rem;
                    font-size: 0.82rem;
                    color: var(--text-main);
                }
                .ms-asset-formation-val {
                    font-weight: 600;
                    color: var(--text-main);
                    white-space: nowrap;
                }

                /* ── Responsive ── */
                @media (max-width: 768px) {
                    .ms-tabs-wrapper {
                        grid-template-columns: 1fr;
                        padding: 0 1rem;
                    }
                    .ms-stat-strip {
                        grid-template-columns: repeat(2, 1fr);
                    }
                    .ms-stat-card {
                        border-right: none;
                        border-bottom: 1px solid #f1f5f9;
                    }
                    .ms-balance-sheet {
                        grid-template-columns: 1fr;
                        gap: 2rem;
                    }
                    .ms-donut-unified {
                        flex-direction: column;
                        gap: 2rem;
                    }
                    .ms-donut-legend-unified {
                        max-width: 100%;
                        align-items: center;
                        text-align: center;
                    }
                    .ms-donut-legend-header {
                        justify-content: center;
                    }
                    .ms-problem-callout {
                        flex-direction: column;
                        margin: 2rem 1rem;
                    }
                    .ms-section-divider {
                        padding: 2rem 1.5rem;
                    }
                    .ms-hook-section {
                        padding: 3rem 1.5rem 2rem;
                    }
                }
            `}</style>
        </div>
    );
};

export default MoneyStorySection;
