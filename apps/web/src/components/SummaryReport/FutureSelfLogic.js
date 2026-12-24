/**
 * FutureSelfLogic.js
 * Pure calculations for the "Your Future Self" report section.
 */

import { calculateFutureCost } from '../GoalModule/GoalLogic';
import { getGrowthSavingsMonthly } from '../DetailedFlow/savingsDetailSync';
import { getAssetAmount, getPortfolioBreakdownTotal } from '../DetailedFlow/wealthDetailSync';

export const HORIZON_YEARS = 5;
export const DEFAULT_INVESTMENT_CAGR = 12;
export const DEFAULT_GOAL_INFLATION = 6;

const GOAL_ACCENT_MAP = [
    { match: (n) => n.includes('educat'), color: '#7C3AED', bgTint: 'rgba(124, 58, 237, 0.12)' },
    { match: (n) => n.includes('retire'), color: '#D97706', bgTint: 'rgba(217, 119, 6, 0.12)' },
    { match: (n) => n.includes('car') || n.includes('vehic') || n.includes('bike'), color: '#4F46E5', bgTint: 'rgba(79, 70, 229, 0.12)' },
    { match: (n) => n.includes('vacat') || n.includes('tour') || n.includes('trip'), color: '#0EA5E9', bgTint: 'rgba(14, 165, 233, 0.12)' },
    { match: (n) => n.includes('home') || n.includes('flat') || n.includes('house'), color: '#0D9488', bgTint: 'rgba(13, 148, 136, 0.12)' },
    { match: (n) => n.includes('marriage') || n.includes('wed'), color: '#E11D48', bgTint: 'rgba(225, 29, 72, 0.12)' },
];

const DEFAULT_ACCENT = { color: '#00A9F2', bgTint: 'rgba(0, 169, 242, 0.12)' };

export const getGoalAccent = (goal) => {
    const lower = (goal?.name || '').toLowerCase();
    const entry = GOAL_ACCENT_MAP.find(({ match }) => match(lower));
    return entry ? { color: entry.color, bgTint: entry.bgTint } : DEFAULT_ACCENT;
};

/**
 * Monthly SIP required to reach target corpus (annuity-due, beginning of month).
 * Inverse of computeSIPProjection FV formula.
 */
