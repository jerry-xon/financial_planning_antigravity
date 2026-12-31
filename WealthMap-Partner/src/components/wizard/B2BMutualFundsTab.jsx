import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Plus, Trash2, TrendingUp, BarChart2, CheckCircle2, Clock, Scale, PieChart, Building2, RefreshCw } from 'lucide-react';
import { useFinancialPlan } from '../../lib/PartnerPlanContext';
import { invokePartnerApi } from '../../lib/partnerApi';
import { getSavingsMonthlyAmount } from '../../../../apps/web/src/components/DetailedFlow/savingsDetailSync';
import CurrencyInput from '../../../../apps/web/src/components/common/CurrencyInput';
import MfSchemeSearchBar, { textOf } from './MfSchemeSearchBar';
import MfSchemeResearchModal from './MfSchemeResearchModal';
import MfSchemeCompareModal from './MfSchemeCompareModal';
import MfPortfolioAnalysisModal from './MfPortfolioAnalysisModal';
import MfAmcExplorerModal from './MfAmcExplorerModal';

const navDayCache = new Map();
const navHistoryDayCache = new Map();

function countElapsedSipMonths(startDateStr, todayIso) {
  if (!startDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) return 0;
  if (startDateStr > todayIso) return 0;
  const [sy, sm, sd] = startDateStr.split('-').map(Number);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  let months = (ty - sy) * 12 + (tm - sm);
  if (td >= sd) months += 1;
  return Math.max(0, months);
}

