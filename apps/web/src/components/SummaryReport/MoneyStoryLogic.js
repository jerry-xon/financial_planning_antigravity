/**
 * MoneyStoryLogic.js
 * Pure calculation module for the "Your Money Story" report section.
 * No React imports — just data transformations.
 */

import { classifyWealthSnapshot, getAssetAmount, hasWealthDetailEntered, hasLiabilityDetailEntered } from '../DetailedFlow/wealthDetailSync';
import { resolveEmploymentType } from '../DetailedFlow/employmentTypeSync';
import {
    createEmptyIncomeDetail,
    getMemberDetailForProjection,
    getMemberFlatMonthlyIncome,
    isBusinessEmployment,
    isPensionerEmployment,
    isSalariedEmployment,
    shouldIncludeSpouseIncome,
} from '../DetailedFlow/incomeDetailSync';

/**
 * Classify assets into Income Assets vs Legacy Assets.
 * Retirement is tracked separately via classifyWealthSnapshot.
 */
export const classifyAssets = (assetCategories) => {
    const { legacyTotal, incomeTotal, retirementTotal, grandTotal, legacyPercent, incomePercent, retirementPercent } = classifyWealthSnapshot(assetCategories);

    const incomeBreakdown = [];
    const legacyBreakdown = [];

    if (incomeTotal > 0) incomeBreakdown.push({ category: 'Income Assets', value: incomeTotal });
    if (legacyTotal > 0) legacyBreakdown.push({ category: 'Legacy Assets', value: legacyTotal });
    if (retirementTotal > 0) incomeBreakdown.push({ category: 'Retirement Accounts', value: retirementTotal });

    return {
        incomeTotal: incomeTotal + retirementTotal,
        legacyTotal,
        retirementTotal,
        grandTotal,
        incomePercent: grandTotal > 0 ? ((incomeTotal + retirementTotal) / grandTotal) * 100 : 0,
        legacyPercent,
        retirementPercent,
        incomeBreakdown,
        legacyBreakdown,
    };
};

/**
 * Calculate unallocated surplus from cash flow results.
 * Unallocated = Surplus - Existing Savings/Investments
 */
export const calculateUnallocatedSurplus = (cashFlowResults) => {
    const surplus = cashFlowResults.surplus || 0;
    const totalSavings = cashFlowResults.totalSavings || 0;
    const unallocated = surplus - totalSavings;
    return {
        surplus,
        totalSavings,
        unallocated,
        yearlyUnallocated: unallocated * 12
    };
};

/**
 * Calculate owned vs financed percentage.
 */
export const calculateOwnedVsFinanced = (totalAssets, totalLiabilities) => {
    const total = totalAssets + totalLiabilities;
    if (total === 0) return { ownedPercent: 100, financedPercent: 0 };
    const ownedPercent = (totalAssets / (totalAssets + totalLiabilities)) * 100;
    const financedPercent = 100 - ownedPercent;
    return { ownedPercent, financedPercent };
};

/**
 * Compute SIP projection using future value of annuity formula.
 * FV = P × [((1 + r)^n - 1) / r] × (1 + r)
 * @param {number} monthlyAmount - Monthly SIP amount
 * @param {number} annualRate - Annual expected return rate (e.g. 12 for 12%)
 * @param {number} years - Investment duration in years
 */
export const computeSIPProjection = (monthlyAmount, annualRate = 12, years = 10) => {
    if (monthlyAmount <= 0 || years <= 0) return { futureValue: 0, totalInvested: 0, wealthGained: 0 };
    
    const r = (annualRate / 100) / 12; // Monthly rate
    const n = years * 12; // Total months
    const totalInvested = monthlyAmount * n;
    
    // FV of annuity due (invested at beginning of each month)
    const futureValue = monthlyAmount * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
    const wealthGained = futureValue - totalInvested;

    return {
        futureValue: Math.round(futureValue),
        totalInvested: Math.round(totalInvested),
        wealthGained: Math.round(wealthGained),
        monthlyAmount,
        annualRate,
        years
    };
};

