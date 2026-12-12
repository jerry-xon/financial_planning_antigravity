import React, { useEffect, useMemo, useState } from 'react';
import { X, Building2, Search, Loader2, AlertCircle, Plus, ExternalLink } from 'lucide-react';
import { invokePartnerApi } from '../../lib/partnerApi';
import { textOf } from './MfSchemeSearchBar';

let amcsListCache = null;
const amcDetailCache = new Map();

function formatPct(val) {
  const num = Number(val);
  if (val == null || !Number.isFinite(num)) return '—';
  return `${num > 0 ? '+' : ''}${num.toFixed(2)}%`;
}

const MfAmcExplorerModal = ({
  isOpen,
  onClose,
  onAddToSip,
  onAddToLumpsum,
}) => {
  const [amcs, setAmcs] = useState(() => amcsListCache || []);
  const [amcSearch, setAmcSearch] = useState('');
  const [selectedSlug, setSelectedSlug] = useState('');
  const [amcDetail, setAmcDetail] = useState(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (amcsListCache && amcsListCache.length > 0) {
      setAmcs(amcsListCache);
      if (!selectedSlug) setSelectedSlug(amcsListCache[0].slug);
      return;
    }

    let cancelled = false;
    setLoadingList(true);
    setError('');
    invokePartnerApi('list_mf_amcs', {})
      .then((res) => {
        if (cancelled) return;
        const items = Array.isArray(res?.items) ? res.items : [];
        amcsListCache = items;
        setAmcs(items);
        if (items.length > 0 && !selectedSlug) {
          setSelectedSlug(items[0].slug);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Failed to load AMCs.');
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedSlug]);

  useEffect(() => {
    if (!isOpen || !selectedSlug) return;
    if (amcDetailCache.has(selectedSlug)) {
      setAmcDetail(amcDetailCache.get(selectedSlug));
      return;
    }

    let cancelled = false;
    setLoadingDetail(true);
    setError('');
    invokePartnerApi('get_mf_amc_detail', { slug: selectedSlug })
      .then((res) => {
        if (cancelled) return;
        amcDetailCache.set(selectedSlug, res);
        setAmcDetail(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Failed to load AMC details.');
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedSlug]);

  const filteredAmcs = useMemo(() => {
    const q = amcSearch.trim().toLowerCase();
    if (!q) return amcs;
    return amcs.filter((a) => String(a.amc || a.name || '').toLowerCase().includes(q));
  }, [amcs, amcSearch]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const topFunds = Array.isArray(amcDetail?.topFunds)
    ? amcDetail.topFunds
    : Array.isArray(amcDetail?.funds)
    ? amcDetail.funds
    : [];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.58)',
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'stretch',
        padding: 0,
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: 0,
          width: '100vw',
          height: '100vh',
          maxWidth: 'none',
          maxHeight: 'none',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: 'none',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '1rem 1.25rem',
            borderBottom: '1px solid #e5e7eb',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Building2 size={20} style={{ color: 'var(--primary)' }} />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                Fund House (AMC) Explorer
              </h3>
              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                Browse Indian Asset Management Companies &amp; top-performing schemes
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '0.25rem' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Body: Left AMC List + Right Detail */}
        <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', flex: 1, overflow: 'hidden' }}>
          {/* Left Sidebar */}
          <div style={{ borderRight: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#fafafa' }}>
            <div style={{ padding: '0.75rem', borderBottom: '1px solid #e5e7eb' }}>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Search size={14} style={{ position: 'absolute', left: '0.65rem', color: '#64748b' }} />
                <input
                  type="text"
                  className="conversational-input"
                  placeholder="Filter fund houses..."
                  value={amcSearch}
                  onChange={(e) => setAmcSearch(e.target.value)}
                  style={{ paddingLeft: '2rem', fontSize: '0.82rem', background: '#ffffff', width: '100%' }}
                />
              </div>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {loadingList ? (
                <div style={{ padding: '1.25rem', fontSize: '0.82rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Loader2 size={15} className="spin" /> Loading AMCs...
                </div>
              ) : (
                filteredAmcs.map((a) => {
                  const active = a.slug === selectedSlug;
                  return (
                    <button
                      key={a.slug}
                      type="button"
                      onClick={() => setSelectedSlug(a.slug)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '0.65rem 0.85rem',
                        border: 'none',
                        borderBottom: '1px solid #f1f5f9',
                        background: active ? '#eef2ff' : 'transparent',
                        color: active ? 'var(--primary)' : '#1e293b',
                        fontWeight: active ? 700 : 500,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      {textOf(a.amc || a.name)}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Panel */}
          <div style={{ padding: '1.1rem 1.25rem', overflowY: 'auto' }}>
            {error && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', fontSize: '0.84rem', marginBottom: '0.85rem' }}>
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {loadingDetail ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '2.5rem 0', color: '#64748b' }}>
                <Loader2 size={18} className="spin" />
                <span>Loading AMC profile &amp; top schemes...</span>
              </div>
            ) : amcDetail ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem', paddingBottom: '0.85rem', borderBottom: '1px solid #e2e8f0' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                      {textOf(amcDetail.amc || amcDetail.name)}
                    </h4>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
                      {amcDetail.schemeCount != null ? `${amcDetail.schemeCount} schemes` : ''}
                    </div>
                  </div>
                  {amcDetail.website && (
                    <a
                      href={amcDetail.website}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        color: 'var(--primary)',
                        textDecoration: 'none',
                      }}
                    >
                      Visit Website <ExternalLink size={13} />
                    </a>
                  )}
                </div>

                {amcDetail.about && (
                  <p style={{ fontSize: '0.84rem', color: '#475569', lineHeight: 1.5, margin: '0 0 1rem' }}>
                    {amcDetail.about}
                  </p>
                )}

                <h5 style={{ margin: '0 0 0.6rem', fontSize: '0.88rem', fontWeight: 700, color: '#0f172a' }}>
                  Top Schemes ({topFunds.length})
                </h5>

                {topFunds.length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: '#64748b' }}>No schemes listed for this AMC.</p>
                ) : (
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', textAlign: 'left' }}>
                          <th style={{ padding: '0.5rem 0.65rem' }}>Scheme</th>
                          <th style={{ padding: '0.5rem 0.65rem' }}>1Y</th>
                          <th style={{ padding: '0.5rem 0.65rem' }}>3Y</th>
                          <th style={{ padding: '0.5rem 0.65rem' }}>TER</th>
                          <th style={{ padding: '0.5rem 0.65rem', textAlign: 'right' }}>Add</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topFunds.map((f) => (
                          <tr key={f.schemeCode ?? f.schemeName} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.5rem 0.65rem' }}>
                              <div style={{ fontWeight: 600, color: '#0f172a' }}>{textOf(f.schemeName)}</div>
                              <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                                {[textOf(f.subCategory || f.category), textOf(f.plan), textOf(f.option)].filter(Boolean).join(' • ')}
                              </div>
                            </td>
                            <td style={{ padding: '0.5rem 0.65rem', fontWeight: 600, color: Number(f.returns?.y1 ?? f.ret1y) >= 0 ? '#15803d' : '#b91c1c' }}>
                              {formatPct(f.returns?.y1 ?? f.ret1y)}
                            </td>
                            <td style={{ padding: '0.5rem 0.65rem', fontWeight: 600 }}>
                              {formatPct(f.returns?.y3 ?? f.ret3y)}
                            </td>
                            <td style={{ padding: '0.5rem 0.65rem' }}>
                              {f.expenseRatio != null ? `${f.expenseRatio}%` : '—'}
                            </td>
                            <td style={{ padding: '0.5rem 0.65rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                onClick={() => onAddToSip?.(f)}
                                style={{
                                  padding: '0.24rem 0.5rem',
                                  borderRadius: '6px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  color: 'var(--primary)',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  marginRight: '0.3rem',
                                }}
                              >
                                <Plus size={11} style={{ verticalAlign: 'middle' }} /> SIP
                              </button>
                              <button
                                type="button"
                                onClick={() => onAddToLumpsum?.(f)}
                                style={{
                                  padding: '0.24rem 0.5rem',
                                  borderRadius: '6px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  color: '#0f172a',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                <Plus size={11} style={{ verticalAlign: 'middle' }} /> Lumpsum
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MfAmcExplorerModal;