function getPendingSipDates(lastAccruedDate, sipDayRaw, todayIso) {
  if (!lastAccruedDate || !/^\d{4}-\d{2}-\d{2}$/.test(lastAccruedDate)) return [];
  if (lastAccruedDate >= todayIso) return [];
  const sipDay = Math.min(28, Math.max(1, parseInt(sipDayRaw, 10) || Number(lastAccruedDate.slice(8, 10)) || 5));
  const [ly, lm] = lastAccruedDate.split('-').map(Number);
  const [ty, tm] = todayIso.split('-').map(Number);

  const dates = [];
  let y = ly;
  let m = lm;
  // Walk month by month up to current month (cap at 24 months safety)
  for (let i = 0; i < 24; i++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(sipDay).padStart(2, '0')}`;
    if (iso > lastAccruedDate && iso <= todayIso) {
      dates.push(iso);
    }
    if (y > ty || (y === ty && m >= tm)) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return dates;
}

function findNavOnOrAfter(sortedPoints, targetIso) {
  if (!Array.isArray(sortedPoints) || sortedPoints.length === 0) return null;
  for (const pt of sortedPoints) {
    if (pt?.date && pt.date >= targetIso && Number(pt.nav) > 0) {
      return { date: pt.date, nav: Number(pt.nav) };
    }
  }
  return null;
}

const toStored = (v) => (v == null ? '' : String(v));
const STAMP_DUTY_FACTOR = 0.99995; // 0.005% stamp duty on MF purchases

const sanitizeDecimal = (val) =>
  String(val ?? '')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');

const formatInr = (val) => {
  const num = Number(val);
  if (!num || Number.isNaN(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
};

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

function normalizeSipList(rawSip) {
  if (Array.isArray(rawSip)) {
    return rawSip.map((item) =>
      item && typeof item === 'object'
        ? item
        : { schemeName: 'Mutual Fund SIP', amount: toStored(item), units: '', currentValue: '', isManual: true },
    );
  }
  if (rawSip && typeof rawSip === 'object') {
    return [rawSip];
  }
  if (rawSip !== null && rawSip !== undefined && String(rawSip).trim() !== '') {
    return [{ schemeName: 'Mutual Fund SIP', amount: String(rawSip), units: '', currentValue: '', isManual: true }];
  }
  return [];
}

const B2BMutualFundsTab = () => {
  const {
    expenseCategories,
    setExpenseCategories,
    assetCategories,
    setAssetCategories,
  } = useFinancialPlan();

  const [analyzingState, setAnalyzingState] = useState(null); // { scheme, mode }
  const [compareOpen, setCompareOpen] = useState(false);
  const [portfolioAnalysisOpen, setPortfolioAnalysisOpen] = useState(false);
  const [amcExplorerOpen, setAmcExplorerOpen] = useState(false);
  const [refreshingNavs, setRefreshingNavs] = useState(false);
  const didAutoRefreshRef = useRef(false);

  const investments = assetCategories.investments || {};
  const mfConfig = investments.mutualFundsConfig || {};
  const investsInMf = mfConfig.investsInMutualFunds !== false; // default true
  const approvedByClient = mfConfig.approvedByClient === true;

  // Active lists (when investsInMf = true) vs Proposed lists (when investsInMf = false)
  const activeSipList = useMemo(
    () => normalizeSipList(expenseCategories.savings?.sip),
    [expenseCategories.savings?.sip],
  );
  const activeLumpsumList = useMemo(
    () => (Array.isArray(investments.mutualFundsBreakdown?.lumpsum) ? investments.mutualFundsBreakdown.lumpsum : []),
    [investments.mutualFundsBreakdown?.lumpsum],
  );

  const proposedSipList = useMemo(
    () => (Array.isArray(mfConfig.proposed?.sip) ? mfConfig.proposed.sip : []),
    [mfConfig.proposed?.sip],
  );
  const proposedLumpsumList = useMemo(
    () => (Array.isArray(mfConfig.proposed?.lumpsum) ? mfConfig.proposed.lumpsum : []),
    [mfConfig.proposed?.lumpsum],
  );

  const sipList = investsInMf ? activeSipList : proposedSipList;
  const lumpsumList = investsInMf ? activeLumpsumList : proposedLumpsumList;

  const totalMonthlySip = useMemo(
    () => getSavingsMonthlyAmount(sipList),
    [sipList],
  );
  const sipCorpusTotal = useMemo(
    () => sipList.reduce((sum, item) => sum + computeHoldingValue(item), 0),
    [sipList],
  );
  const lumpsumCorpusTotal = useMemo(
    () => lumpsumList.reduce((sum, item) => sum + computeHoldingValue(item), 0),
    [lumpsumList],
  );
  const totalPortfolioValue = sipCorpusTotal + lumpsumCorpusTotal;

  // Commit lists to active Savings + Assets (only when investsInMf OR approvedByClient)
  const syncToPlanTotals = useCallback(
    (nextSip, nextLumpsum, shouldApplyToTotals) => {
      if (shouldApplyToTotals) {
        const sipVal = nextSip.reduce((sum, item) => sum + computeHoldingValue(item), 0);
        const lumpVal = nextLumpsum.reduce((sum, item) => sum + computeHoldingValue(item), 0);
        const combined = sipVal + lumpVal;

        setExpenseCategories((prev) => ({
          ...prev,
          savings: {
            ...(prev.savings || {}),
            sip: nextSip.length ? nextSip : '',
          },
        }));

        setAssetCategories((prev) => ({
          ...prev,
          investments: {
            ...(prev.investments || {}),
            mutualFunds: combined > 0 || nextSip.length > 0 || nextLumpsum.length > 0
              ? String(Math.round(combined))
              : '',
            mutualFundsBreakdown: {
              sip: nextSip,
              lumpsum: nextLumpsum,
            },
          },
        }));
      } else {
        setExpenseCategories((prev) => ({
          ...prev,
          savings: {
            ...(prev.savings || {}),
            sip: '',
          },
        }));
        setAssetCategories((prev) => ({
          ...prev,
          investments: {
            ...(prev.investments || {}),
            mutualFunds: '',
            mutualFundsBreakdown: { sip: [], lumpsum: [] },
          },
        }));
      }
    },
    [setExpenseCategories, setAssetCategories],
  );

  const commitLists = useCallback(
    (nextSip, nextLumpsum) => {
      if (investsInMf) {
        syncToPlanTotals(nextSip, nextLumpsum, true);
      } else {
        setAssetCategories((prev) => ({
          ...prev,
          investments: {
            ...(prev.investments || {}),
            mutualFundsConfig: {
              ...(prev.investments?.mutualFundsConfig || {}),
              investsInMutualFunds: false,
              approvedByClient,
              proposed: { sip: nextSip, lumpsum: nextLumpsum },
            },
          },
        }));
        syncToPlanTotals(nextSip, nextLumpsum, approvedByClient);
      }
    },
    [investsInMf, approvedByClient, syncToPlanTotals, setAssetCategories],
  );

  const refreshNavs = useCallback(
    async (forceAll = false) => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const allItems = [...sipList, ...lumpsumList];
      const codesToFetch = Array.from(
        new Set(
          allItems
            .filter((it) => {
              if (!it?.schemeCode) return false;
              if (forceAll) return true;
              return !it.navDate || String(it.navDate) < todayIso;
            })
            .map((it) => String(it.schemeCode)),
        ),
      );

      // Check which active/approved SIPs have pending monthly installments to accrue via /nav
      const canAccrueSips = investsInMf || approvedByClient;
      const pendingByIndex = new Map();
      const navCodesNeeded = new Set();

      if (canAccrueSips) {
        sipList.forEach((sip, idx) => {
          if (!sip?.schemeCode || !(Number(sip.amount) > 0)) return;
          const anchor = sip.lastAccruedDate || sip.sipStartDate || '';
          if (!anchor) return;
          const pendingDates = getPendingSipDates(anchor, sip.sipDay, todayIso);
          if (pendingDates.length > 0) {
            pendingByIndex.set(idx, pendingDates);
            navCodesNeeded.add(String(sip.schemeCode));
          }
        });
      }

      if (codesToFetch.length === 0 && navCodesNeeded.size === 0) return;

      setRefreshingNavs(true);
      try {
        const latestByCode = new Map();
        await Promise.all(
          codesToFetch.map(async (code) => {
            const cacheKey = `${code}:${todayIso}`;
            if (!forceAll && navDayCache.has(cacheKey)) {
              latestByCode.set(code, navDayCache.get(cacheKey));
              return;
            }
            const res = await invokePartnerApi('get_mf_scheme_metrics', { schemeCode: code });
            const info = {
              latestNav: res?.latestNav ?? null,
              navDate: res?.navDate ?? null,
            };
            navDayCache.set(cacheKey, info);
            latestByCode.set(code, info);
          }),
        );

        const navSeriesByCode = new Map();
        if (navCodesNeeded.size > 0) {
          const fromDate = new Date();
          fromDate.setFullYear(fromDate.getFullYear() - 1);
          const fromIso = fromDate.toISOString().slice(0, 10);

          await Promise.all(
            Array.from(navCodesNeeded).map(async (code) => {
              const hKey = `${code}:${todayIso}`;
              if (!forceAll && navHistoryDayCache.has(hKey)) {
                navSeriesByCode.set(code, navHistoryDayCache.get(hKey));
                return;
              }
              const res = await invokePartnerApi('get_mf_scheme_nav', {
                schemeCode: code,
                from: fromIso,
                to: todayIso,
              });
              const pts = (Array.isArray(res?.points) ? res.points : [])
                .filter((p) => p?.date && Number(p?.nav) > 0)
                .sort((a, b) => String(a.date).localeCompare(String(b.date)));
              navHistoryDayCache.set(hKey, pts);
              navSeriesByCode.set(code, pts);
            }),
          );
        }

        const applyFreshNav = (item) => {
          if (!item?.schemeCode) return item;
          const fresh = latestByCode.get(String(item.schemeCode));
          if (!fresh || fresh.latestNav == null) return item;
          const navNum = Number(fresh.latestNav);
          const unitsNum = parseFloat(item.units);
          const nextVal =
            Number.isFinite(unitsNum) && unitsNum > 0 && Number.isFinite(navNum) && navNum > 0
              ? String(Math.round(unitsNum * navNum))
              : item.currentValue;
          return {
            ...item,
            latestNav: fresh.latestNav,
            navDate: fresh.navDate || item.navDate,
            currentValue: nextVal,
          };
        };

        const nextSip = sipList.map((sip, idx) => {
          let updated = applyFreshNav(sip);
          const pendingDates = pendingByIndex.get(idx);
          if (pendingDates && pendingDates.length > 0) {
            const pts = navSeriesByCode.get(String(updated.schemeCode)) || [];
            const sipAmt = Number(updated.amount) || 0;
            let accUnits = parseFloat(updated.units) || 0;
            let accInvested = parseFloat(updated.investedAmount) || 0;
            let accMonths = parseInt(updated.monthsInvested, 10) || 0;
            let lastDate = updated.lastAccruedDate || updated.sipStartDate || '';

            for (const d of pendingDates) {
              const navPt = findNavOnOrAfter(pts, d);
              if (!navPt) continue;
              accUnits += (sipAmt * STAMP_DUTY_FACTOR) / navPt.nav;
              accInvested += sipAmt;
              accMonths += 1;
              if (d > lastDate) lastDate = d;
            }

            if (lastDate !== (updated.lastAccruedDate || updated.sipStartDate || '')) {
              const latestNavNum = Number(updated.latestNav);
              updated = {
                ...updated,
                units: accUnits > 0 ? accUnits.toFixed(3) : updated.units,
                investedAmount: accInvested > 0 ? String(Math.round(accInvested)) : updated.investedAmount,
                monthsInvested: accMonths > 0 ? String(accMonths) : updated.monthsInvested,
                lastAccruedDate: lastDate,
                currentValue:
                  Number.isFinite(latestNavNum) && latestNavNum > 0 && accUnits > 0
                    ? String(Math.round(accUnits * latestNavNum))
                    : updated.currentValue,
              };
            }
          }
          return updated;
        });

        const nextLumpsum = lumpsumList.map(applyFreshNav);
        commitLists(nextSip, nextLumpsum);
      } catch {
        // Keep existing NAV snapshot silently if refresh fails
      } finally {
        setRefreshingNavs(false);
      }
    },
    [sipList, lumpsumList, investsInMf, approvedByClient, commitLists],
  );

  // Auto-refresh stale NAVs once when opening Tab 6
  useEffect(() => {
    if (didAutoRefreshRef.current) return;
    if (sipList.length === 0 && lumpsumList.length === 0) return;
    didAutoRefreshRef.current = true;
    refreshNavs(false);
  }, [sipList.length, lumpsumList.length, refreshNavs]);

  const handleToggleInvestsInMf = useCallback(
    (checked) => {
      setAssetCategories((prev) => ({
        ...prev,
        investments: {
          ...(prev.investments || {}),
          mutualFundsConfig: {
            ...(prev.investments?.mutualFundsConfig || {}),
            investsInMutualFunds: checked,
            approvedByClient: checked ? false : approvedByClient,
            proposed: prev.investments?.mutualFundsConfig?.proposed || { sip: [], lumpsum: [] },
          },
        },
      }));

      if (checked) {
        syncToPlanTotals(activeSipList, activeLumpsumList, true);
      } else {
        syncToPlanTotals(proposedSipList, proposedLumpsumList, approvedByClient);
      }
    },
    [
      approvedByClient,
      activeSipList,
      activeLumpsumList,
      proposedSipList,
      proposedLumpsumList,
      syncToPlanTotals,
      setAssetCategories,
    ],
  );

  const handleToggleApprovedByClient = useCallback(
    (checked) => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const defaultDay = String(Math.min(28, new Date().getDate()));
      const stampedSips = checked
        ? proposedSipList.map((s) => ({
            ...s,
            sipStartDate: s.sipStartDate || todayIso,
            sipDay: s.sipDay || defaultDay,
            monthsInvested: s.monthsInvested || '1',
            investedAmount: s.investedAmount || s.amount || '',
            lastAccruedDate: s.lastAccruedDate || todayIso,
          }))
        : proposedSipList;

      setAssetCategories((prev) => ({
        ...prev,
        investments: {
          ...(prev.investments || {}),
          mutualFundsConfig: {
            ...(prev.investments?.mutualFundsConfig || {}),
            investsInMutualFunds: false,
            approvedByClient: checked,
            proposed: { sip: stampedSips, lumpsum: proposedLumpsumList },
          },
        },
      }));
      syncToPlanTotals(stampedSips, proposedLumpsumList, checked);
    },
    [proposedSipList, proposedLumpsumList, syncToPlanTotals, setAssetCategories],
  );

  const makeSchemeItem = (scheme, isSip) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const defaultDay = String(Math.min(28, new Date().getDate()));
    return {
      schemeCode: scheme.schemeCode ?? null,
      schemeName: textOf(scheme.schemeName) || (isSip ? 'Mutual Fund SIP' : 'Mutual Fund'),
      amc: textOf(scheme.amc),
      category: textOf(scheme.category),
      subCategory: textOf(scheme.subCategory),
      plan: textOf(scheme.plan),
      option: textOf(scheme.option),
      latestNav:
        typeof scheme.latestNav === 'object'
          ? scheme.latestNav?.nav ?? null
          : scheme.latestNav ?? null,
      navDate: textOf(scheme.navDate) || null,
      expenseRatio: scheme.expenseRatio ?? null,
      ...(isSip
        ? {
            amount: '',
            sipStartDate: '',
            sipDay: defaultDay,
            monthsInvested: '',
            investedAmount: '',
            lastAccruedDate: todayIso,
          }
        : { investmentAmount: '' }),
      units: '',
      currentValue: '',
    };
  };

  const handleSelectSipScheme = useCallback(
    (scheme) => {
      const exists =
        scheme.schemeCode != null &&
        sipList.some((item) => String(item.schemeCode) === String(scheme.schemeCode));
      if (exists) return;
      commitLists([...sipList, makeSchemeItem(scheme, true)], lumpsumList);
    },
    [sipList, lumpsumList, commitLists],
  );

  const handleSelectLumpsumScheme = useCallback(
    (scheme) => {
      const exists =
        scheme.schemeCode != null &&
        lumpsumList.some((item) => String(item.schemeCode) === String(scheme.schemeCode));
      if (exists) return;
      commitLists(sipList, [...lumpsumList, makeSchemeItem(scheme, false)]);
    },
    [sipList, lumpsumList, commitLists],
  );

  const handleAddManualSip = useCallback(() => {
    commitLists(
      [
        ...sipList,
        {
          schemeCode: null,
          schemeName: '',
          amc: '',
          amount: '',
          units: '',
          currentValue: '',
          isManual: true,
        },
      ],
      lumpsumList,
    );
  }, [sipList, lumpsumList, commitLists]);

  const handleAddManualLumpsum = useCallback(() => {
    commitLists(sipList, [
      ...lumpsumList,
      {
        schemeCode: null,
        schemeName: '',
        amc: '',
        investmentAmount: '',
        units: '',
        currentValue: '',
        isManual: true,
      },
    ]);
  }, [sipList, lumpsumList, commitLists]);

  const handleUpdateSip = useCallback(
    (index, patch) => {
      const next = sipList.map((item, i) => (i === index ? { ...item, ...patch } : item));
      commitLists(next, lumpsumList);
    },
    [sipList, lumpsumList, commitLists],
  );

  const handleRemoveSip = useCallback(
    (index) => {
      const next = [...sipList];
      next.splice(index, 1);
      commitLists(next, lumpsumList);
    },
    [sipList, lumpsumList, commitLists],
  );

  const handleUpdateLumpsum = useCallback(
    (index, patch) => {
      const next = lumpsumList.map((item, i) => (i === index ? { ...item, ...patch } : item));
      commitLists(sipList, next);
    },
    [sipList, lumpsumList, commitLists],
  );

  const handleRemoveLumpsum = useCallback(
    (index) => {
      const next = [...lumpsumList];
      next.splice(index, 1);
      commitLists(sipList, next);
    },
    [sipList, lumpsumList, commitLists],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingBottom: '2rem' }}>
      {/* Top Question + Live Portfolio Summary */}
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
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.6rem',
            cursor: 'pointer',
            fontSize: '0.96rem',
            fontWeight: 700,
            color: '#0f172a',
          }}
        >
          <input
            type="checkbox"
            checked={investsInMf}
            onChange={(e) => handleToggleInvestsInMf(e.target.checked)}
            style={{ width: 18, height: 18, accentColor: 'var(--primary)', cursor: 'pointer' }}
          />
          Do you invest in Mutual Funds?
        </label>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 600 }}>
          <span style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.22rem 0.6rem', borderRadius: '999px', color: '#334155' }}>
            Monthly SIP: {formatInr(totalMonthlySip)}/mo
          </span>
          <span style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.22rem 0.6rem', borderRadius: '999px', color: '#334155' }}>
            SIP Corpus: {formatInr(sipCorpusTotal)}
          </span>
          <span style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.22rem 0.6rem', borderRadius: '999px', color: '#334155' }}>
            Lumpsum: {formatInr(lumpsumCorpusTotal)}
          </span>
          {(() => {
            const grossInv =
              sipList.reduce((s, x) => s + (Number(x.investedAmount) || 0), 0) +
              lumpsumList.reduce((s, x) => s + (Number(x.investmentAmount) || 0), 0);
            if (!(grossInv > 0)) return null;
            return (
              <span
                title="Net Total Amount Invested after 0.005% stamp duty"
                style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.22rem 0.6rem', borderRadius: '999px', color: '#334155' }}
              >
                Total Invested: {formatInr(Math.round(grossInv * STAMP_DUTY_FACTOR))}
              </span>
            );
          })()}
          <span style={{ background: '#eef2ff', color: 'var(--primary)', padding: '0.24rem 0.7rem', borderRadius: '999px', fontWeight: 700 }}>
            Portfolio Total: {formatInr(totalPortfolioValue)}
          </span>
          <button
            type="button"
            onClick={() => setPortfolioAnalysisOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.32rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid var(--primary)',
              background: 'var(--primary)',
              color: '#ffffff',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <PieChart size={14} /> Portfolio Analysis
          </button>
          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.32rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid var(--primary)',
              background: '#ffffff',
              color: 'var(--primary)',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Scale size={14} /> Compare Schemes
          </button>
          <button
            type="button"
            onClick={() => refreshNavs(true)}
            disabled={refreshingNavs || (sipList.length === 0 && lumpsumList.length === 0)}
            title="Fetch latest NAVs from WealthTicker and recalculate portfolio values"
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
              cursor: refreshingNavs ? 'wait' : 'pointer',
              opacity: sipList.length === 0 && lumpsumList.length === 0 ? 0.5 : 1,
            }}
          >
            <RefreshCw size={13} className={refreshingNavs ? 'spin' : ''} />
            {refreshingNavs ? 'Refreshing...' : 'Refresh NAVs'}
          </button>
          <button
            type="button"
            onClick={() => setAmcExplorerOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.32rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Building2 size={14} /> Fund Houses
          </button>
        </div>
      </div>

      {/* Build Portfolio Banner + Approved by Client Gate (when investsInMf === false) */}
      {!investsInMf && (
        <div
          style={{
            padding: '0.95rem 1.15rem',
            borderRadius: '12px',
            border: approvedByClient ? '1px solid #86efac' : '1px solid #fcd34d',
            background: approvedByClient ? '#f0fdf4' : '#fffbeb',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.94rem', fontWeight: 700, color: '#0f172a' }}>
              {approvedByClient ? (
                <CheckCircle2 size={17} style={{ color: '#15803d' }} />
              ) : (
                <Clock size={17} style={{ color: '#b45309' }} />
              )}
              Build Portfolio (Proposed Mutual Fund Plan)
            </div>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem', color: '#475569' }}>
              {approvedByClient
                ? 'Approved by client — Monthly SIPs and Portfolio Value are now included in Savings & Assets.'
                : 'Draft mode — Proposed SIPs and Lumpsum values will NOT affect Savings or Assets until Approved by client is checked.'}
            </p>
          </div>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.85rem',
              borderRadius: '8px',
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              cursor: 'pointer',
              fontSize: '0.84rem',
              fontWeight: 700,
              color: approvedByClient ? '#15803d' : '#0f172a',
            }}
          >
            <input
              type="checkbox"
              checked={approvedByClient}
              onChange={(e) => handleToggleApprovedByClient(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: '#15803d', cursor: 'pointer' }}
            />
            Approved by client
          </label>
        </div>
      )}

      {/* ── Section 1: Mutual Fund SIPs ──────────────────────────────────── */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TrendingUp size={17} style={{ color: 'var(--primary)' }} />
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#111827' }}>
              1. Mutual Fund SIPs
            </h3>
            {totalMonthlySip > 0 && (
              <span
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  color: 'var(--primary)',
                  background: '#eef2ff',
                  padding: '0.16rem 0.55rem',
                  borderRadius: '999px',
                }}
              >
                {formatInr(totalMonthlySip)}/mo • Corpus: {formatInr(sipCorpusTotal)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddManualSip}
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
            <Plus size={14} /> Add Manual SIP
          </button>
        </div>

        <MfSchemeSearchBar
          onSelectScheme={handleSelectSipScheme}
          addedSchemeCodes={sipList.map((s) => s.schemeCode).filter(Boolean)}
        />

        {sipList.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            {sipList.map((sip, index) => {
              const calcVal = computeHoldingValue(sip);
              const hasNavCalc = sip.latestNav != null && Number(sip.latestNav) > 0 && !sip.isManual;
              return (
                <div
                  key={sip.schemeCode ? `mf-sip-${sip.schemeCode}` : `mf-sip-manual-${index}`}
                  style={{
                    padding: '0.75rem 0.85rem',
                    background: '#ffffff',
                    border: '1px solid #e5e7eb',
                    borderRadius: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.65rem',
                  }}
                >
                  {/* Top Row: Scheme Name + Analyze + Remove */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                    <div style={{ flex: 1 }}>
                      {sip.isManual ? (
                        <input
                          type="text"
                          className="conversational-input"
                          value={sip.schemeName || ''}
                          onChange={(e) => handleUpdateSip(index, { schemeName: e.target.value })}
                          placeholder="Enter mutual fund scheme name"
                          style={{ fontSize: '0.9rem' }}
                        />
                      ) : (
                        <>
                          <div style={{ fontSize: '0.92rem', fontWeight: 600, color: '#111827' }}>
                            {sip.schemeName}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#6b7280', marginTop: '0.15rem' }}>
                            {[
                              sip.amc,
                              sip.subCategory || sip.category,
                              [sip.plan, sip.option].filter(Boolean).join(' · '),
                              sip.latestNav != null ? `NAV ₹${Number(sip.latestNav).toFixed(4)}` : '',
                              sip.navDate ? `(${sip.navDate})` : '',
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        </>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                      {(() => {
                        const invAmt = Number(sip.investedAmount) || 0;
                        const netInv = Math.round(invAmt * STAMP_DUTY_FACTOR);
                        const gain = calcVal > 0 && netInv > 0 ? calcVal - netInv : null;
                        if (gain === null) return null;
                        return (
                          <span
                            style={{
                              fontSize: '0.73rem',
                              fontWeight: 700,
                              padding: '0.2rem 0.5rem',
                              borderRadius: '999px',
                              background: gain >= 0 ? '#f0fdf4' : '#fef2f2',
                              color: gain >= 0 ? '#15803d' : '#b91c1c',
                              whiteSpace: 'nowrap',
                              marginRight: '0.2rem',
                            }}
                          >
                            {gain >= 0 ? '+' : ''}
                            {formatInr(gain)}
                          </span>
                        );
                      })()}
                      <button
                        type="button"
                        disabled={!sip.schemeCode}
                        onClick={() => sip.schemeCode && setAnalyzingState({ scheme: sip, mode: 'sip' })}
                        title={
                          sip.schemeCode
                            ? 'Analyze scheme metrics, NAV history & SIP projections'
                            : 'Select a scheme from search to analyze'
                        }
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          padding: '0.36rem 0.6rem',
                          borderRadius: '7px',
                          border: '1px solid #cbd5e1',
                          background: sip.schemeCode ? '#f8fafc' : '#f3f4f6',
                          color: sip.schemeCode ? 'var(--primary)' : '#9ca3af',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          cursor: sip.schemeCode ? 'pointer' : 'not-allowed',
                          opacity: sip.schemeCode ? 1 : 0.6,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <BarChart2 size={14} />
                        Analyze
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveSip(index)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--negative)',
                          cursor: 'pointer',
                          padding: '0.4rem',
                        }}
                        title="Remove SIP"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Bottom Row: Monthly SIP Amount + Start Date + Months + Total Invested + Units + Current Value */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
                      gap: '0.65rem',
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Monthly SIP (₹)
                      </label>
                      <CurrencyInput
                        className="conversational-input"
                        placeholder="0"
                        value={sip.amount ?? ''}
                        onValueChange={(v) => {
                          const amount = toStored(v);
                          const numAmt = parseFloat(amount);
                          const months = parseFloat(sip.monthsInvested);
                          const autoInv =
                            Number.isFinite(numAmt) && numAmt > 0 && Number.isFinite(months) && months > 0
                              ? String(Math.round(numAmt * months))
                              : sip.investedAmount;

                          if (!investsInMf && hasNavCalc) {
                            const nav = parseFloat(sip.latestNav);
                            if (Number.isFinite(numAmt) && numAmt > 0) {
                              handleUpdateSip(index, {
                                amount,
                                investedAmount: autoInv || amount,
                                monthsInvested: sip.monthsInvested || '1',
                                units: (numAmt / nav).toFixed(3),
                                currentValue: String(Math.round(numAmt)),
                              });
                              return;
                            }
                            handleUpdateSip(index, { amount, units: '', currentValue: '', investedAmount: '' });
                            return;
                          }
                          handleUpdateSip(index, { amount, investedAmount: autoInv });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        SIP Start Date
                      </label>
                      <input
                        type="date"
                        className="conversational-input"
                        value={sip.sipStartDate ?? ''}
                        onChange={(e) => {
                          const sipStartDate = e.target.value;
                          const todayIso = new Date().toISOString().slice(0, 10);
                          const elapsed = countElapsedSipMonths(sipStartDate, todayIso);
                          const sipDay = sipStartDate
                            ? String(Math.min(28, Math.max(1, Number(sipStartDate.slice(8, 10)) || 5)))
                            : sip.sipDay || '5';
                          const numAmt = parseFloat(sip.amount);
                          const nextInvested =
                            elapsed > 0 && Number.isFinite(numAmt) && numAmt > 0
                              ? String(Math.round(numAmt * elapsed))
                              : sip.investedAmount;
                          handleUpdateSip(index, {
                            sipStartDate,
                            sipDay,
                            monthsInvested: elapsed > 0 ? String(elapsed) : sip.monthsInvested,
                            investedAmount: nextInvested,
                            lastAccruedDate: sip.lastAccruedDate || todayIso,
                          });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Months Invested
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="conversational-input"
                        placeholder="e.g. 40"
                        value={sip.monthsInvested ?? ''}
                        onChange={(e) => {
                          const monthsInvested = sanitizeDecimal(e.target.value);
                          const numMonths = parseFloat(monthsInvested);
                          const numAmt = parseFloat(sip.amount);
                          const todayIso = new Date().toISOString().slice(0, 10);
                          const nextInvested =
                            Number.isFinite(numMonths) && numMonths > 0 && Number.isFinite(numAmt) && numAmt > 0
                              ? String(Math.round(numAmt * numMonths))
                              : monthsInvested === ''
                              ? ''
                              : sip.investedAmount;
                          handleUpdateSip(index, {
                            monthsInvested,
                            investedAmount: nextInvested,
                            lastAccruedDate: sip.lastAccruedDate || todayIso,
                          });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Total Invested (₹)
                      </label>
                      <CurrencyInput
                        className="conversational-input"
                        placeholder="0"
                        value={sip.investedAmount ?? ''}
                        onValueChange={(v) => {
                          const todayIso = new Date().toISOString().slice(0, 10);
                          handleUpdateSip(index, {
                            investedAmount: toStored(v),
                            lastAccruedDate: sip.lastAccruedDate || todayIso,
                          });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        No. of Units
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="conversational-input"
                        placeholder="0.000"
                        value={sip.units ?? ''}
                        onChange={(e) => {
                          const units = sanitizeDecimal(e.target.value);
                          const nav = parseFloat(sip.latestNav);
                          const numUnits = parseFloat(units);
                          const nextVal =
                            hasNavCalc && Number.isFinite(numUnits) && numUnits >= 0
                              ? String(Math.round(numUnits * nav))
                              : sip.currentValue;
                          handleUpdateSip(index, { units, currentValue: nextVal });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Current Value (₹)
                      </label>
                      {hasNavCalc ? (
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
                          {formatInr(calcVal)}
                        </div>
                      ) : (
                        <CurrencyInput
                          className="conversational-input"
                          placeholder="0"
                          value={sip.currentValue ?? ''}
                          onValueChange={(v) => handleUpdateSip(index, { currentValue: toStored(v) })}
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
            Search above to add a mutual fund SIP scheme, or click &ldquo;Add Manual SIP&rdquo;.
          </p>
        )}
      </div>

      {/* ── Section 2: Lumpsum Holdings ──────────────────────────────────── */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TrendingUp size={17} style={{ color: 'var(--primary)' }} />
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#111827' }}>
              2. Lumpsum Holdings
            </h3>
            {lumpsumCorpusTotal > 0 && (
              <span
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  color: 'var(--primary)',
                  background: '#eef2ff',
                  padding: '0.16rem 0.55rem',
                  borderRadius: '999px',
                }}
              >
                Total: {formatInr(lumpsumCorpusTotal)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddManualLumpsum}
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
            <Plus size={14} /> Add Manual Lumpsum
          </button>
        </div>

        <MfSchemeSearchBar
          onSelectScheme={handleSelectLumpsumScheme}
          addedSchemeCodes={lumpsumList.map((s) => s.schemeCode).filter(Boolean)}
          placeholder="Search scheme for Lumpsum investment..."
        />

        {lumpsumList.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            {lumpsumList.map((item, index) => {
              const calcVal = computeHoldingValue(item);
              const investedAmt = Number(item.investmentAmount) || 0;
              const netInvestedAmt = Math.round(investedAmt * STAMP_DUTY_FACTOR);
              const gain = calcVal > 0 && netInvestedAmt > 0 ? calcVal - netInvestedAmt : null;
              const hasNavCalc = item.latestNav != null && Number(item.latestNav) > 0 && !item.isManual;

              return (
                <div
                  key={item.schemeCode ? `mf-lump-${item.schemeCode}` : `mf-lump-manual-${index}`}
                  style={{
                    padding: '0.75rem 0.85rem',
                    background: '#ffffff',
                    border: '1px solid #e5e7eb',
                    borderRadius: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.65rem',
                  }}
                >
                  {/* Top Row */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                    <div style={{ flex: 1 }}>
                      {item.isManual ? (
                        <input
                          type="text"
                          className="conversational-input"
                          value={item.schemeName || ''}
                          onChange={(e) => handleUpdateLumpsum(index, { schemeName: e.target.value })}
                          placeholder="Enter mutual fund scheme name"
                          style={{ fontSize: '0.9rem' }}
                        />
                      ) : (
                        <>
                          <div style={{ fontSize: '0.92rem', fontWeight: 600, color: '#111827' }}>
                            {item.schemeName}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#6b7280', marginTop: '0.15rem' }}>
                            {[
                              item.amc,
                              item.subCategory || item.category,
                              [item.plan, item.option].filter(Boolean).join(' · '),
                              item.latestNav != null ? `NAV ₹${Number(item.latestNav).toFixed(4)}` : '',
                              item.navDate ? `(${item.navDate})` : '',
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        </>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                      {gain !== null && (
                        <span
                          style={{
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.5rem',
                            borderRadius: '999px',
                            background: gain >= 0 ? '#f0fdf4' : '#fef2f2',
                            color: gain >= 0 ? '#15803d' : '#b91c1c',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {gain >= 0 ? '+' : ''}
                          {formatInr(gain)}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={!item.schemeCode}
                        onClick={() =>
                          item.schemeCode &&
                          setAnalyzingState({
                            scheme: { ...item, amount: calcVal || investedAmt },
                            mode: 'lumpsum',
                          })
                        }
                        title={
                          item.schemeCode
                            ? 'Analyze scheme metrics, NAV history & Lumpsum projections'
                            : 'Select a scheme from search to analyze'
                        }
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          padding: '0.36rem 0.6rem',
                          borderRadius: '7px',
                          border: '1px solid #cbd5e1',
                          background: item.schemeCode ? '#f8fafc' : '#f3f4f6',
                          color: item.schemeCode ? 'var(--primary)' : '#9ca3af',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          cursor: item.schemeCode ? 'pointer' : 'not-allowed',
                          opacity: item.schemeCode ? 1 : 0.6,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <BarChart2 size={14} />
                        Analyze
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveLumpsum(index)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--negative)',
                          cursor: 'pointer',
                          padding: '0.4rem',
                        }}
                        title="Remove Lumpsum holding"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Bottom Row: Investment Amount + No. of Units + Current Value */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                      gap: '0.65rem',
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Investment Amount (₹)
                      </label>
                      <CurrencyInput
                        className="conversational-input"
                        placeholder="0"
                        value={item.investmentAmount ?? ''}
                        onValueChange={(v) => {
                          const investmentAmount = toStored(v);
                          if (!investsInMf && hasNavCalc) {
                            const numAmt = parseFloat(investmentAmount);
                            const nav = parseFloat(item.latestNav);
                            if (Number.isFinite(numAmt) && numAmt > 0) {
                              handleUpdateLumpsum(index, {
                                investmentAmount,
                                units: (numAmt / nav).toFixed(3),
                                currentValue: String(Math.round(numAmt)),
                              });
                              return;
                            }
                            handleUpdateLumpsum(index, { investmentAmount, units: '', currentValue: '' });
                            return;
                          }
                          handleUpdateLumpsum(index, { investmentAmount });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        No. of Units
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="conversational-input"
                        placeholder="0.000"
                        value={item.units ?? ''}
                        onChange={(e) => {
                          const units = sanitizeDecimal(e.target.value);
                          const nav = parseFloat(item.latestNav);
                          const numUnits = parseFloat(units);
                          const nextVal =
                            hasNavCalc && Number.isFinite(numUnits) && numUnits >= 0
                              ? String(Math.round(numUnits * nav))
                              : item.currentValue;
                          handleUpdateLumpsum(index, { units, currentValue: nextVal });
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600, display: 'block', marginBottom: '0.2rem' }}>
                        Current Value (₹)
                      </label>
                      {hasNavCalc ? (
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
                          {formatInr(calcVal)}
                        </div>
                      ) : (
                        <CurrencyInput
                          className="conversational-input"
                          placeholder="0"
                          value={item.currentValue ?? ''}
                          onValueChange={(v) =>
                            handleUpdateLumpsum(index, { currentValue: toStored(v) })
                          }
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
            Search above to add a Lumpsum holding, or click &ldquo;Add Manual Lumpsum&rdquo;.
          </p>
        )}
      </div>

      <MfSchemeResearchModal
        isOpen={!!analyzingState}
        onClose={() => setAnalyzingState(null)}
        scheme={analyzingState?.scheme || null}
        mode={analyzingState?.mode || 'sip'}
      />

      <MfSchemeCompareModal
        isOpen={compareOpen}
        onClose={() => setCompareOpen(false)}
        initialSchemes={[...sipList, ...lumpsumList]}
      />

      <MfPortfolioAnalysisModal
        isOpen={portfolioAnalysisOpen}
        onClose={() => setPortfolioAnalysisOpen(false)}
        sipList={sipList}
        lumpsumList={lumpsumList}
        isProposed={!investsInMf}
        approvedByClient={approvedByClient}
      />

      <MfAmcExplorerModal
        isOpen={amcExplorerOpen}
        onClose={() => setAmcExplorerOpen(false)}
        onAddToSip={(scheme) => {
          handleSelectSipScheme(scheme);
          setAmcExplorerOpen(false);
        }}
        onAddToLumpsum={(scheme) => {
          handleSelectLumpsumScheme(scheme);
          setAmcExplorerOpen(false);
        }}
      />
    </div>
  );
};

export default B2BMutualFundsTab;
