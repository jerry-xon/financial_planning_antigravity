import React from 'react';
import {
  ArrowLeft,
  TrendingUp,
  Landmark,
  Calculator,
  Sparkles,
  PiggyBank,
  Home,
  Car,
  Bike,
  GraduationCap,
  Wallet,
  ArrowDownUp,
} from 'lucide-react';
import SIPCalculator from '../../../apps/web/src/components/Calculators/SIPCalculator';
import LumpsumCalculator from '../../../apps/web/src/components/Calculators/LumpsumCalculator';
import EquityCalculator from '../../../apps/web/src/components/Calculators/EquityCalculator';
import PPFCalculator from '../../../apps/web/src/components/Calculators/PPFCalculator';
import NPSCalculator from '../../../apps/web/src/components/Calculators/NPSCalculator';
import FDCalculator from '../../../apps/web/src/components/Calculators/FDCalculator';
import RDCalculator from '../../../apps/web/src/components/Calculators/RDCalculator';
import SWPCalculator from '../../../apps/web/src/components/Calculators/SWPCalculator';
import HomeLoanCalculator from '../../../apps/web/src/components/Calculators/HomeLoanCalculator';
import CarLoanCalculator from '../../../apps/web/src/components/Calculators/CarLoanCalculator';
import TwoWheelerCalculator from '../../../apps/web/src/components/Calculators/TwoWheelerCalculator';
import PersonalLoanCalculator from '../../../apps/web/src/components/Calculators/PersonalLoanCalculator';
import EducationLoanCalculator from '../../../apps/web/src/components/Calculators/EducationLoanCalculator';

export const CALCULATOR_GROUPS = [
  {
    id: 'wealth',
    title: 'Wealth & Growth',
    subtitle: 'Simulate SIPs, lumpsum, equity, fixed-income, retirement, and SWP cash flows.',
    items: [
      { id: 'sip', label: 'SIP Calculator', desc: 'Monthly mutual fund compounding & goal withdrawals', icon: TrendingUp, Component: SIPCalculator },
      { id: 'lumpsum', label: 'Lumpsum Calculator', desc: 'One-time investment growth & goal drawdowns', icon: Sparkles, Component: LumpsumCalculator },
      { id: 'equity', label: 'Direct Equity', desc: 'Stocks & ETFs growth trajectory', icon: TrendingUp, Component: EquityCalculator },
      { id: 'swp', label: 'SWP Calculator', desc: 'Systematic monthly withdrawal & remaining corpus', icon: ArrowDownUp, Component: SWPCalculator },
      { id: 'ppf', label: 'PPF Calculator', desc: '15-year tax-free PPF compounding schedule', icon: PiggyBank, Component: PPFCalculator },
      { id: 'nps', label: 'NPS Calculator', desc: 'Retirement corpus & annuity projection', icon: Wallet, Component: NPSCalculator },
      { id: 'fd', label: 'FD Calculator', desc: 'Fixed deposit interest & maturity schedule', icon: Landmark, Component: FDCalculator },
      { id: 'rd', label: 'RD Calculator', desc: 'Recurring deposit monthly compounding', icon: Calculator, Component: RDCalculator },
    ],
  },
  {
    id: 'loans',
    title: 'Loans & EMIs',
    subtitle: 'Analyze amortization, interest outgo, and prepayment impact.',
    items: [
      { id: 'homeLoan', label: 'Home Loan Calculator', desc: 'Mortgage amortization & prepayment savings', icon: Home, Component: HomeLoanCalculator },
      { id: 'carLoan', label: 'Car Loan Calculator', desc: 'Auto loan EMI & interest breakdown', icon: Car, Component: CarLoanCalculator },
      { id: 'twoWheelerLoan', label: 'Two-Wheeler Loan', desc: 'Two-wheeler EMI schedule', icon: Bike, Component: TwoWheelerCalculator },
      { id: 'personalLoan', label: 'Personal Loan', desc: 'Personal loan amortization & payoff', icon: Wallet, Component: PersonalLoanCalculator },
      { id: 'educationLoan', label: 'Education Loan', desc: 'Education loan repayment schedule', icon: GraduationCap, Component: EducationLoanCalculator },
    ],
  },
];

