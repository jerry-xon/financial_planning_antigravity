import React, { useMemo, useState, useCallback } from 'react';
import { Plus, Trash2, Edit2, TrendingUp, ArrowUpRight } from 'lucide-react';
import { useFinancialPlan } from '../../lib/PartnerPlanContext';
import InvestmentDetailsModal from '../../../../apps/web/src/components/CashFlowModule/InvestmentDetailsModal';
import CurrencyInput from '../../../../apps/web/src/components/common/CurrencyInput';

const formatInr = (val) => {
  const num = Number(val);
  if (!num || Number.isNaN(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
};

const toStored = (v) => (v == null ? '' : String(v));

const computeHoldingValue = (item) => {
  if (!item || typeof item !== 'object') return 0;
  const units = parseFloat(item.units);
  const nav = parseFloat(item.latestNav);
  if (Number.isFinite(units) && units > 0 && Number.isFinite(nav) && nav > 0) {
    return units * nav;
  }
  const manual = parseFloat(item.currentValue);
  return Number.isFinite(manual) && manual > 0 ? manual : 0;
};

const CurrencyField = ({ label, value, onChange, placeholder = '0', readOnly, onClick }) => (
  <div style={{ marginBottom: '1rem' }}>
    <label style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.4rem', display: 'block' }}>
      {label}
    </label>
    <CurrencyInput
      className="conversational-input"
      placeholder={placeholder}
      value={value ?? ''}
      readOnly={readOnly}
      onClick={onClick}
      onValueChange={(v) => {
        if (!readOnly && onChange) onChange(toStored(v));
      }}
      style={readOnly ? { cursor: 'pointer', background: '#f8fafc', fontWeight: 600 } : undefined}
    />
  </div>
);

const CASH_EQUITY_FIELDS = [
  { category: 'cash', key: 'savings', label: 'Bank Savings' },
  { category: 'cash', key: 'cashInHand', label: 'Cash-in-hand' },
  { category: 'realEstate', key: 'landPlot', label: 'Land / Plot (Investment)' },
];

const LEGACY_FIELDS = [
  { category: 'realEstate', key: 'residential', label: 'Residential House' },
  { category: 'realEstate', key: 'secondProperty', label: 'Second Property' },
  { category: 'vehicles', key: 'idv', label: 'Vehicles (IDV)' },
  { category: 'valuables', key: 'gold', label: 'Gold Jewellery' },
  { category: 'valuables', key: 'art', label: 'Art / Collectibles' },
];

const RETIREMENT_FIELDS = [
  { category: 'retirement', key: 'epf', label: 'EPF' },
  { category: 'retirement', key: 'ppf', label: 'PPF' },
  { category: 'retirement', key: 'nps', label: 'NPS' },
];

const B2BBreakdownAssets = ({ onOpenMutualFunds, onOpenStocks }) => {
  const { income, setIncome, assetCategories, setAssetCategories } = useFinancialPlan();
  const [activeFdModal, setActiveFdModal] = useState(null);

  const handleAssetChange = useCallback(
    (category, key, value) => {
      setAssetCategories((prev) => ({
        ...prev,
        [category]: { ...(prev[category] || {}), [key]: value },
      }));
    },
    [setAssetCategories],
  );

  const rawFd = assetCategories.investments?.fixedDeposit;
  const fdInstances = useMemo(
    () => (Array.isArray(rawFd) ? rawFd : rawFd ? [rawFd] : []),
    [rawFd],
  );

  const openFd = useCallback((index) => {
    setActiveFdModal({ index });
  }, []);

  const addFd = useCallback(() => {
    const nextIndex = fdInstances.length;
    setAssetCategories((prev) => ({
      ...prev,
      investments: {
        ...(prev.investments || {}),
        fixedDeposit: [...fdInstances, ''],
      },
    }));
    setActiveFdModal({ index: nextIndex });
  }, [fdInstances, setAssetCategories]);

  const handleFdSave = useCallback(
    (configuredData) => {
      if (!activeFdModal) return;
      const { index } = activeFdModal;
      setAssetCategories((prev) => {
        const raw = prev.investments?.fixedDeposit;
        const arr = Array.isArray(raw) ? [...raw] : raw ? [raw] : [];
        arr[index] = configuredData;
        return {
          ...prev,
          investments: { ...(prev.investments || {}), fixedDeposit: arr },
        };
      });
      setActiveFdModal(null);
    },
    [activeFdModal, setAssetCategories],
  );

  const activeFdInitialData = activeFdModal ? fdInstances[activeFdModal.index] : null;

  const addCustomAsset = useCallback(() => {
    setAssetCategories((prev) => ({
      ...prev,
      custom: [...(Array.isArray(prev.custom) ? prev.custom : []), { label: '', value: '' }],
    }));
  }, [setAssetCategories]);

  const updateCustomAsset = useCallback(
    (index, field, val) => {
      setAssetCategories((prev) => {
        const custom = Array.isArray(prev.custom) ? [...prev.custom] : [];
        custom[index] = { ...(custom[index] || {}), [field]: val };
        return { ...prev, custom };
      });
    },
    [setAssetCategories],
  );

  const removeCustomAsset = useCallback(
    (index) => {
      setAssetCategories((prev) => {
        const custom = Array.isArray(prev.custom) ? [...prev.custom] : [];
        custom.splice(index, 1);
        return { ...prev, custom };
      });
    },
    [setAssetCategories],
  );

  const investments = assetCategories.investments || {};
  const breakdown = investments.mutualFundsBreakdown || {};
  const mfConfig = investments.mutualFundsConfig || {};
  const isPendingApproval = mfConfig.investsInMutualFunds === false && mfConfig.approvedByClient !== true;

  const sipCorpusTotal = useMemo(
    () => (Array.isArray(breakdown.sip) ? breakdown.sip.reduce((s, h) => s + computeHoldingValue(h), 0) : 0),
    [breakdown.sip],
  );
  const lumpsumTotal = useMemo(
    () => (Array.isArray(breakdown.lumpsum) ? breakdown.lumpsum.reduce((s, h) => s + computeHoldingValue(h), 0) : 0),
    [breakdown.lumpsum],
  );
  const totalMfPortfolio = Number(investments.mutualFunds) || (sipCorpusTotal + lumpsumTotal);
  const equityHoldings = Array.isArray(investments.equityHoldings) ? investments.equityHoldings : [];
  const totalEquityPortfolio = Number(investments.equity) || 0;

  const availableSwpFunds = useMemo(() => {
    const list = [];
    (Array.isArray(breakdown.sip) ? breakdown.sip : []).forEach((h, idx) => {
      const corpus = computeHoldingValue(h);
      const name = h?.schemeName || h?.fundName || `Mutual Fund SIP #${idx + 1}`;
      if (corpus > 0 || h?.schemeName) {
        list.push({ fundKey: `sip-${idx}`, fundName: name, corpus });
      }
    });
    (Array.isArray(breakdown.lumpsum) ? breakdown.lumpsum : []).forEach((h, idx) => {
      const corpus = computeHoldingValue(h);
      const name = h?.schemeName || h?.fundName || `Mutual Fund Lumpsum #${idx + 1}`;
      if (corpus > 0 || h?.schemeName) {
        list.push({ fundKey: `lumpsum-${idx}`, fundName: name, corpus });
      }
    });
    return list;
  }, [breakdown.sip, breakdown.lumpsum]);

  const swpPlans = Array.isArray(investments.swpPlans) ? investments.swpPlans : [];

  const updateSwpPlans = (nextPlans) => {
    handleAssetChange('investments', 'swpPlans', nextPlans);
    const customCorpusTotal = nextPlans
      .filter((p) => p.fundKey === 'custom')
      .reduce((sum, p) => sum + (parseFloat(p.customCorpus) || 0), 0);
    handleAssetChange('investments', 'swp', customCorpusTotal > 0 ? String(Math.round(customCorpusTotal)) : '');

    const totalMonthlySwp = nextPlans.reduce(
      (sum, p) => sum + (parseFloat(p.monthlyWithdrawal) || 0),
      0,
    );
    setIncome((prev) => ({
      ...prev,
      swp: totalMonthlySwp > 0 ? String(Math.round(totalMonthlySwp)) : '',
    }));
  };

  const addSwpPlan = () => {
    const firstFund = availableSwpFunds[0];
    updateSwpPlans([
      ...swpPlans,
      {
        id: `swp-${Date.now()}`,
        fundKey: firstFund ? firstFund.fundKey : 'custom',
        fundName: firstFund ? firstFund.fundName : 'Other / Custom Fund',
        corpus: firstFund ? firstFund.corpus : 0,
        customCorpus: '',
        monthlyWithdrawal: '',
      },
    ]);
  };

  const updateSwpRow = (idx, patch) => {
    const next = swpPlans.map((row, i) => (i === idx ? { ...row, ...patch } : row));
    updateSwpPlans(next);
  };

  const removeSwpRow = (idx) => {
    updateSwpPlans(swpPlans.filter((_, i) => i !== idx));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', paddingBottom: '2rem' }}>
      {/* CASH & INVESTMENTS */}
      <section style={{ background: '#fff', borderRadius: '12px', padding: '1.5rem', border: '1px solid #eaeaea' }}>
        <h3 style={{ fontSize: '1.1rem', color: '#111', margin: '0 0 1.5rem 0' }}>Cash &amp; Investments</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          {CASH_EQUITY_FIELDS.map(({ category, key, label }) => (
            <CurrencyField
              key={key}
              label={label}
              value={assetCategories[category]?.[key] || ''}
              onChange={(val) => handleAssetChange(category, key, val)}
            />
          ))}
        </div>

        {/* ── Read-Only Summary: Equity Investments (Managed in 7. Stocks / ETFs) ── */}
        <div
          style={{
            marginTop: '0.75rem',
            padding: '0.9rem 1rem',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            background: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <TrendingUp size={16} style={{ color: 'var(--primary)' }} />
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
                Equity Investments (Stocks, ETFs)
              </span>
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
              {equityHoldings.length > 0
                ? `${equityHoldings.length} holding${equityHoldings.length > 1 ? 's' : ''} • Managed in Stocks / ETFs tab`
                : 'Managed in the Stocks / ETFs tab'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--primary)' }}>
              {formatInr(totalEquityPortfolio)}
            </div>
            {onOpenStocks && (
              <button
                type="button"
                onClick={onOpenStocks}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.35rem 0.7rem',
                  borderRadius: '7px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: 'var(--primary)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Manage in Stocks / ETFs <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>

        {/* ── Read-Only Summary: Mutual Funds Portfolio (Managed in 6. Mutual Funds) ── */}
        <div
          style={{
            marginTop: '0.75rem',
            padding: '0.9rem 1rem',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            background: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <TrendingUp size={16} style={{ color: 'var(--primary)' }} />
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
                Mutual Funds Portfolio (SIP + Lumpsum)
              </span>
              {isPendingApproval && (
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    background: '#fef3c7',
                    color: '#92400e',
                    padding: '0.12rem 0.5rem',
                    borderRadius: '999px',
                  }}
                >
                  Pending client approval
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
              SIP: {formatInr(sipCorpusTotal)} + Lumpsum: {formatInr(lumpsumTotal)} = Total: {formatInr(totalMfPortfolio)}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--primary)' }}>
              {formatInr(totalMfPortfolio)}
            </div>
            {onOpenMutualFunds && (
              <button
                type="button"
                onClick={onOpenMutualFunds}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.35rem 0.7rem',
                  borderRadius: '7px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: 'var(--primary)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Manage in Mutual Funds <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>

        {/* ── SWP (Systematic Withdrawal Plan): Select from Invested Funds ── */}
        <div
          style={{
            marginTop: '1rem',
            padding: '1rem',
            border: '1px solid #bae6fd',
            borderRadius: '10px',
            background: '#f0f9ff',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
              SWP (Systematic Withdrawal Plan)
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={addSwpPlan}
              style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
            >
              <Plus size={14} style={{ marginRight: '0.25rem', verticalAlign: 'middle' }} /> Add SWP Fund
            </button>
          </div>
          <p style={{ fontSize: '0.78rem', color: '#475569', margin: '0 0 0.85rem 0' }}>
            Select invested Mutual Fund scheme(s) from which SWP withdrawals are made. Existing MF corpus is not double-counted in Assets; total monthly withdrawal is added to Income.
          </p>

          {swpPlans.length === 0 ? (
            <p style={{ fontSize: '0.82rem', color: '#64748b', margin: 0 }}>
              No SWP plans configured. Click &ldquo;Add SWP Fund&rdquo; to link an invested fund.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {swpPlans.map((row, idx) => (
                <div
                  key={row.id || idx}
                  style={{
                    padding: '0.75rem',
                    borderRadius: '8px',
                    background: '#fff',
                    border: '1px solid #cbd5e1',
                    display: 'grid',
                    gridTemplateColumns: row.fundKey === 'custom'
                      ? 'minmax(180px, 1.4fr) minmax(130px, 1fr) minmax(130px, 1fr) auto'
                      : 'minmax(200px, 1.6fr) minmax(150px, 1fr) auto',
                    gap: '0.75rem',
                    alignItems: 'end',
                  }}
                >
                  <div>
                    <label style={{ fontSize: '0.76rem', fontWeight: 600, display: 'block', marginBottom: '0.25rem' }}>
                      Invested Fund
                    </label>
                    <select
                      className="conversational-input"
                      value={row.fundKey || 'custom'}
                      onChange={(e) => {
                        const selectedKey = e.target.value;
                        const matched = availableSwpFunds.find((f) => f.fundKey === selectedKey);
                        updateSwpRow(idx, {
                          fundKey: selectedKey,
                          fundName: matched ? matched.fundName : 'Other / Custom Fund',
                          corpus: matched ? matched.corpus : 0,
                          ...(selectedKey !== 'custom' ? { customCorpus: '' } : {}),
                        });
                      }}
                      style={{ width: '100%', padding: '0.5rem 0.6rem', fontSize: '0.85rem' }}
                    >
                      {availableSwpFunds.map((f) => (
                        <option key={f.fundKey} value={f.fundKey}>
                          {f.fundName} ({formatInr(f.corpus)})
                        </option>
                      ))}
                      <option value="custom">Other / Custom Fund</option>
                    </select>
                  </div>

                  {row.fundKey === 'custom' && (
                    <div>
                      <label style={{ fontSize: '0.76rem', fontWeight: 600, display: 'block', marginBottom: '0.25rem' }}>
                        Custom Corpus (₹)
                      </label>
                      <CurrencyInput
                        className="conversational-input"
                        placeholder="0"
                        value={row.customCorpus ?? ''}
                        onValueChange={(v) => updateSwpRow(idx, { customCorpus: toStored(v) })}
                      />
                    </div>
                  )}

                  <div>
                    <label style={{ fontSize: '0.76rem', fontWeight: 600, display: 'block', marginBottom: '0.25rem' }}>
                      Monthly Withdrawal (₹/mo)
                    </label>
                    <CurrencyInput
                      className="conversational-input"
                      placeholder="0"
                      value={row.monthlyWithdrawal ?? ''}
                      onValueChange={(v) => updateSwpRow(idx, { monthlyWithdrawal: toStored(v) })}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => removeSwpRow(idx)}
                    aria-label="Remove SWP row"
                    style={{
                      border: '1px solid #fecaca',
                      background: '#fef2f2',
                      color: '#dc2626',
                      borderRadius: '8px',
                      padding: '0.5rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Fixed Deposits (FD) */}
        <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid #eaeaea' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h4 style={{ fontSize: '0.95rem', margin: 0, fontWeight: 600 }}>Fixed Deposits (FD)</h4>
            <button type="button" className="btn btn-secondary" onClick={addFd} style={{ fontSize: '0.8rem', padding: '0.3rem 0.6rem' }}>
              <Plus size={14} style={{ marginRight: '0.25rem', verticalAlign: 'middle' }} /> Add FD
            </button>
          </div>

          {fdInstances.length === 0 && (
            <p style={{ fontSize: '0.85rem', color: '#666' }}>No Fixed Deposits added.</p>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.75rem' }}>
            {fdInstances.map((fd, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>FD #{i + 1}</div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>{formatInr(fd?.amount)}</div>
                </div>
                <button type="button" onClick={() => openFd(i)} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', padding: '0.5rem' }}>
                  <Edit2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* REAL ESTATE & VALUABLES */}
      <section style={{ background: '#fff', borderRadius: '12px', padding: '1.5rem', border: '1px solid #eaeaea' }}>
        <h3 style={{ fontSize: '1.1rem', color: '#111', margin: '0 0 1.5rem 0' }}>Real Estate, Vehicles &amp; Valuables</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          {LEGACY_FIELDS.map(({ category, key, label }) => (
            <CurrencyField
              key={key}
              label={label}
              value={assetCategories[category]?.[key] || ''}
              onChange={(val) => handleAssetChange(category, key, val)}
            />
          ))}
        </div>
      </section>

      {/* RETIREMENT ASSETS */}
      <section style={{ background: '#fff', borderRadius: '12px', padding: '1.5rem', border: '1px solid #eaeaea' }}>
        <h3 style={{ fontSize: '1.1rem', color: '#111', margin: '0 0 1.5rem 0' }}>Retirement Corpus</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          {RETIREMENT_FIELDS.map(({ category, key, label }) => (
            <CurrencyField
              key={key}
              label={label}
              value={assetCategories[category]?.[key] || ''}
              onChange={(val) => handleAssetChange(category, key, val)}
            />
          ))}
        </div>
      </section>

      {/* CUSTOM ASSETS */}
      <section style={{ background: '#fff', borderRadius: '12px', padding: '1.5rem', border: '1px solid #eaeaea' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <h3 style={{ fontSize: '1.1rem', color: '#111', margin: 0 }}>Other Assets</h3>
          <button type="button" className="btn btn-secondary" onClick={addCustomAsset} style={{ fontSize: '0.85rem', padding: '0.4rem 0.75rem' }}>
            <Plus size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Add Custom
          </button>
        </div>

        {(!assetCategories.custom || assetCategories.custom.length === 0) && (
          <p style={{ fontSize: '0.85rem', color: '#666', textAlign: 'center', padding: '1rem 0' }}>No custom assets added.</p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {(assetCategories.custom || []).map((asset, index) => (
            <div key={index} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '1rem', alignItems: 'end', background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem', display: 'block' }}>Asset Name</label>
                <input
                  type="text"
                  className="conversational-input"
                  placeholder="e.g. Vintage Car"
                  value={asset.label || ''}
                  onChange={(e) => updateCustomAsset(index, 'label', e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem', display: 'block' }}>Current Value</label>
                <CurrencyInput
                  className="conversational-input"
                  value={asset.value || ''}
                  onValueChange={(v) => updateCustomAsset(index, 'value', v == null ? '' : String(v))}
                  placeholder="0"
                />
              </div>
              <button
                type="button"
                onClick={() => removeCustomAsset(index)}
                style={{ background: 'transparent', border: 'none', color: 'var(--negative)', cursor: 'pointer', padding: '0.75rem', marginBottom: '0.2rem' }}
                aria-label="Remove asset"
              >
                <Trash2 size={20} />
              </button>
            </div>
          ))}
        </div>
      </section>

      {activeFdModal && (
        <div style={{ position: 'relative', zIndex: 99999 }}>
          <InvestmentDetailsModal
            isOpen={!!activeFdModal}
            onClose={() => setActiveFdModal(null)}
            onSave={handleFdSave}
            initialData={activeFdInitialData}
            investmentTypeTitle="Fixed Deposit (FD)"
          />
        </div>
      )}
    </div>
  );
};

export default B2BBreakdownAssets;
