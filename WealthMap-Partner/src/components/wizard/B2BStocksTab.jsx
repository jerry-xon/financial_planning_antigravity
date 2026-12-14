import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import { Plus, Trash2, TrendingUp, RefreshCw } from 'lucide-react';
import { useFinancialPlan } from '../../lib/PartnerPlanContext';
import { invokePartnerApi } from '../../lib/partnerApi';
import CurrencyInput from '../../../../apps/web/src/components/common/CurrencyInput';
import StockSearchBar from './StockSearchBar';

const stockDayCache = new Map();

const toStored = (v) => (v == null ? '' : String(v));

const sanitizeDecimal = (val) =>
  String(val ?? '')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');

const formatInr = (val, decimals = 0) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
};

const computeStockCurrentValue = (item) => {
  if (!item || typeof item !== 'object') return 0;
  const qty = parseFloat(item.quantity);
  const price = parseFloat(item.currentPrice);
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(price) && price > 0) {
    return qty * price;
  }
  const manual = parseFloat(item.currentValue);
  return Number.isFinite(manual) && manual > 0 ? manual : 0;
};

const computeStockInvestedValue = (item) => {
  if (!item || typeof item !== 'object') return 0;
  const qty = parseFloat(item.quantity);
  const buy = parseFloat(item.buyPrice);
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(buy) && buy > 0) {
    return qty * buy;
  }
  return 0;
};

