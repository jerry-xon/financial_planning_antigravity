import React from 'react';
import BreakdownIncome from '../../../../apps/web/src/components/DetailedHub/Forms/BreakdownIncome';
import CurrencyInput from '../../../../apps/web/src/components/common/CurrencyInput';
import { useFinancialPlan } from '../../lib/PartnerPlanContext';

const formatInr = (val) => {
  const num = Number(val);
  if (!num || Number.isNaN(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
};

export default function B2BBreakdownIncome() {
  const { income, setIncome, assetCategories } = useFinancialPlan();
  const swpPlans = Array.isArray(assetCategories?.investments?.swpPlans)
    ? assetCategories.investments.swpPlans
    : [];
  const linkedPlansCorpus = swpPlans.reduce(
    (sum, p) => sum + (p.fundKey === 'custom' ? (parseFloat(p.customCorpus) || 0) : (parseFloat(p.corpus) || 0)),
    0,
  );
  const swpCorpus = linkedPlansCorpus || Number(assetCategories?.investments?.swp) || 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <BreakdownIncome />

      <section
        style={{
          background: '#f0f9ff',
          borderRadius: '12px',
          padding: '1.25rem 1.5rem',
          border: '1px solid #bae6fd',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
          <h3 style={{ fontSize: '1rem', color: '#0f172a', margin: 0 }}>
            SWP Monthly Income (Systematic Withdrawal Plan)
          </h3>
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#0369a1' }}>
            Linked SWP Corpus: {formatInr(swpCorpus)}
          </span>
        </div>
        <p style={{ fontSize: '0.8rem', color: '#475569', margin: '0 0 0.9rem 0' }}>
          Synced with the Assets step. Enter the monthly SWP withdrawal received from your SWP corpus.
        </p>
        <div style={{ maxWidth: '320px' }}>
          <label style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem', display: 'block' }}>
            Monthly SWP Withdrawal (₹ / mo)
          </label>
          <CurrencyInput
            className="conversational-input"
            placeholder="0"
            value={income?.swp ?? ''}
            onValueChange={(v) =>
              setIncome((prev) => ({ ...prev, swp: v == null ? '' : String(v) }))
            }
          />
        </div>
      </section>
    </div>
  );
}
