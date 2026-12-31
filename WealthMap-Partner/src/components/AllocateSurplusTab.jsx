import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Shield,
  Droplets,
  TrendingUp,
  Save,
  Sparkles,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useFinancialPlan } from '../lib/PartnerPlanContext';
import { invokePartnerApi } from '../lib/partnerApi';
import { formatCurrency } from '../../../apps/web/src/components/CashFlowModule/CashFlowLogic';
import { resolveEmploymentType } from '../../../apps/web/src/components/DetailedFlow/employmentTypeSync';
import { getEmergencyFundAmount } from '../../../apps/web/src/components/DetailedFlow/wealthDetailSync';
import {
  calculateContingencyData,
  calculateHealthInsuranceData,
  calculateProtectionData,
} from '../../../apps/web/src/components/SummaryReport/SafetyNetLogic';
import { buildYourMoneyFlowReport } from '../../../apps/web/src/components/DetailedReport/moneyFlowLedgerLogic';
import { getRecurringMonthlyAmount } from '../../../apps/web/src/components/DetailedReport/instrumentAnalysisLogic';

const RECURRING_AVENUES = [
  { type: 'SIP', calcId: 'sip', label: 'Mutual Fund SIP', hint: 'Long-term wealth & goals (12% p.a. est.)' },
  { type: 'PPF', calcId: 'ppf', label: 'PPF', hint: 'Tax-free debt compounding (max ₹12,500/mo)' },
  { type: 'NPS', calcId: 'nps', label: 'NPS', hint: 'Retirement corpus + tax benefit' },
  { type: 'Recurring Deposit', calcId: 'rd', label: 'Recurring Deposit (RD)', hint: 'Fixed short-term monthly savings' },
];

const ONETIME_AVENUES = [
  { type: 'Lumpsum', calcId: 'lumpsum', label: 'Mutual Fund Lumpsum', hint: 'One-time investment into growth funds' },
  { type: 'Direct Equity & ETFs', calcId: 'equity', label: 'Direct Equity & ETFs', hint: 'Stocks / index ETFs' },
  { type: 'Fixed Deposit', calcId: 'fd', label: 'Fixed Deposit (FD)', hint: 'Guaranteed fixed-return deposit' },
];

const ALL_MANAGED_TYPES = new Set([
  'Liquid Mutual Fund',
  ...RECURRING_AVENUES.map((a) => a.type),
  ...ONETIME_AVENUES.map((a) => a.type),
]);