const ALL_CALCULATORS = CALCULATOR_GROUPS.flatMap((g) => g.items);

export function CalculatorsTab({
  selectedCalculatorId,
  onSelectCalculator,
  returnLabel,
  onReturnToReport,
}) {
  const activeCalc = ALL_CALCULATORS.find((c) => c.id === selectedCalculatorId) || null;

  if (activeCalc) {
    const ActiveComponent = activeCalc.Component;
    return (
      <div className="b2b-calc-detail">
        <div className="b2b-calc-topbar">
          <button
            type="button"
            className="b2b-calc-back-btn"
            onClick={() => {
              if (onReturnToReport) {
                onReturnToReport();
              } else {
                onSelectCalculator(null);
              }
            }}
          >
            <ArrowLeft size={16} />
            {returnLabel && onReturnToReport
              ? `Back to ${returnLabel} (Esc)`
              : 'Back to all calculators'}
          </button>
          <span className="b2b-calc-active-title">{activeCalc.label}</span>
        </div>

        <ActiveComponent />

        <style>{`
          .b2b-calc-detail { display: flex; flex-direction: column; gap: 1rem; }
          .b2b-calc-topbar {
            display: flex; align-items: center; justify-content: space-between;
            gap: 1rem; flex-wrap: wrap; padding-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0;
          }
          .b2b-calc-back-btn {
            display: inline-flex; align-items: center; gap: 0.45rem;
            padding: 0.45rem 0.85rem; border-radius: 8px; border: 1px solid #cbd5e1;
            background: #fff; color: var(--text-main); font-size: 0.85rem; font-weight: 600; cursor: pointer;
          }
          .b2b-calc-back-btn:hover { background: #f8fafc; border-color: var(--primary); }
          .b2b-calc-active-title { font-size: 1rem; font-weight: 700; color: var(--primary); }
        `}</style>
      </div>
    );
  }

  return (
    <div className="b2b-calc-hub">
      {CALCULATOR_GROUPS.map((group) => (
        <section key={group.id} className="b2b-calc-group">
          <div className="b2b-calc-group-head">
            <h3>{group.title}</h3>
            <p>{group.subtitle}</p>
          </div>
          <div className="b2b-calc-grid">
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="b2b-calc-card"
                  onClick={() => onSelectCalculator(item.id)}
                >
                  <span className="b2b-calc-icon">
                    <Icon size={20} />
                  </span>
                  <span className="b2b-calc-card-text">
                    <strong>{item.label}</strong>
                    <small>{item.desc}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      <style>{`
        .b2b-calc-hub { display: flex; flex-direction: column; gap: 2rem; }
        .b2b-calc-group-head h3 { margin: 0 0 0.25rem; font-size: 1.15rem; color: var(--text-main); }
        .b2b-calc-group-head p { margin: 0 0 1rem; font-size: 0.86rem; color: var(--text-muted); }
        .b2b-calc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0.9rem; }
        .b2b-calc-card {
          display: flex; align-items: flex-start; gap: 0.85rem; padding: 1rem;
          border-radius: 12px; border: 1px solid #e2e8f0; background: #fff;
          text-align: left; cursor: pointer;
          transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
        }
        .b2b-calc-card:hover {
          border-color: var(--primary, #2563eb);
          box-shadow: 0 8px 20px rgba(37, 99, 235, 0.1);
          transform: translateY(-1px);
        }
        .b2b-calc-icon {
          width: 40px; height: 40px; border-radius: 10px;
          background: rgba(37, 99, 235, 0.08); color: var(--primary, #2563eb);
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .b2b-calc-card-text { display: flex; flex-direction: column; gap: 0.2rem; }
        .b2b-calc-card-text strong { font-size: 0.92rem; color: var(--text-main); }
        .b2b-calc-card-text small { font-size: 0.78rem; color: var(--text-muted); line-height: 1.4; }
      `}</style>
    </div>
  );
}

export default CalculatorsTab;
