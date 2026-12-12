import React, { useState, useCallback, useMemo } from 'react';
import { Plus, Trash2, Sparkles, TrendingUp, ArrowUpRight } from 'lucide-react';
import { useFinancialPlan } from '../../lib/PartnerPlanContext';
import {
  sumConfiguredSavings,
  getSavingsMonthlyAmount,
} from '../../../../apps/web/src/components/DetailedFlow/savingsDetailSync';
import CurrencyInput from '../../../../apps/web/src/components/common/CurrencyInput';
import InvestmentDetailsModal from '../../../../apps/web/src/components/CashFlowModule/InvestmentDetailsModal';

const toStored = (v) => (v == null ? '' : String(v));

const formatInr = (val) => {
  const num = Number(val);
  if (!num || Number.isNaN(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
};

function normalizeSipList(rawSip) {
  if (Array.isArray(rawSip)) {
    return rawSip.map((item) =>
      item && typeof item === 'object'
        ? item
        : { schemeName: 'Mutual Fund SIP', amount: toStored(item), isManual: true },
    );
  }
  if (rawSip && typeof rawSip === 'object') {
    return [rawSip];
  }
  if (rawSip !== null && rawSip !== undefined && String(rawSip).trim() !== '') {
    return [{ schemeName: 'Mutual Fund SIP', amount: String(rawSip), isManual: true }];
  }
  return [];
}

const CurrencyField = ({ label, value, onChange, placeholder = '0', helperText }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', alignItems: 'center', marginBottom: '1rem' }}>
    {label && (
      <div style={{ fontSize: '1rem', color: 'var(--text-main)' }}>
        {label}
      </div>
    )}
    <div>
      <CurrencyInput
        className="conversational-input"
        placeholder={placeholder}
        value={value ?? ''}
        onValueChange={(v) => onChange(toStored(v))}
      />
      {helperText && (
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.35rem', lineHeight: 1.45 }}>
          {helperText}
        </p>
      )}
    </div>
  </div>
);

const B2BBreakdownSavings = ({ onOpenMutualFunds }) => {
  const { expenseCategories, setExpenseCategories, assetCategories } = useFinancialPlan();
  const [activeInvModal, setActiveInvModal] = useState(null);

  const savings = expenseCategories.savings || {};
  const sipList = useMemo(() => normalizeSipList(savings.sip), [savings.sip]);
  const totalSipMonthly = useMemo(() => getSavingsMonthlyAmount(savings.sip), [savings.sip]);
  const mfConfig = assetCategories?.investments?.mutualFundsConfig || {};
  const isPendingApproval = mfConfig.investsInMutualFunds === false && mfConfig.approvedByClient !== true;

  const handleSavingsChange = useCallback((field, value) => {
    setExpenseCategories((prev) => ({
      ...prev,
      savings: {
        ...prev.savings,
        [field]: value,
      },
    }));
  }, [setExpenseCategories]);

  const handleInvSave = useCallback((configuredData) => {
    if (typeof activeInvModal === 'string') {
      setExpenseCategories((prev) => ({
        ...prev,
        savings: {
          ...prev.savings,
          [activeInvModal]: configuredData,
        },
      }));
    } else if (activeInvModal) {
      setExpenseCategories((prev) => {
        const rawArray = prev.savings[activeInvModal.key];
        const arr = Array.isArray(rawArray) ? [...rawArray] : (rawArray ? [rawArray] : []);
        arr[activeInvModal.index] = configuredData;
        return {
          ...prev,
          savings: {
            ...prev.savings,
            [activeInvModal.key]: arr,
          },
        };
      });
    }
    setActiveInvModal(null);
  }, [activeInvModal, setExpenseCategories]);

  const rawRD = savings.rd;
  const rdArray = Array.isArray(rawRD) ? rawRD : (rawRD ? [rawRD] : []);

  const openRd = useCallback((index) => {
    setActiveInvModal({ key: 'rd', index });
  }, []);

  const addRd = useCallback(() => {
    const nextIndex = rdArray.length;
    handleSavingsChange('rd', [...rdArray, '']);
    setActiveInvModal({ key: 'rd', index: nextIndex });
  }, [rdArray, handleSavingsChange]);

  const renderConfiguredField = (invKey, label) => {
    const rawValue = savings[invKey] || '';
    const isConfigured = rawValue !== null && typeof rawValue === 'object' && rawValue.amount > 0;
    const displayValue = isConfigured ? rawValue.amount : rawValue;

    return (
      <div key={invKey} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div style={{ fontSize: '1rem', color: 'var(--text-main)' }}>
          {label}
        </div>
        <div>
          <div style={{ display: 'flex', gap: '10px', marginBottom: '0.4rem' }}>
            <button
              type="button"
              onClick={() => setActiveInvModal(invKey)}
              style={{
                background: 'transparent',
                border: 'none',
                color: isConfigured ? 'var(--success)' : 'var(--primary)',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
                padding: 0,
              }}
            >
              {isConfigured ? '✓ Configured' : '⚙ Configure'}
            </button>
            {isConfigured && (
              <button
                type="button"
                onClick={() => handleSavingsChange(invKey, null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--negative)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                ✕ Clear
              </button>
            )}
          </div>
          <CurrencyInput
            className="conversational-input"
            readOnly
            value={displayValue || ''}
            onClick={() => setActiveInvModal(invKey)}
            placeholder="0"
            style={{
              cursor: 'pointer',
              background: '#f9f9f9',
              fontWeight: 600,
              color: isConfigured ? 'var(--primary)' : 'var(--text-muted)',
            }}
          />
        </div>
      </div>
    );
  };

  const handleAutoFill = () => {
    const summaryInvestments = parseFloat(expenseCategories.summaryMonthlyInvestments) || 0;
    const summaryOther = parseFloat(expenseCategories.summaryOtherSavings) || 0;
    const summaryTotal = summaryInvestments + summaryOther;

    const currentSum = sumConfiguredSavings({ ...savings, otherSaving: 0 });
    const remainder = summaryTotal - currentSum;
    if (remainder > 0) {
      handleSavingsChange('otherSaving', String(remainder));
    }
  };

  return (
    <div className="breakdown-savings-container">
      {/* ── Read-Only Summary: Mutual Fund SIPs (Managed in 6. Mutual Funds) ── */}
      <div
        style={{
          marginBottom: '1.35rem',
          padding: '0.85rem 1rem',
          border: '1px solid #e5e7eb',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <TrendingUp size={16} style={{ color: 'var(--primary)' }} />
            <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#111827' }}>
              Mutual Fund SIPs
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
          <div style={{ fontSize: '0.78rem', color: '#6b7280', marginTop: '0.2rem' }}>
            {sipList.length > 0
              ? `${sipList.length} scheme${sipList.length > 1 ? 's' : ''} • ${formatInr(totalSipMonthly)}/mo`
              : 'Managed in the Mutual Funds tab'}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--primary)' }}>
            {formatInr(totalSipMonthly)}/mo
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

      {/* ── Other Savings & Investments ─────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '0.5rem' }}>
        <div style={{ fontSize: '0.85rem', color: '#666' }}>Item</div>
        <div style={{ fontSize: '0.85rem', color: '#666' }}>Amount</div>
      </div>

      {renderConfiguredField('ppf', 'PPF')}
      {renderConfiguredField('nps', 'NPS')}

      <div style={{ marginBottom: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #eaeaea' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#111' }}>Recurring Deposits (RD)</label>
          <button
            type="button"
            onClick={addRd}
            style={{ background: 'transparent', border: 'none', color: 'var(--primary)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
          >
            <Plus size={14} /> Add RD
          </button>
        </div>

        {rdArray.length > 0 ? rdArray.map((rdVal, index) => {
          const isConfigured = rdVal !== null && typeof rdVal === 'object' && rdVal.amount > 0;
          const displayValue = isConfigured ? rdVal.amount : rdVal;

          return (
            <div key={index} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
              <div style={{ fontSize: '1rem', color: 'var(--text-main)' }}>RD #{index + 1}</div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <div style={{ flex: 1, position: 'relative' }}>
                  <CurrencyInput
                    className="conversational-input"
                    readOnly
                    value={displayValue || ''}
                    onClick={() => openRd(index)}
                    placeholder="0"
                    style={{
                      cursor: 'pointer',
                      background: '#f9f9f9',
                      fontWeight: 600,
                      color: isConfigured ? 'var(--primary)' : 'var(--text-muted)',
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openRd(index)}
                  style={{ background: 'transparent', border: 'none', color: isConfigured ? 'var(--success)' : 'var(--primary)', cursor: 'pointer', padding: '0.5rem' }}
                  title="Configure"
                >
                  ⚙
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = [...rdArray];
                    next.splice(index, 1);
                    handleSavingsChange('rd', next.length ? next : null);
                  }}
                  style={{ background: 'transparent', border: 'none', color: 'var(--negative)', cursor: 'pointer', padding: '0.5rem' }}
                  title="Remove"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          );
        }) : (
          <p style={{ fontSize: '0.8rem', color: '#888', margin: 0 }}>No active RDs added.</p>
        )}
      </div>

      <div style={{ paddingTop: '1rem', borderTop: '1px solid #eaeaea' }}>
        <CurrencyField
          label="Any other Saving"
          value={savings.otherSaving}
          onChange={(v) => handleSavingsChange('otherSaving', v)}
        />
      </div>

      <div style={{ marginTop: '0.5rem', display: 'flex' }}>
        <button
          type="button"
          onClick={handleAutoFill}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#555',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            cursor: 'pointer',
            fontSize: '0.9rem',
            padding: '0.5rem 0',
          }}
        >
          <Sparkles size={16} /> Auto-fill remainder as &ldquo;Any other Saving&rdquo;
        </button>
      </div>

      {activeInvModal && (
        <InvestmentDetailsModal
          isOpen={!!activeInvModal}
          onClose={() => setActiveInvModal(null)}
          onSave={handleInvSave}
          initialData={
            typeof activeInvModal === 'string'
              ? savings[activeInvModal]
              : savings[activeInvModal.key]?.[activeInvModal.index]
          }
          investmentTypeTitle={typeof activeInvModal === 'string' ? activeInvModal : activeInvModal.key}
        />
      )}
    </div>
  );
};

export default B2BBreakdownSavings;