/**
 * Build waterfall chart data from cash flow results.
 * Shows Income → -Expenses → -EMIs → -Savings → = Unallocated Surplus
 */
export const buildWaterfallData = (cashFlowResults) => {
    const income = cashFlowResults.totalIncome || 0;
    const household = cashFlowResults.categorySums?.household || 0;
    const emi = cashFlowResults.categorySums?.emi || 0;
    const insurance = cashFlowResults.categorySums?.insurance || 0;
    const savings = cashFlowResults.totalSavings || 0;
    const unallocated = income - household - emi - insurance - savings;

    return [
        {
            name: 'Income',
            value: income,
            fill: '#10B981',
            base: 0,
            top: income
        },
        {
            name: 'Household',
            value: household,
            fill: '#EF4444',
            base: income - household,
            top: income
        },
        {
            name: 'EMIs',
            value: emi,
            fill: '#F59E0B',
            base: income - household - emi,
            top: income - household
        },
        {
            name: 'Insurance',
            value: insurance,
            fill: '#8B5CF6',
            base: income - household - emi - insurance,
            top: income - household - emi
        },
        {
            name: 'Savings',
            value: savings,
            fill: '#6366F1',
            base: income - household - emi - insurance - savings,
            top: income - household - emi - insurance
        },
        {
            name: 'Surplus',
            value: Math.max(0, unallocated),
            fill: '#00A9F2',
            base: 0,
            top: Math.max(0, unallocated)
        }
    ];
};

const ASSET_SUBITEM_META = {
    realEstate: {
        residential: { label: 'Residential Property' },
        secondProperty: { label: 'Second Property' },
        landPlot: { label: 'Land / Plot' },
    },
    cash: {
        savings: { label: 'Bank Savings' },
        cashInHand: { label: 'Cash in Hand' },
    },
    investments: {
        mutualFunds: { label: 'Mutual Funds', calculatorId: 'sip' },
        equity: { label: 'Equity / Stocks', calculatorId: 'equity' },
        fixedDeposit: { label: 'Fixed Deposits', calculatorId: 'fd' },
        recurringDeposit: { label: 'Recurring Deposits', calculatorId: 'rd' },
        swp: { label: 'SWP Corpus', calculatorId: 'swp' },
    },
    retirement: {
        epf: { label: 'EPF' },
        ppf: { label: 'PPF', calculatorId: 'ppf' },
        nps: { label: 'NPS', calculatorId: 'nps' },
    },
    insurance: {
        savingPlans: { label: 'Saving Plans' },
        ulip: { label: 'ULIP' },
    },
    valuables: {
        gold: { label: 'Gold' },
        art: { label: 'Art & Collectibles' },
    },
    vehicles: {
        idv: { label: 'Vehicles (IDV)' },
    },
    others: {
        other: { label: 'Other Assets' },
    },
};

/**
 * Build asset breakdown data for visualization.
 * Groups by major category with percentage and sub-item bifurcation.
 */
const buildDetailAssetBreakdownData = (assetCategories, totalAssets) => {
    const categories = [
        { key: 'realEstate', label: 'Real Estate', color: '#6366F1' },
        { key: 'cash', label: 'Bank Savings', color: '#10B981' },
        { key: 'investments', label: 'Investments', color: '#00A9F2' },
        { key: 'retirement', label: 'Retirement', color: '#F59E0B' },
        { key: 'insurance', label: 'Insurance', color: '#8B5CF6' },
        { key: 'valuables', label: 'Gold & Valuables', color: '#EC4899' },
        { key: 'vehicles', label: 'Vehicles', color: '#64748B' },
        { key: 'others', label: 'Others', color: '#94A3B8' }
    ];

    return categories.map(cat => {
        const items = assetCategories[cat.key];
        if (!items || typeof items !== 'object') return null;
        const subMeta = ASSET_SUBITEM_META[cat.key] || {};
        const children = Array.isArray(items)
            ? items
                .map((item) => ({ name: item.label || 'Other', value: parseFloat(item.value) || 0 }))
                .filter((c) => c.value > 0)
            : Object.entries(items)
                .map(([itemKey, val]) => {
                    const meta = subMeta[itemKey];
                    if (!meta) return null;
                    return {
                        name: meta.label,
                        value: getAssetAmount(val),
                        ...(meta.calculatorId ? { calculatorId: meta.calculatorId } : {}),
                    };
                })
                .filter((c) => c && c.value > 0)
                .sort((a, b) => b.value - a.value);

        const total = Array.isArray(items)
            ? items.reduce((sum, item) => sum + (parseFloat(item.value) || 0), 0)
            : Object.values(items).reduce((sum, val) => sum + getAssetAmount(val), 0);
        if (total <= 0) return null;
        return {
            name: cat.label,
            value: total,
            percentage: Math.round((total / totalAssets) * 100),
            color: cat.color,
            children,
        };
    }).filter(Boolean).sort((a, b) => b.value - a.value);
};