export const computeRequiredMonthlySIP = (targetCorpus, annualRate = DEFAULT_INVESTMENT_CAGR, years = 1) => {
    const fv = parseFloat(targetCorpus) || 0;
    const y = Math.max(years, 1 / 12);
    if (fv <= 0) return 0;

    const r = (annualRate / 100) / 12;
    const n = y * 12;
    const factor = (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
    if (factor <= 0) return 0;
    return Math.round(fv / factor);
};

export const getValidGoals = (goals) =>
    (goals || []).filter((g) => (parseFloat(g.presentValue) || 0) > 0 && (parseFloat(g.yearsToGoal) || 0) > 0);

/**
 * Monthly investment amount used for goal-readiness projections.
 * Prefers detailed growth savings (SIP + PPF + NPS); falls back to summary investments.
 * Excludes safer "other savings" (FDs, RDs, etc.).
 */
export const getMonthlyInvestmentForProjection = (expenseCategories = {}) => {
    const growthAmount = getGrowthSavingsMonthly(expenseCategories);
    if (growthAmount > 0) {
        return { amount: growthAmount, source: 'detailed_growth' };
    }

    const summaryInvest = parseFloat(expenseCategories.summaryMonthlyInvestments) || 0;
    if (summaryInvest > 0) {
        return { amount: summaryInvest, source: 'summary_consolidated' };
    }

    return { amount: 0, source: 'none' };
};

/**
 * Existing investment corpus today (excludes liquid cash / emergency fund & residential property).
 * Prefers detailed portfolio breakdown; falls back to summaryPortfolioValue.
 */
export const getExistingInvestmentCorpus = (assetCategories = {}) => {
    const detailed = getPortfolioBreakdownTotal(assetCategories);
    if (detailed > 0) return detailed;
    return getAssetAmount(assetCategories?.summaryPortfolioValue);
};

/**
 * Cash-flow & existing corpus snapshot for income journey & goal readiness.
 */
export const buildCashFlowSnapshot = (cashFlowResults, expenseCategories, assetCategories = {}) => {
    const monthlyIncome = cashFlowResults?.totalIncome || 0;
    const householdMonthly = cashFlowResults?.categorySums?.household || 0;
    const emiMonthly = cashFlowResults?.categorySums?.emi || 0;
    const insuranceMonthly = cashFlowResults?.categorySums?.insurance || 0;
    const savingsMonthly = cashFlowResults?.totalSavings || 0;
    const fixedOutflow = emiMonthly + insuranceMonthly + savingsMonthly;
    const monthlyCommitted = householdMonthly + fixedOutflow;
    const monthlySurplus = Math.max(0, monthlyIncome - monthlyCommitted);
    const { amount: currentMonthlyInvestment, source: investmentProjectionSource } =
        getMonthlyInvestmentForProjection(expenseCategories);
    const existingInvestmentCorpus = getExistingInvestmentCorpus(assetCategories);

    return {
        monthlyIncome,
        householdMonthly,
        emiMonthly,
        insuranceMonthly,
        savingsMonthly,
        fixedOutflow,
        monthlyCommitted,
        monthlySurplus,
        currentMonthlyInvestment,
        investmentProjectionSource,
        existingInvestmentCorpus
    };
};

export const enrichGoal = (goal, currentYear = new Date().getFullYear()) => {
    const presentValue = parseFloat(goal.presentValue) || 0;
    const yearsToGoal = parseFloat(goal.yearsToGoal) || 0;
    const inflationRate = parseFloat(goal.inflationRate) || DEFAULT_GOAL_INFLATION;
    const futureCost = goal.futureValue
        ? Math.round(parseFloat(goal.futureValue))
        : calculateFutureCost(presentValue, yearsToGoal, inflationRate);
    const inflationDelta = Math.max(0, futureCost - Math.round(presentValue));
    const yearsRounded = Math.round(yearsToGoal);
    const targetYear = currentYear + yearsRounded;
    const monthlySipNeeded = computeRequiredMonthlySIP(futureCost, DEFAULT_INVESTMENT_CAGR, yearsToGoal);

    return {
        ...goal,
        presentValueNum: presentValue,
        yearsToGoal,
        yearsRounded,
        yearsDisplay: yearsToGoal < 1 ? '<1 year' : `${yearsRounded} year${yearsRounded === 1 ? '' : 's'}`,
        targetYear,
        futureCost,
        inflationDelta,
        inflationRate,
        monthlySipNeeded
    };
};

export const buildDreamsHeadline = (enrichedGoals) => {
    if (!enrichedGoals.length) return '';
    return [...enrichedGoals]
        .sort((a, b) => a.targetYear - b.targetYear || a.yearsToGoal - b.yearsToGoal)
        .map((g) => `${g.name} in ${g.targetYear}.`)
        .join(' ');
};

/**
 * Chronological waterfall readiness across goals sorted by target year.
 * Uses only today's existing investment corpus + current monthly investments at 12% CAGR,
 * deducting funds consumed by earlier goals before compounding toward later goals.
 */
export const buildGoalReadinessSequence = (enrichedGoals = [], cashSnapshot = {}) => {
    const sorted = [...enrichedGoals].sort(
        (a, b) => a.targetYear - b.targetYear || a.yearsToGoal - b.yearsToGoal
    );
    const r = (DEFAULT_INVESTMENT_CAGR / 100) / 12;
    const monthlySip = cashSnapshot.currentMonthlyInvestment || 0;
    let runningBalance = cashSnapshot.existingInvestmentCorpus || 0;
    let prevMonths = 0;
    let cumulativeAllocated = 0;

    return sorted.map((goal) => {
        const goalMonths = Math.max(1, Math.round((goal.yearsToGoal || 0) * 12));
        for (let m = prevMonths; m < goalMonths; m++) {
            runningBalance = (runningBalance + monthlySip) * (1 + r);
        }
        prevMonths = goalMonths;

        const totalProjected = Math.round(runningBalance);
        const futureCost = goal.futureCost || 0;
        const allocatedToGoal = Math.min(totalProjected, futureCost);
        const gap = Math.max(0, futureCost - totalProjected);
        const isAchievable = totalProjected >= futureCost;
        const coveragePercent = futureCost > 0
            ? Math.min(100, Math.round((totalProjected / futureCost) * 100))
            : 0;
        const extraMonthlySipNeeded = gap > 0
            ? computeRequiredMonthlySIP(gap, DEFAULT_INVESTMENT_CAGR, goal.yearsToGoal)
            : 0;
        const deductedForEarlierGoals = cumulativeAllocated;

        runningBalance = Math.max(0, runningBalance - allocatedToGoal);
        cumulativeAllocated += allocatedToGoal;

        return {
            ...goal,
            totalProjected,
            allocatedToGoal,
            deductedForEarlierGoals,
            gap,
            isAchievable,
            coveragePercent,
            extraMonthlySipNeeded,
            investmentProjectionSource: cashSnapshot.investmentProjectionSource,
            comfortableMessage:
                'Your existing investment corpus and current monthly investments are sufficient to fund this goal on schedule.',
            gapMessage:
                'Based on your current investments today, there is a shortfall for this goal. Increasing your monthly SIP today can bridge this gap.'
        };
    });
};

export const buildGoalReadiness = (enrichedGoal, cashSnapshot) =>
    buildGoalReadinessSequence([enrichedGoal], cashSnapshot)[0];

export const buildIncomeJourney = (cashSnapshot, inflationRates, currentYear = new Date().getFullYear()) => {
    const incomeGrowthPct = parseFloat(inflationRates?.incomeIncrement) || 10;
    const householdInflationPct = parseFloat(inflationRates?.householdInflation) || 6;
    const baseIncome = cashSnapshot.monthlyIncome;

    const points = [];
    for (let i = 0; i <= HORIZON_YEARS; i++) {
        points.push({
            index: i,
            label: i === 0 ? 'Today' : String(currentYear + i),
            year: currentYear + i,
            monthlyIncome: Math.round(baseIncome * Math.pow(1 + incomeGrowthPct / 100, i))
        });
    }

    const householdAtHorizon = Math.round(
        cashSnapshot.householdMonthly * Math.pow(1 + householdInflationPct / 100, HORIZON_YEARS)
    );
    const horizonYear = currentYear + HORIZON_YEARS;

    return {
        points,
        incomeGrowthPct,
        householdInflationPct,
        householdAtHorizon,
        horizonYear,
        monthlySurplus: cashSnapshot.monthlySurplus,
        monthlyCommitted: cashSnapshot.monthlyCommitted
    };
};

export const buildReadinessAssumptionsNote = (cashSnapshot) => {
    const base =
        `Projections are based strictly on what you have built today — your existing investment corpus ` +
        `plus your current monthly growth investments (SIPs, mutual funds, PPF, NPS) compounded at ` +
        `${DEFAULT_INVESTMENT_CAGR}% CAGR. Funds used by earlier goals are deducted before projecting ` +
        `for later goals, and unallocated future surplus is not assumed.`;

    if (cashSnapshot?.investmentProjectionSource === 'summary_consolidated') {
        return `${base} Safer savings such as FDs and RDs in monthly savings are excluded from the SIP projection.`;
    }

    return base;
};

export const formatCompactFS = (amount) => {
    const abs = Math.abs(amount || 0);
    if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(2)} Cr`;
    if (abs >= 100000) return `₹${(abs / 100000).toFixed(2)} L`;
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0
    }).format(amount || 0);
};

export const buildFutureSelfReport = ({
    goals,
    cashFlowResults,
    expenseCategories,
    assetCategories,
    inflationRates,
    currentYear = new Date().getFullYear()
}) => {
    const cashSnapshot = buildCashFlowSnapshot(cashFlowResults, expenseCategories, assetCategories);
    const validGoals = getValidGoals(goals);
    const enrichedGoals = validGoals.map((g) => enrichGoal(g, currentYear));
    const goalReadiness = buildGoalReadinessSequence(enrichedGoals, cashSnapshot);

    return {
        cashSnapshot,
        enrichedGoals,
        dreamsHeadline: buildDreamsHeadline(enrichedGoals),
        incomeJourney: buildIncomeJourney(cashSnapshot, inflationRates, currentYear),
        goalReadiness,
        hasIncomeData: cashSnapshot.monthlyIncome > 0,
        hasGoals: enrichedGoals.length > 0
    };
};
