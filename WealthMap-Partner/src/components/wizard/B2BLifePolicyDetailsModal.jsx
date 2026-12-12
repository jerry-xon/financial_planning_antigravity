import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import InsuranceInput from '../../../../apps/web/src/components/InsuranceModule/InsuranceInput';

export default function B2BLifePolicyDetailsModal({
  isOpen,
  onClose,
  targetMember,
  policies,
  setPolicies,
  partnerName = 'Partner',
}) {
  if (!isOpen || !targetMember) return null;

  const memberName = targetMember.name || targetMember.relation;
  const relationLabel = targetMember.relation ? ` (${targetMember.relation})` : '';
  const memberPolicies = (policies || []).filter(
    (p) => p.insuredName === memberName && !p.isProposed,
  );

  const togglePolicySourced = (policyId, nextVal) => {
    setPolicies((prev) =>
      (prev || []).map((item) =>
        item.id === policyId ? { ...item, sourcedByPartner: nextVal } : item,
      ),
    );
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.75)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
        padding: '1.5rem',
        backdropFilter: 'blur(6px)',
      }}
      onClick={onClose}
    >
      <div
        className="card fade-in"
        style={{
          width: '100%',
          maxWidth: '960px',
          maxHeight: '90vh',
          overflow: 'auto',
          padding: '1.5rem',
          background: 'var(--bg-main, #ffffff)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.75rem' }}>
          <div>
            <h2 style={{ margin: 0, color: 'var(--primary, #0f766e)', fontSize: '1.25rem' }}>
              Life insurance policy details
            </h2>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.9rem', color: 'var(--text-muted, #64748b)' }}>
              Insured Member: <strong style={{ color: '#0f172a' }}>{memberName}{relationLabel}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: '0.25rem',
            }}
            aria-label="Close"
          >
            <X size={22} />
          </button>
        </div>

        {/* Pass ONLY the target member so only their policy forms appear */}
        <InsuranceInput
          familyMembers={[targetMember]}
          policies={policies}
          setPolicies={setPolicies}
          isProposed={false}
        />

        {memberPolicies.length > 0 && (
          <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
              Policy Sourcing
            </div>
            {memberPolicies.map((p, idx) => {
              const checked = Boolean(p.sourcedByPartner);
              const labelTitle = p.company || p.planName
                ? `Policy ${idx + 1} (${[p.company, p.planName].filter(Boolean).join(' · ')})`
                : `Policy ${idx + 1}`;
              return (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    padding: '0.7rem 1rem',
                    borderRadius: '8px',
                    background: checked ? 'rgba(15, 118, 110, 0.07)' : '#f8fafc',
                    border: checked ? '1px solid rgba(15, 118, 110, 0.3)' : '1px solid #e2e8f0',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.88rem', fontWeight: 600, color: '#0f172a' }}>
                      Sourced by &lsquo;{partnerName}&rsquo; — {labelTitle}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted, #64748b)' }}>
                      Turn on if you sourced or sold this policy to count it in your partner book.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() => togglePolicySourced(p.id, !checked)}
                    style={{
                      position: 'relative',
                      width: '46px',
                      height: '26px',
                      borderRadius: '999px',
                      border: 'none',
                      background: checked ? 'var(--primary, #0f766e)' : '#cbd5e1',
                      cursor: 'pointer',
                      transition: 'background 0.2s ease',
                      flexShrink: 0,
                      padding: 0,
                    }}
                  >
                    <span
                      style={{
                        position: 'absolute',
                        top: '3px',
                        left: checked ? '23px' : '3px',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: '#ffffff',
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.2)',
                        transition: 'left 0.2s ease',
                      }}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
