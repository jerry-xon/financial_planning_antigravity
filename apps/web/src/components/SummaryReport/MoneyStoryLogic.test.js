import { describe, it, expect } from 'vitest';
import {
    classifyAssets,
    buildIncomeVsLegacyDetails,
    buildIncomeBreakdownItems,
} from './MoneyStoryLogic';

describe('MoneyStoryLogic', () => {
    it('buildIncomeVsLegacyDetails matches classifyAssets totals for detailed assets', () => {
        const assetCategories = {
            realEstate: { residential: '5000000', landPlot: '1000000' },
            investments: { equity: '800000', mutualFunds: '1200000', fixedDeposit: '500000' },
            cash: { savings: '200000' },
            retirement: { epf: '300000' },
            valuables: { gold: '400000' },
            vehicles: { idv: '600000' },
        };

        const classified = classifyAssets(assetCategories);
        const details = buildIncomeVsLegacyDetails(assetCategories);

        const incomeSum = details.incomeItems.reduce((s, item) => s + item.value, 0);
        const legacySum = details.legacyItems.reduce((s, item) => s + item.value, 0);

        expect(incomeSum).toBe(classified.incomeTotal);
        expect(legacySum).toBe(classified.legacyTotal);
        expect(details.incomeItems.map((i) => i.name)).toContain('Mutual Funds');
        expect(details.incomeItems.map((i) => i.name)).toContain('EPF');
        expect(details.legacyItems.map((i) => i.name)).toContain('Residential Property');
        expect(details.legacyItems.map((i) => i.name)).toContain('Gold');
    });

    it('buildIncomeVsLegacyDetails handles summary snapshot assets', () => {
        const assetCategories = {
            summaryPortfolioValue: '1500000',
            summaryLiquidCash: '500000',
            summaryRealEstateAssets: '3000000',
        };

        const classified = classifyAssets(assetCategories);
        const details = buildIncomeVsLegacyDetails(assetCategories);

        expect(details.incomeItems.reduce((s, i) => s + i.value, 0)).toBe(classified.incomeTotal);
        expect(details.legacyItems.reduce((s, i) => s + i.value, 0)).toBe(classified.legacyTotal);
    });

    it('buildIncomeBreakdownItems lists self, spouse, and family income streams', () => {
        const familyMembers = [
            { relation: 'Self', employmentType: 'Private Sector' },
            { relation: 'Spouse', employmentType: 'Business Owner', isSpouseWorking: true },
        ];
        const income = {
            selfDetail: { inHandSalary: '100000', otherIncome: [{ name: 'Rent', amount: '15000' }] },
            spouseDetail: { takeHomeProfit: '75000', passiveIncome: '5000', otherIncome: [] },
            family: '10000',
        };

        const items = buildIncomeBreakdownItems(income, familyMembers, true);
        const total = items.reduce((s, item) => s + item.value, 0);

        expect(total).toBe(205000);
        expect(items).toEqual([
            { name: 'Self — In-Hand Salary', value: 100000 },
            { name: 'Self — Rent', value: 15000 },
            { name: 'Spouse — Take-Home Profit', value: 75000 },
            { name: 'Spouse — Passive Income', value: 5000 },
            { name: 'Family / Additional Income', value: 10000 },
        ]);
    });
});