const B2BStocksTab = () => {
  const { assetCategories, setAssetCategories } = useFinancialPlan();
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const didAutoRefreshRef = useRef(false);

  const investments = assetCategories.investments || {};
  const holdings = useMemo(
    () => (Array.isArray(investments.equityHoldings) ? investments.equityHoldings : []),
    [investments.equityHoldings],
  );

  const summary = useMemo(() => {
    let totalInvested = 0;
    let totalCurrent = 0;
    holdings.forEach((h) => {
      totalInvested += computeStockInvestedValue(h);
      totalCurrent += computeStockCurrentValue(h);
    });
    const hasInvested = totalInvested > 0;
    const gain = hasInvested ? totalCurrent - totalInvested : null;
    const gainPct = hasInvested ? ((totalCurrent - totalInvested) / totalInvested) * 100 : null;
    return { totalInvested, totalCurrent, gain, gainPct };
  }, [holdings]);

  const commitHoldings = useCallback(
    (nextHoldings) => {
      const nextTotal = nextHoldings.reduce((s, h) => s + computeStockCurrentValue(h), 0);
      setAssetCategories((prev) => ({
        ...prev,
        investments: {
          ...(prev.investments || {}),
          equity: nextTotal > 0 || nextHoldings.length > 0 ? String(Math.round(nextTotal)) : '',
          equityHoldings: nextHoldings,
        },
      }));
    },
    [setAssetCategories],
  );

  const handleSelectStock = useCallback(
    (stock) => {
      const exists =
        stock.tickerId &&
        holdings.some((h) => String(h.tickerId || '').toUpperCase() === String(stock.tickerId).toUpperCase());
      if (exists) return;

      const nsePrice = stock.currentPrice?.NSE ?? null;
      const bsePrice = stock.currentPrice?.BSE ?? null;
      const defaultExchange = nsePrice != null ? 'NSE' : 'BSE';
      const defaultPrice = defaultExchange === 'NSE' ? nsePrice : bsePrice;

      const nextItem = {
        tickerId: stock.tickerId || '',
        companyName: stock.companyName || stock.tickerId || 'Stock / ETF',
        industry: stock.industry || '',
        exchange: defaultExchange,
        prices: { NSE: nsePrice, BSE: bsePrice },
        currentPrice: defaultPrice != null ? String(defaultPrice) : '',
        priceDate: new Date().toISOString().slice(0, 10),
        buyPrice: '',
        quantity: '',
        currentValue: '',
      };

      commitHoldings([...holdings, nextItem]);
    },
    [holdings, commitHoldings],
  );

  const handleAddManual = useCallback(() => {
    commitHoldings([
      ...holdings,
      {
        tickerId: '',
        companyName: '',
        industry: '',
        exchange: 'NSE',
        prices: { NSE: null, BSE: null },
        currentPrice: '',
        buyPrice: '',
        quantity: '',
        currentValue: '',
        isManual: true,
      },
    ]);
  }, [holdings, commitHoldings]);

  const handleUpdate = useCallback(
    (index, patch) => {
      const next = holdings.map((item, i) => (i === index ? { ...item, ...patch } : item));
      commitHoldings(next);
    },
    [holdings, commitHoldings],
  );

  const handleRemove = useCallback(
    (index) => {
      const next = [...holdings];
      next.splice(index, 1);
      commitHoldings(next);
    },
    [holdings, commitHoldings],
  );

  const refreshPrices = useCallback(
    async (forceAll = false) => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const lookups = Array.from(
        new Set(
          holdings
            .filter((h) => {
              if (!h || h.isManual) return false;
              const q = String(h.tickerId || h.companyName || '').trim();
              if (q.length < 2) return false;
              if (forceAll) return true;
              return !h.priceDate || String(h.priceDate) < todayIso;
            })
            .map((h) => String(h.tickerId || h.companyName).trim()),
        ),
      );
      if (lookups.length === 0) return;

      setRefreshingPrices(true);
      try {
        const freshByKey = new Map();
        await Promise.all(
          lookups.map(async (q) => {
            const cacheKey = `${q.toLowerCase()}:${todayIso}`;
            if (!forceAll && stockDayCache.has(cacheKey)) {
              freshByKey.set(q.toLowerCase(), stockDayCache.get(cacheKey));
              return;
            }
            const res = await invokePartnerApi('search_stock', { name: q });
            stockDayCache.set(cacheKey, res);
            freshByKey.set(q.toLowerCase(), res);
          }),
        );

        const nextHoldings = holdings.map((h) => {
          if (!h || h.isManual) return h;
          const q = String(h.tickerId || h.companyName || '').trim().toLowerCase();
          const fresh = freshByKey.get(q);
          if (!fresh?.currentPrice) return h;

          const ex = h.exchange || (fresh.currentPrice.NSE != null ? 'NSE' : 'BSE');
          const nextPrice = ex === 'NSE' ? fresh.currentPrice.NSE : fresh.currentPrice.BSE;
          const fallbackPrice = nextPrice ?? fresh.currentPrice.NSE ?? fresh.currentPrice.BSE;
          if (fallbackPrice == null) return h;

          return {
            ...h,
            prices: {
              NSE: fresh.currentPrice.NSE ?? h.prices?.NSE ?? null,
              BSE: fresh.currentPrice.BSE ?? h.prices?.BSE ?? null,
            },
            currentPrice: String(fallbackPrice),
            priceDate: todayIso,
          };
        });

        commitHoldings(nextHoldings);
      } catch {
        // Keep existing price snapshot silently if refresh fails
      } finally {
        setRefreshingPrices(false);
      }
    },
    [holdings, commitHoldings],
  );

  // Auto-refresh stale stock prices once when opening Tab 7
  useEffect(() => {
    if (didAutoRefreshRef.current) return;
    if (holdings.length === 0) return;
    didAutoRefreshRef.current = true;
    refreshPrices(false);
  }, [holdings.length, refreshPrices]);

  const legacyEquityVal = Number(investments.equity) || 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingBottom: '2rem' }}>
      {/* Top Summary Strip */}
      <div
        style={{
          padding: '1rem 1.15rem',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          background: '#f8fafc',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.85rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <TrendingUp size={18} style={{ color: 'var(--primary)' }} />
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>
              Stocks &amp; ETFs Portfolio (NSE / BSE)
            </h3>
            <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
              Total value automatically updates Equity Investments in Assets
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 600 }}>
          {summary.totalInvested > 0 && (
            <span style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.22rem 0.6rem', borderRadius: '999px', color: '#334155' }}>
              Invested: {formatInr(summary.totalInvested)}
            </span>
          )}
          <span style={{ background: '#eef2ff', color: 'var(--primary)', padding: '0.24rem 0.7rem', borderRadius: '999px', fontWeight: 700 }}>
            Current Value: {formatInr(holdings.length > 0 ? summary.totalCurrent : legacyEquityVal)}
          </span>
          {summary.gain !== null && (
            <span
              style={{
                padding: '0.22rem 0.65rem',
                borderRadius: '999px',
                fontWeight: 700,
                background: summary.gain >= 0 ? '#f0fdf4' : '#fef2f2',
                color: summary.gain >= 0 ? '#15803d' : '#b91c1c',
              }}
            >
              {summary.gain >= 0 ? '+' : ''}
              {formatInr(summary.gain)} ({summary.gainPct >= 0 ? '+' : ''}
              {summary.gainPct.toFixed(2)}%)
            </span>
          )}
          <button
            type="button"
            onClick={() => refreshPrices(true)}
            disabled={refreshingPrices || holdings.length === 0}
            title="Fetch latest NSE/BSE prices from IndianAPI and recalculate portfolio value"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.32rem 0.7rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: refreshingPrices ? 'wait' : 'pointer',
              opacity: holdings.length === 0 ? 0.5 : 1,
            }}
          >
            <RefreshCw size={13} className={refreshingPrices ? 'spin' : ''} />
            {refreshingPrices ? 'Refreshing...' : 'Refresh Prices'}
          </button>
        </div>
      </div>

      {holdings.length === 0 && legacyEquityVal > 0 && (
        <div
          style={{
            padding: '0.6rem 0.85rem',
            borderRadius: '8px',
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            fontSize: '0.8rem',
            color: '#1e40af',
          }}
        >
          Existing un-itemized Equity total: <strong>{formatInr(legacyEquityVal)}</strong>. Search and add stocks below to itemize by quantity &amp; buy price.
        </div>
      )}

      {/* Search & Holdings Section */}
      <div
        style={{
          padding: '1rem 1.1rem',
          border: '1px solid #e5e7eb',
          borderRadius: '12px',
          background: '#fafafa',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
            marginBottom: '0.75rem',
          }}
        >
          <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#111827' }}>
            Search &amp; Add Stocks / ETFs
          </h4>
          <button
            type="button"
            onClick={handleAddManual}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--primary)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Plus size={14} /> Add Manual Stock / ETF
          </button>
        </div>

        <StockSearchBar
          onSelectStock={handleSelectStock}
          addedTickers={holdings.map((h) => h.tickerId).filter(Boolean)}
        />

        {holdings.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {holdings.map((item, index) => {
              const currVal = computeStockCurrentValue(item);
              const invVal = computeStockInvestedValue(item);
              const rowGain = currVal > 0 && invVal > 0 ? currVal - invVal : null;
              const rowGainPct = rowGain !== null && invVal > 0 ? (rowGain / invVal) * 100 : null;
              const hasApiPrice = !item.isManual && item.currentPrice !== '' && Number(item.currentPrice) > 0;
              const nseAvail = item.prices?.NSE != null;
              const bseAvail = item.prices?.BSE != null;

              return (
                <div
                  key={item.tickerId ? `stk-${item.tickerId}` : `stk-manual-${index}`}
                  style={{
                    padding: '0.8rem 0.9rem',
                    background: '#ffffff',
                    border: '1px solid #e5e7eb',
                    borderRadius: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.65rem',
                  }}
                >
                  {/* Top Row: Company Name + Exchange + Gain/Loss + Remove */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      {item.isManual ? (
                        <input
                          type="text"
                          className="conversational-input"
                          value={item.companyName || ''}
                          onChange={(e) => handleUpdate(index, { companyName: e.target.value })}
                          placeholder="Enter Stock / ETF name"
                          style={{ fontSize: '0.9rem' }}
                        />
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.92rem', fontWeight: 700, color: '#111827' }}>
                              {item.companyName}
                            </span>
                            {item.tickerId && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, background: '#f1f5f9', color: '#334155', padding: '0.1rem 0.45rem', borderRadius: '6px' }}>
                                {item.tickerId}
                              </span>
                            )}
                          </div>
                          {item.industry && (
                            <div style={{ fontSize: '0.73rem', color: '#6b7280', marginTop: '0.15rem' }}>
                              {item.industry}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      {rowGain !== null && (
                        <span
                          style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.55rem',
                            borderRadius: '999px',
                            background: rowGain >= 0 ? '#f0fdf4' : '#fef2f2',
                            color: rowGain >= 0 ? '#15803d' : '#b91c1c',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {rowGain >= 0 ? '+' : ''}
                          {formatInr(rowGain)} ({rowGainPct >= 0 ? '+' : ''}
                          {rowGainPct.toFixed(1)}%)
                        </span>
                      )}

                      {!item.isManual && (nseAvail || bseAvail) && (
                        <select
                          value={item.exchange || 'NSE'}
                          onChange={(e) => {
                            const ex = e.target.value;
                            const nextPrice = ex === 'NSE' ? item.prices?.NSE : item.prices?.BSE;
                            handleUpdate(index, {
                              exchange: ex,
                              currentPrice: nextPrice != null ? String(nextPrice) : item.currentPrice,
                            });
                          }}
                          style={{
                            padding: '0.28rem 0.5rem',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '0.76rem',
                            fontWeight: 700,
                            background: '#f8fafc',
                            color: '#0f172a',
                            cursor: 'pointer',
                          }}
                        >
                          {nseAvail && <option value="NSE">NSE</option>}
                          {bseAvail && <option value="BSE">BSE</option>}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemove(index)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--negative)',
                          cursor: 'pointer',
                          padding: '0.35rem',
                        }}
                        title="Remove holding"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Bottom Row: Current Price + Buy Price + Quantity + Current Value */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
                      gap: '0.65rem',
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Current Price (₹)
                      </label>
                      {hasApiPrice ? (
                        <div
                          className="conversational-input"
                          style={{
                            background: '#f8fafc',
                            fontWeight: 600,
                            color: '#0f172a',
                            display: 'flex',
                            alignItems: 'center',
                            minHeight: '38px',
                          }}
                        >
                          {formatInr(item.currentPrice, 2)}
                        </div>
                      ) : (
                        <input
                          type="text"
                          inputMode="decimal"
                          className="conversational-input"
                          placeholder="0.00"
                          value={item.currentPrice ?? ''}
                          onChange={(e) => handleUpdate(index, { currentPrice: sanitizeDecimal(e.target.value) })}
                        />
                      )}
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Buy Price (₹)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="conversational-input"
                        placeholder="0.00"
                        value={item.buyPrice ?? ''}
                        onChange={(e) => handleUpdate(index, { buyPrice: sanitizeDecimal(e.target.value) })}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        No. of Shares
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="conversational-input"
                        placeholder="0"
                        value={item.quantity ?? ''}
                        onChange={(e) => handleUpdate(index, { quantity: sanitizeDecimal(e.target.value) })}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Current Value (₹)
                      </label>
                      {hasApiPrice || (Number(item.quantity) > 0 && Number(item.currentPrice) > 0) ? (
                        <div
                          className="conversational-input"
                          style={{
                            background: '#f8fafc',
                            fontWeight: 700,
                            color: '#0f172a',
                            display: 'flex',
                            alignItems: 'center',
                            minHeight: '38px',
                          }}
                        >
                          {formatInr(currVal)}
                        </div>
                      ) : (
                        <CurrencyInput
                          className="conversational-input"
                          placeholder="0"
                          value={item.currentValue ?? ''}
                          onValueChange={(v) => handleUpdate(index, { currentValue: toStored(v) })}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p style={{ fontSize: '0.8rem', color: '#6b7280', margin: 0 }}>
            Search above to add an NSE/BSE stock or ETF, or click &ldquo;Add Manual Stock / ETF&rdquo;.
          </p>
        )}
      </div>
    </div>
  );
};

export default B2BStocksTab;