/** Fallback breakdown from summary-flow snapshot fields when detail fields are blank. */
function buildSummaryAssetBreakdownData(assetCategories, totalAssets) {
    const snapshots = [
        { key: 'summaryPortfolioValue', label: 'Investments', color: '#00A9F2' },
        { key: 'summaryLiquidCash', label: 'Bank Savings', color: '#10B981' },
        { key: 'summaryRealEstateAssets', label: 'Real Estate', color: '#6366F1' },
    ];

    return snapshots
        .map((snap) => {
            const value = getAssetAmount(assetCategories[snap.key]);
            if (value <= 0) return null;
            return {
                name: snap.label,
                value,
                percentage: Math.round((value / totalAssets) * 100),
                color: snap.color,
            };
        })
        .filter(Boolean)
        .sort((a, b) => b.value - a.value);
}

export const buildAssetBreakdownData = (assetCategories, totalAssets) => {
    if (totalAssets <= 0) return [];

    if (!hasWealthDetailEntered(assetCategories)) {
        const summaryData = buildSummaryAssetBreakdownData(assetCategories, totalAssets);
        if (summaryData.length > 0) return summaryData;
    }

    const detailBreakdown = buildDetailAssetBreakdownData(assetCategories, totalAssets);
    if (detailBreakdown.length > 0) return detailBreakdown;
    return buildSummaryAssetBreakdownData(assetCategories, totalAssets);
};

/**
 * Build liability breakdown data for visualization.
 */
export const buildLiabilityBreakdownData = (liabilityCategories, totalLiabilities) => {
    if (totalLiabilities <= 0) return [];

    const labels = {
        home: 'Home Loan',
        personal: 'Personal Loan',
        car: 'Car Loan',
        twoWheeler: 'Two-Wheeler Loan',
        education: 'Education Loan',
        otherEmis: 'Other EMIs',
        creditCard: 'Credit Card Dues'
    };

    const calcByKey = {
        home: 'homeLoan',
        personal: 'personalLoan',
        car: 'carLoan',
        twoWheeler: 'twoWheelerLoan',
        education: 'educationLoan',
    };

    const result = [];
    const loans = liabilityCategories.loans || {};

    Object.entries(loans).forEach(([key, value]) => {
        const amount = getAssetAmount(value);
        if (amount > 0) {
            result.push({
                name: labels[key] || key,
                value: amount,
                percentage: Math.round((amount / totalLiabilities) * 100),
                ...(calcByKey[key] ? { calculatorId: calcByKey[key] } : {}),
            });
        }
    });

    // Custom liabilities
    if (Array.isArray(liabilityCategories.custom)) {
        liabilityCategories.custom.forEach(item => {
            const amount = parseFloat(item.value) || 0;
            if (amount > 0) {
                result.push({
                    name: item.label || 'Other',
                    value: amount,
                    percentage: Math.round((amount / totalLiabilities) * 100)
                });
            }
        });
    }

    if (result.length > 0) return result.sort((a, b) => b.value - a.value);

    if (!hasLiabilityDetailEntered(liabilityCategories)) {
        const snapshots = [
            { key: 'summaryOutstandingLoans', label: 'Outstanding Loans' },
            { key: 'summaryCreditCardDues', label: 'Credit Card Dues' },
            { key: 'summaryOtherPayables', label: 'Other Payables' },
        ];
        snapshots.forEach((snap) => {
            const amount = getAssetAmount(liabilityCategories[snap.key]);
            if (amount > 0) {
                result.push({
                    name: snap.label,
                    value: amount,
                    percentage: Math.round((amount / totalLiabilities) * 100),
                });
            }
        });
    }

    return result.sort((a, b) => b.value - a.value);
};