const parseAmount = (val) => {
  const n = parseFloat(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

export function AllocateSurplusTab({ client, onOpenCalculator }) {
  const {
    currentYearLedger,
    planStartMonth,
    familyMembers,
    income,
    expenseCategories,
    assetCategories,
    liabilityCategories,
    contingencyFund,
    summaryLifeCover,
    summaryHealthCover,
    hasHealthInsurance,
    hasSpouseIncome,
    policies,
    inflationRates,
    calculatorInputs,
    goals,
    investmentAllocations,
    setInvestmentAllocations,
    setGoalMappings,
    getPlanPayload,
  } = useFinancialPlan();

  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const planKey = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

  const moneyFlowReport = useMemo(
    () =>
      buildYourMoneyFlowReport({
        currentYearLedger,
        planStartMonth,
        familyMembers,
        income,
        expenseCategories,
        hasSpouseIncome,
        resolveEmploymentType,
        journeyProjections: [],
      }),
    [currentYearLedger, planStartMonth, familyMembers, income, expenseCategories, hasSpouseIncome],
  );

  const monthlySurplus = useMemo(() => {
    const idx = moneyFlowReport.meta?.currentMonth ?? now.getMonth();
    return Math.max(0, Math.round(moneyFlowReport.ledger?.unallocatedSurplus?.[idx] || 0));
  }, [moneyFlowReport, now]);

  const contingencyData = useMemo(() => {
    const emergencyCash = getEmergencyFundAmount(assetCategories, contingencyFund);
    return calculateContingencyData(expenseCategories, emergencyCash, familyMembers);
  }, [expenseCategories, assetCategories, contingencyFund, familyMembers]);

  const protectionData = useMemo(
    () =>
      calculateProtectionData(
        expenseCategories,
        summaryLifeCover,
        familyMembers,
        policies,
        income,
        inflationRates,
        calculatorInputs,
        goals,
        assetCategories,
        liabilityCategories,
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
      liabilityCategories,
    ],
  );

  const healthData = useMemo(
    () => calculateHealthInsuranceData(summaryHealthCover, hasHealthInsurance, familyMembers, policies),
    [summaryHealthCover, hasHealthInsurance, familyMembers, policies],
  );

  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const savedDrafts = useMemo(() => {
    const seeded = {};
    const recurringSet = new Set(['Liquid Mutual Fund', ...RECURRING_AVENUES.map((a) => a.type)]);
    (investmentAllocations || []).forEach((alloc) => {
      const normalizedType = alloc.type === 'RD' ? 'Recurring Deposit' : alloc.type;
      if (!ALL_MANAGED_TYPES.has(normalizedType)) return;
      const rawAmt = recurringSet.has(normalizedType)
        ? getRecurringMonthlyAmount(alloc)
        : (parseFloat(alloc.amount) || 0);
      const amt = Math.round(rawAmt);
      if (amt > 0) seeded[normalizedType] = String(amt);
    });
    return seeded;
  }, [investmentAllocations]);

  useEffect(() => {
    setDrafts(savedDrafts);
  }, [savedDrafts]);

  const hasSavedPlan = useMemo(
    () => Object.keys(savedDrafts).length > 0,
    [savedDrafts],
  );

  const hasUnsavedChanges = useMemo(() => {
    const allKeys = new Set([...Object.keys(savedDrafts), ...Object.keys(drafts)]);
    for (const key of allKeys) {
      if (parseAmount(savedDrafts[key]) !== parseAmount(drafts[key])) return true;
    }
    return false;
  }, [savedDrafts, drafts]);

  const setDraftValue = (type, raw) => {
    const cleaned = raw.replace(/[^\d]/g, '');
    setDrafts((prev) => ({ ...prev, [type]: cleaned }));
    setConfirmingClear(false);
    setStatusMsg('');
    setErrorMsg('');
  };

  const handleResetChanges = () => {
    setDrafts(savedDrafts);
    setConfirmingClear(false);
    setStatusMsg('');
    setErrorMsg('');
  };

  const handleClearPlan = async () => {
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const preserved = (investmentAllocations || []).filter((alloc) => {
        const normalizedType = alloc.type === 'RD' ? 'Recurring Deposit' : alloc.type;
        return !ALL_MANAGED_TYPES.has(normalizedType);
      });

      setInvestmentAllocations(preserved);
      setGoalMappings({});
      setDrafts({});
      setConfirmingClear(false);

      if (client?.id) {
        const payload = {
          ...getPlanPayload(),
          investmentAllocations: preserved,
          goalMappings: {},
        };
        await invokePartnerApi('update_client', {
          client_id: client.id,
          full_name: client.full_name || '',
          phone: client.phone || '',
          plan: payload,
        });
      }

      setStatusMsg('Allocation plan cleared. You can now replan from scratch.');
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to clear allocation plan.');
    } finally {
      setSaving(false);
    }
  };

  const liquidMonthly = parseAmount(drafts['Liquid Mutual Fund']);
  const recurringInvestmentMonthly = RECURRING_AVENUES.reduce(
    (sum, item) => sum + parseAmount(drafts[item.type]),
    0,
  );
  const oneTimeTotal = ONETIME_AVENUES.reduce(
    (sum, item) => sum + parseAmount(drafts[item.type]),
    0,
  );
  const totalMonthlyPlanned = liquidMonthly + recurringInvestmentMonthly;
  const remainingMonthlySurplus = monthlySurplus - totalMonthlyPlanned;
  const isOverAllocated = remainingMonthlySurplus < 0;

  const isReadOnly = !client?.id;

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const preserved = (investmentAllocations || []).filter((alloc) => {
        const normalizedType = alloc.type === 'RD' ? 'Recurring Deposit' : alloc.type;
        return !ALL_MANAGED_TYPES.has(normalizedType);
      });

      const nextManaged = [];
      if (liquidMonthly > 0) {
        nextManaged.push({
          id: `b2b-liquid-${planKey}`,
          type: 'Liquid Mutual Fund',
          amount: liquidMonthly * 12,
          frequency: 'Monthly',
          startYear: currentYear,
          startMonth: currentMonth,
          studioPlanKey: planKey,
          source: 'b2b_allocate_surplus',
        });
      }

      RECURRING_AVENUES.forEach((item) => {
        const amt = parseAmount(drafts[item.type]);
        if (amt > 0) {
          nextManaged.push({
            id: `b2b-${item.type.toLowerCase().replace(/\s+/g, '-')}-${planKey}`,
            type: item.type,
            amount: amt * 12,
            frequency: 'Monthly',
            startYear: currentYear,
            startMonth: currentMonth,
            studioPlanKey: planKey,
            source: 'b2b_allocate_surplus',
          });
        }
      });

      ONETIME_AVENUES.forEach((item) => {
        const amt = parseAmount(drafts[item.type]);
        if (amt > 0) {
          nextManaged.push({
            id: `b2b-${item.type.toLowerCase().replace(/\s+/g, '-')}-${planKey}`,
            type: item.type,
            amount: amt,
            frequency: 'One-Time',
            startYear: currentYear,
            startMonth: currentMonth,
            studioPlanKey: planKey,
            source: 'b2b_allocate_surplus',
          });
        }
      });

      const nextAllocations = [...preserved, ...nextManaged];
      setInvestmentAllocations(nextAllocations);

      if (client?.id) {
        const payload = {
          ...getPlanPayload(),
          investmentAllocations: nextAllocations,
        };
        await invokePartnerApi('update_client', {
          client_id: client.id,
          full_name: client.full_name || '',
          phone: client.phone || '',
          plan: payload,
        });
      }

      setStatusMsg('Allocation plan saved. Open "Your Money\'s Magic" to view updated goal funding.');
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to save allocation plan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="b2b-alloc-wrap">
      {/* Header & Surplus Summary */}
      <div className="b2b-alloc-hero">
        <div>
          <h2 className="b2b-alloc-title">Allocate Your Surplus</h2>
          <p className="b2b-alloc-sub">
            Plan how to deploy this month&apos;s free cash flow — address any emergency fund shortfall first, then invest the rest toward goals.
          </p>
        </div>

        <div className="b2b-alloc-kpis">
          <div className="b2b-alloc-kpi">
            <span>Monthly Free Cash Flow</span>
            <strong>{formatCurrency(monthlySurplus)}</strong>
          </div>
          <div className="b2b-alloc-kpi">
            <span>Planned Monthly</span>
            <strong>{formatCurrency(totalMonthlyPlanned)}</strong>
          </div>
          <div className={`b2b-alloc-kpi ${isOverAllocated ? 'is-danger' : 'is-good'}`}>
            <span>Remaining Monthly</span>
            <strong>{formatCurrency(remainingMonthlySurplus)}</strong>
          </div>
        </div>

        {isOverAllocated && (
          <div className="b2b-alloc-warn">
            <AlertTriangle size={16} />
            <span>
              Monthly allocations exceed available free cash flow by {formatCurrency(Math.abs(remainingMonthlySurplus))}.
            </span>
          </div>
        )}
      </div>

      {/* Step 1: Safety First */}
      <div className="b2b-alloc-card">
        <div className="b2b-alloc-card-head">
          <span className="b2b-step-pill">Step 1</span>
          <div>
            <h3>Safety First — Emergency Fund &amp; Protection Status</h3>
            <p>Address emergency reserve gaps via Liquid Mutual Funds. Term &amp; Health gaps are shown for policy review only.</p>
          </div>
        </div>

        <div className="b2b-safety-grid">
          <div className={`b2b-safety-box ${contingencyData.gap > 0 ? 'has-gap' : 'is-ok'}`}>
            <div className="b2b-safety-box-top">
              <span className="b2b-safety-title">
                <Droplets size={17} /> Emergency Fund
              </span>
              {contingencyData.gap > 0 ? (
                <span className="b2b-badge-warn">Shortfall: {formatCurrency(contingencyData.gap)}</span>
              ) : (
                <span className="b2b-badge-ok">
                  <CheckCircle2 size={14} /> Covered
                </span>
              )}
            </div>

            {contingencyData.gap > 0 ? (
              <div className="b2b-liquid-input-row">
                <label htmlFor="b2b-liquid-mf">
                  Monthly allocation to <strong>Liquid Mutual Fund</strong> (₹/mo)
                </label>
                <div className="b2b-input-actions">
                  <input
                    id="b2b-liquid-mf"
                    type="text"
                    inputMode="numeric"
                    disabled={isReadOnly}
                    value={drafts['Liquid Mutual Fund'] || ''}
                    placeholder="0"
                    onChange={(e) => setDraftValue('Liquid Mutual Fund', e.target.value)}
                  />
                  {!isReadOnly && monthlySurplus > 0 && (
                    <button
                      type="button"
                      className="b2b-quick-btn"
                      onClick={() =>
                        setDraftValue(
                          'Liquid Mutual Fund',
                          String(Math.min(contingencyData.gap, monthlySurplus)),
                        )
                      }
                    >
                      Quick Fill
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="b2b-safety-note">
                Available reserves ({formatCurrency(contingencyData.emergencyFundHave)}) meet the 6-month target.
              </p>
            )}
          </div>

          <div className="b2b-safety-box">
            <div className="b2b-safety-box-top">
              <span className="b2b-safety-title">
                <Shield size={17} /> Protection Cover Reminder
              </span>
            </div>
            <div className="b2b-protection-status-list">
              <div className="b2b-protection-status-row">
                <span>Term Life Insurance</span>
                {protectionData.hasGap ? (
                  <span className="b2b-badge-warn">Gap detected — arrange policy separately</span>
                ) : (
                  <span className="b2b-badge-ok">Covered ✓</span>
                )}
              </div>
              <div className="b2b-protection-status-row">
                <span>Health Insurance</span>
                {healthData.hasGap ? (
                  <span className="b2b-badge-warn">Gap detected — arrange policy separately</span>
                ) : (
                  <span className="b2b-badge-ok">Covered ✓</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Step 2: Put Remaining Surplus to Work */}
      <div className="b2b-alloc-card">
        <div className="b2b-alloc-card-head">
          <span className="b2b-step-pill">Step 2</span>
          <div>
            <h3>Put Surplus to Work — Investment Avenues</h3>
            <p>Allocate monthly recurring SIPs/contributions or one-time lumpsum investments.</p>
          </div>
        </div>

        <h4 className="b2b-avenue-group-title">
          <TrendingUp size={16} /> Monthly Recurring Investments (₹ / month)
        </h4>
        <div className="b2b-avenue-grid">
          {RECURRING_AVENUES.map((item) => (
            <div key={item.type} className="b2b-avenue-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <label htmlFor={`b2b-av-${item.type}`}>{item.label}</label>
                {onOpenCalculator && (
                  <button
                    type="button"
                    className="b2b-sim-link"
                    onClick={() => onOpenCalculator(item.calcId)}
                  >
                    Simulate →
                  </button>
                )}
              </div>
              <span className="b2b-avenue-hint">{item.hint}</span>
              <input
                id={`b2b-av-${item.type}`}
                type="text"
                inputMode="numeric"
                disabled={isReadOnly}
                value={drafts[item.type] || ''}
                placeholder="0"
                onChange={(e) => setDraftValue(item.type, e.target.value)}
              />
            </div>
          ))}
        </div>

        <h4 className="b2b-avenue-group-title" style={{ marginTop: '1.5rem' }}>
          <Sparkles size={16} /> One-Time / Lumpsum Investments (₹)
        </h4>
        <div className="b2b-avenue-grid">
          {ONETIME_AVENUES.map((item) => (
            <div key={item.type} className="b2b-avenue-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <label htmlFor={`b2b-av-${item.type}`}>{item.label}</label>
                {onOpenCalculator && (
                  <button
                    type="button"
                    className="b2b-sim-link"
                    onClick={() => onOpenCalculator(item.calcId)}
                  >
                    Simulate →
                  </button>
                )}
              </div>
              <span className="b2b-avenue-hint">{item.hint}</span>
              <input
                id={`b2b-av-${item.type}`}
                type="text"
                inputMode="numeric"
                disabled={isReadOnly}
                value={drafts[item.type] || ''}
                placeholder="0"
                onChange={(e) => setDraftValue(item.type, e.target.value)}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Footer Save Bar */}
      {!isReadOnly && (
        <div className="b2b-alloc-footer">
          <div className="b2b-alloc-footer-summary">
            <span>
              Monthly: <strong>{formatCurrency(totalMonthlyPlanned)}/mo</strong>
            </span>
            <span>•</span>
            <span>
              One-Time: <strong>{formatCurrency(oneTimeTotal)}</strong>
            </span>
          </div>
          <div className="b2b-alloc-footer-actions">
            {hasUnsavedChanges && (
              <button
                type="button"
                className="b2b-btn-ghost"
                disabled={saving}
                onClick={handleResetChanges}
              >
                <RotateCcw size={15} />
                Reset Changes
              </button>
            )}
            {hasSavedPlan && !confirmingClear && (
              <button
                type="button"
                className="b2b-btn-danger-outline"
                disabled={saving}
                onClick={() => setConfirmingClear(true)}
              >
                <Trash2 size={15} />
                Clear &amp; Replan
              </button>
            )}
            {confirmingClear && (
              <div className="b2b-confirm-clear">
                <span>Clear saved plan?</span>
                <button
                  type="button"
                  className="b2b-btn-danger"
                  disabled={saving}
                  onClick={handleClearPlan}
                >
                  {saving ? 'Clearing…' : 'Confirm Clear'}
                </button>
                <button
                  type="button"
                  className="b2b-btn-ghost"
                  disabled={saving}
                  onClick={() => setConfirmingClear(false)}
                >
                  Keep
                </button>
              </div>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={handleSave}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <Save size={16} />
              {saving ? 'Saving…' : 'Save Allocation Plan'}
            </button>
          </div>
        </div>
      )}

      {statusMsg && <p className="b2b-alloc-msg is-success">{statusMsg}</p>}
      {errorMsg && <p className="b2b-alloc-msg is-error">{errorMsg}</p>}

      <style>{`
        .b2b-alloc-wrap { display: flex; flex-direction: column; gap: 1.25rem; }
        .b2b-alloc-hero { padding: 1.25rem 1.5rem; border-radius: 14px; border: 1px solid #e2e8f0; background: linear-gradient(135deg, rgba(37, 99, 235, 0.05), rgba(16, 185, 129, 0.04)); }
        .b2b-alloc-title { margin: 0 0 0.3rem; font-size: 1.45rem; color: var(--text-main); }
        .b2b-alloc-sub { margin: 0 0 1rem; font-size: 0.9rem; color: var(--text-muted); }
        .b2b-alloc-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.85rem; }
        .b2b-alloc-kpi { padding: 0.85rem 1rem; border-radius: 10px; background: #fff; border: 1px solid #e2e8f0; display: flex; flex-direction: column; gap: 0.2rem; }
        .b2b-alloc-kpi span { font-size: 0.76rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
        .b2b-alloc-kpi strong { font-size: 1.2rem; font-weight: 800; color: var(--text-main); }
        .b2b-alloc-kpi.is-good strong { color: #059669; }
        .b2b-alloc-kpi.is-danger strong { color: #dc2626; }
        .b2b-alloc-warn { margin-top: 0.85rem; padding: 0.65rem 0.9rem; border-radius: 8px; background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; font-size: 0.85rem; display: flex; align-items: center; gap: 0.5rem; }

        .b2b-alloc-card { padding: 1.25rem 1.5rem; border-radius: 14px; border: 1px solid #e2e8f0; background: #fff; }
        .b2b-alloc-card-head { display: flex; align-items: flex-start; gap: 0.85rem; margin-bottom: 1.15rem; }
        .b2b-alloc-card-head h3 { margin: 0 0 0.2rem; font-size: 1.05rem; color: var(--text-main); }
        .b2b-alloc-card-head p { margin: 0; font-size: 0.84rem; color: var(--text-muted); }
        .b2b-step-pill { padding: 0.25rem 0.65rem; border-radius: 999px; background: #e0f2fe; color: #0369a1; font-size: 0.75rem; font-weight: 700; white-space: nowrap; margin-top: 2px; }

        .b2b-safety-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1rem; }
        .b2b-safety-box { padding: 1rem; border-radius: 12px; border: 1px solid #e2e8f0; background: #f8fafc; display: flex; flex-direction: column; gap: 0.75rem; }
        .b2b-safety-box.has-gap { border-color: #fed7aa; background: #fffbeb; }
        .b2b-safety-box-top { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
        .b2b-safety-title { display: inline-flex; align-items: center; gap: 0.4rem; font-weight: 700; font-size: 0.92rem; color: var(--text-main); }
        .b2b-badge-warn { font-size: 0.75rem; font-weight: 700; color: #b45309; background: #fef3c7; padding: 0.2rem 0.55rem; border-radius: 999px; }
        .b2b-badge-ok { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.75rem; font-weight: 700; color: #047857; background: #d1fae5; padding: 0.2rem 0.55rem; border-radius: 999px; }
        .b2b-safety-note { margin: 0; font-size: 0.84rem; color: var(--text-muted); }

        .b2b-liquid-input-row { display: flex; flex-direction: column; gap: 0.45rem; }
        .b2b-liquid-input-row label { font-size: 0.83rem; color: var(--text-main); }
        .b2b-input-actions { display: flex; gap: 0.5rem; align-items: center; }
        .b2b-input-actions input, .b2b-avenue-card input {
          width: 100%; padding: 0.55rem 0.75rem; border-radius: 8px;
          border: 1px solid #cbd5e1; background: #fff; font-size: 0.95rem; font-weight: 600;
        }
        .b2b-quick-btn { padding: 0.55rem 0.8rem; border-radius: 8px; border: 1px solid #0284c7; background: #fff; color: #0284c7; font-size: 0.8rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
        .b2b-quick-btn:hover { background: #f0f9ff; }

        .b2b-protection-status-list { display: flex; flex-direction: column; gap: 0.55rem; }
        .b2b-protection-status-row { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; font-size: 0.84rem; flex-wrap: wrap; }

        .b2b-avenue-group-title { margin: 0 0 0.75rem; font-size: 0.92rem; font-weight: 700; color: var(--text-main); display: flex; align-items: center; gap: 0.45rem; }
        .b2b-avenue-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.9rem; }
        .b2b-avenue-card { padding: 0.9rem; border-radius: 10px; border: 1px solid #e2e8f0; background: #f8fafc; display: flex; flex-direction: column; gap: 0.35rem; }
        .b2b-avenue-card label { font-size: 0.88rem; font-weight: 700; color: var(--text-main); }
        .b2b-sim-link { border: none; background: transparent; color: #0284c7; font-size: 0.76rem; font-weight: 700; cursor: pointer; padding: 0; white-space: nowrap; }
        .b2b-sim-link:hover { text-decoration: underline; }
        .b2b-avenue-hint { font-size: 0.76rem; color: var(--text-muted); margin-bottom: 0.25rem; }

        .b2b-alloc-footer { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; padding: 1rem 1.25rem; border-radius: 12px; border: 1px solid #e2e8f0; background: #f8fafc; }
        .b2b-alloc-footer-summary { display: flex; align-items: center; gap: 0.75rem; font-size: 0.9rem; color: var(--text-muted); }
        .b2b-alloc-footer-summary strong { color: var(--text-main); }
        .b2b-alloc-footer-actions { display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; }
        .b2b-btn-ghost { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.85rem; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; color: var(--text-main); font-size: 0.84rem; font-weight: 600; cursor: pointer; }
        .b2b-btn-ghost:hover:not(:disabled) { background: #f1f5f9; }
        .b2b-btn-danger-outline { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.85rem; border-radius: 8px; border: 1px solid #fca5a5; background: #fff; color: #dc2626; font-size: 0.84rem; font-weight: 600; cursor: pointer; }
        .b2b-btn-danger-outline:hover:not(:disabled) { background: #fef2f2; }
        .b2b-btn-danger { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.45rem 0.85rem; border-radius: 8px; border: none; background: #dc2626; color: #fff; font-size: 0.82rem; font-weight: 700; cursor: pointer; }
        .b2b-confirm-clear { display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.35rem 0.6rem; border-radius: 8px; background: #fef2f2; border: 1px solid #fecaca; font-size: 0.82rem; font-weight: 600; color: #991b1b; }
        .b2b-alloc-msg { margin: 0; font-size: 0.88rem; font-weight: 600; }
        .b2b-alloc-msg.is-success { color: #059669; }
        .b2b-alloc-msg.is-error { color: #dc2626; }
      `}</style>
    </div>
  );
}

export default AllocateSurplusTab;
