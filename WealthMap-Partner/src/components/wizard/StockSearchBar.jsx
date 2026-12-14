import React, { useState } from 'react';
import { Search, Loader2, X, Plus, Check } from 'lucide-react';
import { invokePartnerApi } from '../../lib/partnerApi';

const stockQueryCache = new Map();

const StockSearchBar = ({
  onSelectStock,
  addedTickers = [],
  placeholder = 'Search Stock / ETF by name or symbol (e.g. Reliance, TCS, NiftyBees) and press Enter...',
}) => {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  const handleSearch = async () => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError('Please enter at least 2 characters.');
      setResult(null);
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    if (stockQueryCache.has(cacheKey)) {
      setError('');
      setResult(stockQueryCache.get(cacheKey));
      return;
    }

    setSearching(true);
    setError('');
    try {
      const data = await invokePartnerApi('search_stock', { name: trimmed });
      stockQueryCache.set(cacheKey, data);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err?.message || 'Unable to find matching stock or ETF.');
    } finally {
      setSearching(false);
    }
  };

  const handleAdd = () => {
    if (!result) return;
    onSelectStock(result);
    setQuery('');
    setResult(null);
    setError('');
  };

  const isAdded =
    result?.tickerId &&
    addedTickers.some((t) => String(t).toUpperCase() === String(result.tickerId).toUpperCase());

  return (
    <div style={{ marginBottom: '0.9rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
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
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (error) setError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch();
              }
            }}
            placeholder={placeholder}
            style={{
              paddingLeft: '2.25rem',
              paddingRight: '2.1rem',
              background: '#ffffff',
              width: '100%',
            }}
          />
          {query && !searching && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResult(null);
                setError('');
              }}
              aria-label="Clear search"
              style={{
                position: 'absolute',
                right: '0.55rem',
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
          )}
        </div>

        <button
          type="button"
          onClick={handleSearch}
          disabled={searching}
          className="btn btn-primary"
          style={{
            padding: '0.55rem 1rem',
            fontSize: '0.84rem',
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            whiteSpace: 'nowrap',
          }}
        >
          {searching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
          Search
        </button>
      </div>

      {error && (
        <div
          style={{
            marginTop: '0.5rem',
            padding: '0.55rem 0.75rem',
            borderRadius: '8px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '0.8rem',
          }}
        >
          {error}
        </div>
      )}

      {result && (
        <div
          style={{
            marginTop: '0.55rem',
            padding: '0.75rem 0.9rem',
            borderRadius: '10px',
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
                {result.companyName}
              </span>
              {result.tickerId && (
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    background: '#f1f5f9',
                    color: '#334155',
                    padding: '0.12rem 0.45rem',
                    borderRadius: '6px',
                  }}
                >
                  {result.tickerId}
                </span>
              )}
              {result.percentChange != null && (
                <span
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: result.percentChange >= 0 ? '#15803d' : '#b91c1c',
                  }}
                >
                  {result.percentChange >= 0 ? '+' : ''}
                  {Number(result.percentChange).toFixed(2)}%
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '0.2rem', display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
              {result.industry && <span>{result.industry}</span>}
              {result.currentPrice?.NSE != null && (
                <span>• NSE: <strong>₹{Number(result.currentPrice.NSE).toLocaleString('en-IN')}</strong></span>
              )}
              {result.currentPrice?.BSE != null && (
                <span>• BSE: <strong>₹{Number(result.currentPrice.BSE).toLocaleString('en-IN')}</strong></span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            disabled={isAdded}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.4rem 0.85rem',
              borderRadius: '8px',
              border: isAdded ? '1px solid #86efac' : '1px solid var(--primary)',
              background: isAdded ? '#f0fdf4' : 'var(--primary)',
              color: isAdded ? '#15803d' : '#ffffff',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: isAdded ? 'default' : 'pointer',
            }}
          >
            {isAdded ? <Check size={14} /> : <Plus size={14} />}
            {isAdded ? 'Added' : 'Add Holding'}
          </button>
        </div>
      )}
    </div>
  );
};

export default StockSearchBar;