/**
 * Build itemized Income Assets vs Legacy Assets lists matching classifyWealthSnapshot.
 */
export const buildIncomeVsLegacyDetails = (assetCategories = {}) => {
    const { incomeTotal, legacyTotal, retirementTotal } = classifyWealthSnapshot(assetCategories);
    const combinedIncomeTotal = incomeTotal + retirementTotal;

    const toBucketItems = (entries, bucketTotal) => (
        entries
            .filter((item) => item.value > 0)
            .map((item) => ({
                ...item,
                percentage: bucketTotal > 0 ? Math.round((item.value / bucketTotal) * 100) : 0,
            }))
            .sort((a, b) => b.value - a.value)
    );

    if (!hasWealthDetailEntered(assetCategories)) {
        const portfolio = getAssetAmount(assetCategories.summaryPortfolioValue);
        const liquid = getAssetAmount(assetCategories.summaryLiquidCash);
        const realEstate = getAssetAmount(assetCategories.summaryRealEstateAssets);
        if (portfolio + liquid + realEstate > 0) {
            return {
                incomeItems: toBucketItems(
                    [
                        { name: 'Portfolio Value (Summary)', value: portfolio },
                        { name: 'Liquid Cash (Summary)', value: liquid },
                    ],
                    combinedIncomeTotal,
                ),
                legacyItems: toBucketItems(
                    [{ name: 'Real Estate Assets (Summary)', value: realEstate }],
                    legacyTotal,
                ),
            };
        }
    }

    let incomeEntries = [
        { name: 'Equity / Stocks', value: getAssetAmount(assetCategories.investments?.equity) },
        { name: 'Mutual Funds', value: getAssetAmount(assetCategories.investments?.mutualFunds) },
        { name: 'Fixed Deposits', value: getAssetAmount(assetCategories.investments?.fixedDeposit) },
        { name: 'SWP Corpus', value: getAssetAmount(assetCategories.investments?.swp) },
        { name: 'ULIP', value: getAssetAmount(assetCategories.insurance?.ulip) },
        { name: 'Bank Savings', value: getAssetAmount(assetCategories.cash?.savings) },
        { name: 'Cash in Hand', value: getAssetAmount(assetCategories.cash?.cashInHand) },
        { name: 'Land / Plot', value: getAssetAmount(assetCategories.realEstate?.landPlot) },
        { name: 'EPF', value: getAssetAmount(assetCategories.retirement?.epf) },
        { name: 'PPF', value: getAssetAmount(assetCategories.retirement?.ppf) },
        { name: 'NPS', value: getAssetAmount(assetCategories.retirement?.nps) },
    ];

    if (incomeEntries.every((e) => e.value === 0)) {
        incomeEntries = [
            { name: 'Portfolio Value (Summary)', value: getAssetAmount(assetCategories.summaryPortfolioValue) },
            { name: 'Liquid Cash (Summary)', value: getAssetAmount(assetCategories.summaryLiquidCash) },
        ];
    }

    let legacyEntries = [
        { name: 'Residential Property', value: getAssetAmount(assetCategories.realEstate?.residential) },
        { name: 'Second Property', value: getAssetAmount(assetCategories.realEstate?.secondProperty) },
        { name: 'Vehicles (IDV)', value: getAssetAmount(assetCategories.vehicles?.idv) },
        { name: 'Gold', value: getAssetAmount(assetCategories.valuables?.gold) },
        { name: 'Art & Collectibles', value: getAssetAmount(assetCategories.valuables?.art) },
        ...(Array.isArray(assetCategories.custom)
            ? assetCategories.custom.map((c) => ({
                name: c?.label || 'Other Asset',
                value: getAssetAmount(c?.value),
            }))
            : []),
    ];

    if (legacyEntries.every((e) => e.value === 0)) {
        legacyEntries = [
            { name: 'Real Estate Assets (Summary)', value: getAssetAmount(assetCategories.summaryRealEstateAssets) },
        ];
    }

    return {
        incomeItems: toBucketItems(incomeEntries, combinedIncomeTotal),
        legacyItems: toBucketItems(legacyEntries, legacyTotal),
    };
};

