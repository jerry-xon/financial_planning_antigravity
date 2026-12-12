import React, { useState, useEffect, useRef } from 'react';
import { Search, Loader2, X } from 'lucide-react';
import { invokePartnerApi } from '../../lib/partnerApi';

export const MF_CATEGORIES = [
  'Debt',
  'ETF',
  'Equity',
  'FoF',
  'Hybrid',
  'Index',
  'Other',
  'Solution Oriented',
];

export const textOf = (val) => {
  if (val == null) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (typeof val === 'object') {
    return String(val.name ?? val.label ?? val.title ?? val.message ?? val.schemeName ?? '');
  }
  return '';
};

const MfSchemeSearchBar = ({
  onSelectScheme,
  addedSchemeCodes = [],
  placeholder = 'Search Mutual Fund Schemes (e.g. Nifty 50, Parag Parikh, HDFC Mid-Cap)...',
}) => {
  const [planFilter, setPlanFilter] = useState(''); // '' | 'Direct' | 'Regular'
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchMeta, setSearchMeta] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchBoxRef = useRef(null);
  const latestReqRef = useRef(0);

  useEffect(() => {
    const onDocClick = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearchMeta(null);
      setSearchError('');
      setSearching(false);
      return;
    }

    const reqId = ++latestReqRef.current;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError('');
      try {
        const data = await invokePartnerApi('search_mf_schemes', {
          search: trimmed,
          page: 1,
          limit: 12,
          ...(planFilter ? { plan: planFilter } : {}),
          ...(categoryFilter ? { category: categoryFilter } : {}),
        });
        if (reqId !== latestReqRef.current) return;
        setSearchResults(Array.isArray(data?.items) ? data.items : []);
        setSearchMeta(data?.meta || null);
        setDropdownOpen(true);
      } catch (err) {
        if (reqId !== latestReqRef.current) return;
        setSearchResults([]);
        setSearchError(err?.message || 'Unable to search mutual fund schemes.');
        setDropdownOpen(true);
      } finally {
        if (reqId === latestReqRef.current) {
          setSearching(false);
        }
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, planFilter, categoryFilter]);

  const handlePick = (scheme) => {
    onSelectScheme(scheme);
    setSearchQuery('');
    setSearchResults([]);
    setDropdownOpen(false);
  };

  return (
    <div>
      {/* Plan & Category Filters */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.65rem',
          flexWrap: 'wrap',
          marginBottom: '0.6rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#6b7280', marginRight: '0.2rem' }}>
            Plan:
          </span>
          {[
            { label: 'All Plans', value: '' },
            { label: 'Direct Plan', value: 'Direct' },
            { label: 'Regular Plan', value: 'Regular' },
          ].map((opt) => {
            const active = planFilter === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => setPlanFilter(opt.value)}
                style={{
                  padding: '0.28rem 0.75rem',
                  borderRadius: '999px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid var(--primary)' : '1px solid #d1d5db',
                  background: active ? 'var(--primary)' : '#ffffff',
                  color: active ? '#ffffff' : '#374151',
                  transition: 'all 0.15s ease',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <label
            style={{ fontSize: '0.78rem', fontWeight: 600, color: '#6b7280', whiteSpace: 'nowrap' }}
          >
            Category:
          </label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            style={{
              padding: '0.28rem 0.65rem',
              borderRadius: '8px',
              border: categoryFilter ? '1px solid var(--primary)' : '1px solid #d1d5db',
              background: '#ffffff',
              color: categoryFilter ? 'var(--primary)' : '#374151',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <option value="">All Categories</option>
            {MF_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Search Input + Results Dropdown */}
      <div ref={searchBoxRef} style={{ position: 'relative', marginBottom: '0.9rem' }}>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '0.75rem',
              color: '#6b7280',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            className="conversational-input"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim().length >= 2) setDropdownOpen(true);
            }}
            onFocus={() => {
              if (searchResults.length > 0 || searchError) setDropdownOpen(true);
            }}
            placeholder={placeholder}
            style={{
              paddingLeft: '2.25rem',
              paddingRight: '2.25rem',
              background: '#ffffff',
              width: '100%',
            }}
          />
          {searching ? (
            <Loader2
              size={16}
              className="spin"
              style={{
                position: 'absolute',
                right: '0.75rem',
                color: 'var(--primary)',
              }}
            />
          ) : searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults([]);
                setSearchError('');
                setDropdownOpen(false);
              }}
              aria-label="Clear search"
              style={{
                position: 'absolute',
                right: '0.6rem',
                background: 'transparent',
                border: 'none',
                color: '#6b7280',
                cursor: 'pointer',
                padding: '0.2rem',
                display: 'flex',
              }}
            >
              <X size={15} />
            </button>
          ) : null}
        </div>

        {dropdownOpen && searchQuery.trim().length >= 2 && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 4px)',
              left: 0,
              right: 0,
              zIndex: 30,
              background: '#ffffff',
              border: '1px solid #d1d5db',
              borderRadius: '10px',
              boxShadow: '0 10px 25px rgba(15, 23, 42, 0.12)',
              maxHeight: '280px',
              overflowY: 'auto',
            }}
          >
            {searchError ? (
              <div style={{ padding: '0.75rem 0.9rem', fontSize: '0.84rem', color: '#b91c1c' }}>
                {searchError}
              </div>
            ) : searching && searchResults.length === 0 ? (
              <div style={{ padding: '0.75rem 0.9rem', fontSize: '0.84rem', color: '#6b7280' }}>
                Searching WealthTicker schemes...
              </div>
            ) : searchResults.length === 0 ? (
              <div style={{ padding: '0.75rem 0.9rem', fontSize: '0.84rem', color: '#6b7280' }}>
                No matching mutual fund schemes found for &ldquo;{searchQuery.trim()}&rdquo;.
              </div>
            ) : (
              <>
                {searchMeta?.total != null && (
                  <div
                    style={{
                      padding: '0.4rem 0.9rem',
                      fontSize: '0.74rem',
                      color: '#6b7280',
                      borderBottom: '1px solid #f3f4f6',
                      background: '#f9fafb',
                    }}
                  >
                    Showing {searchResults.length} of {searchMeta.total} matching schemes
                  </div>
                )}
                {searchResults.map((scheme) => {
                  const isAdded =
                    scheme.schemeCode != null &&
                    addedSchemeCodes.some((code) => String(code) === String(scheme.schemeCode));
                  return (
                    <button
                      key={scheme.schemeCode ?? scheme.schemeName}
                      type="button"
                      onClick={() => handlePick(scheme)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '0.65rem 0.9rem',
                        background: isAdded ? '#f0fdf4' : '#ffffff',
                        border: 'none',
                        borderBottom: '1px solid #f3f4f6',
                        cursor: 'pointer',
                        display: 'block',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'flex-start' }}>
                        <span style={{ fontSize: '0.86rem', fontWeight: 600, color: '#111827' }}>
                          {textOf(scheme.schemeName) || `Scheme #${scheme.schemeCode ?? ''}`}
                        </span>
                        {isAdded && (
                          <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#15803d', whiteSpace: 'nowrap' }}>
                            ✓ Added
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#6b7280', marginTop: '0.2rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        {textOf(scheme.amc) && <span>{textOf(scheme.amc)}</span>}
                        {(textOf(scheme.subCategory) || textOf(scheme.category)) && (
                          <span>• {textOf(scheme.subCategory) || textOf(scheme.category)}</span>
                        )}
                        {(textOf(scheme.plan) || textOf(scheme.option)) && (
                          <span>• {[textOf(scheme.plan), textOf(scheme.option)].filter(Boolean).join(' · ')}</span>
                        )}
                        {scheme.latestNav != null && (
                          <span>• NAV ₹{typeof scheme.latestNav === 'object' ? textOf(scheme.latestNav?.nav ?? scheme.latestNav) : scheme.latestNav}</span>
                        )}
                        {scheme.returns?.y1 != null && (
                          <span style={{ color: scheme.returns.y1 >= 0 ? '#15803d' : '#b91c1c' }}>
                            • 1Y: {scheme.returns.y1 >= 0 ? '+' : ''}{Number(scheme.returns.y1).toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MfSchemeSearchBar;