/**
 * Build itemized monthly income breakdown for Self, Spouse, and Family/Other.
 */
export const buildIncomeBreakdownItems = (income = {}, familyMembers = [], hasSpouseIncome) => {
    const items = [];
    const selfMember = familyMembers?.find((m) => m.relation?.toLowerCase() === 'self');
    const spouseMember = familyMembers?.find((m) => m.relation?.toLowerCase() === 'spouse');
    const includeSpouse = shouldIncludeSpouseIncome(spouseMember, hasSpouseIncome, income);

    const pushMemberItems = (prefixLabel, memberKey, employmentType) => {
        const detail = { ...createEmptyIncomeDetail(), ...getMemberDetailForProjection(income, memberKey, employmentType) };
        const parse = (v) => parseFloat(v) || 0;

        if (isBusinessEmployment(employmentType)) {
            if (parse(detail.takeHomeProfit) > 0) {
                items.push({ name: `${prefixLabel} — Take-Home Profit`, value: parse(detail.takeHomeProfit) });
            }
            if (parse(detail.passiveIncome) > 0) {
                items.push({ name: `${prefixLabel} — Passive Income`, value: parse(detail.passiveIncome) });
            }
        } else if (isPensionerEmployment(employmentType)) {
            if (parse(detail.netPension) > 0) {
                items.push({ name: `${prefixLabel} — Net Pension`, value: parse(detail.netPension) });
            }
        } else {
            const label = isSalariedEmployment(employmentType) ? 'In-Hand Salary' : 'Primary Income';
            if (parse(detail.inHandSalary) > 0) {
                items.push({ name: `${prefixLabel} — ${label}`, value: parse(detail.inHandSalary) });
            }
        }

        (detail.otherIncome || []).forEach((other, idx) => {
            const amt = parse(other?.amount);
            if (amt > 0) {
                const otherLabel = other?.name?.trim() || `Other Income #${idx + 1}`;
                items.push({ name: `${prefixLabel} — ${otherLabel}`, value: amt });
            }
        });
    };

    if (selfMember) {
        pushMemberItems('Self', 'self', resolveEmploymentType(selfMember));
        if (includeSpouse) {
            pushMemberItems('Spouse', 'spouse', spouseMember ? resolveEmploymentType(spouseMember) : 'Private Sector');
        }
    } else {
        const selfTotal = getMemberFlatMonthlyIncome(income, 'self');
        if (selfTotal > 0) items.push({ name: 'Self Income', value: selfTotal });
        if (includeSpouse) {
            const spouseTotal = getMemberFlatMonthlyIncome(income, 'spouse');
            if (spouseTotal > 0) items.push({ name: 'Spouse Income', value: spouseTotal });
        }
    }

    const familyExtra = parseFloat(income.family) || 0;
    if (familyExtra > 0) {
        items.push({ name: 'Family / Additional Income', value: familyExtra });
    }

    const swpExtra = parseFloat(income.swp) || 0;
    if (swpExtra > 0) {
        items.push({ name: 'SWP Monthly Income', value: swpExtra, calculatorId: 'swp' });
    }

    return items;
};

/**
 * Format number in Indian style with lakhs/crores abbreviation.
 */
export const formatCompact = (amount) => {
    if (amount >= 10000000) {
        return `₹${(amount / 10000000).toFixed(2)} Cr`;
    } else if (amount >= 100000) {
        return `₹${(amount / 100000).toFixed(2)} L`;
    }
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0
    }).format(amount);
};
