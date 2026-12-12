import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { invokePartnerApi } from '../lib/partnerApi';
import { Loader, PageShell } from '../components/ui';
import { formatDate, formatMoney } from '../lib/format';
import { extractPlanPolicies } from '../lib/planPolicies';

const PLAN_TYPE_LABEL = {
  'Car Insurance': 'Car',
  'Two-wheeler Insurance': 'Two-wheeler',
  'Others (Property, etc.)': 'Others',
};

const CATEGORY_DISPLAY = {
  health: 'Health',
  life: 'Life',
  motor: 'Motor',
  non_motor: 'Non-Motor',
};

const FILTER_TABS = [
  { key: '', label: 'All' },
  { key: 'health', label: 'Health' },
  { key: 'life', label: 'Life' },
  { key: 'motor', label: 'Motor' },
  { key: 'non_motor', label: 'Others' },
];

export function PoliciesPage() {
  const navigate = useNavigate();
  const [policies, setPolicies] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const clis = await invokePartnerApi('list_clients');
      const clientList = Array.isArray(clis) ? clis : [];
      const planResults = await Promise.all(
        clientList.map((c) =>
          invokePartnerApi('get_client_plan', { client_id: c.id }).catch(() => null),
        ),
      );
      let pols = clientList.flatMap((c, idx) =>
        extractPlanPolicies(c, planResults[idx]?.plan || null),
      );
      if (category) {
        pols = pols.filter((p) => p.category === category);
      }
      pols.sort((a, b) => {
        if (!a.next_premium_due_date && !b.next_premium_due_date) return 0;
        if (!a.next_premium_due_date) return 1;
        if (!b.next_premium_due_date) return -1;
        return String(a.next_premium_due_date).localeCompare(String(b.next_premium_due_date));
      });
      setPolicies(pols);
      setClients(clientList);
    } catch (err) {
      setError(err.message || 'Failed to load policies');
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <Loader label="Loading policies…" />;

  const displayLine = (p) => {
    if (p.plan_type && PLAN_TYPE_LABEL[p.plan_type]) return PLAN_TYPE_LABEL[p.plan_type];
    if (p.plan_type) return p.plan_type;
    return CATEGORY_DISPLAY[p.category] || p.category;
  };

  return (
    <PageShell
      title="Policies"
      subtitle="All client insurance policies from their financial plans — one book for renewals and premium."
    >
      {error ? <p style={{ color: 'var(--danger)' }}>{error}</p> : null}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {FILTER_TABS.map((t) => (
          <button
            key={t.key || 'all'}
            type="button"
            className={`btn btn-sm ${category === t.key ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setCategory(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {clients.length === 0 ? (
        <div className="card empty-state">
          <h2>Add a client first</h2>
          <p className="muted">Create a report client, then fill their Insurance Premiums in the Detailed Plan.</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/clients/new')}>
            New report client
          </button>
        </div>
      ) : policies.length === 0 ? (
        <div className="card empty-state">
          <h2>No policies yet</h2>
          <p className="muted">Fill Insurance Premiums in a client's Detailed Plan to see policies here.</p>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/clients')}>
            Go to Clients
          </button>
        </div>
      ) : (
        <div className="panel" style={{ overflow: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Line</th>
                <th>Insurer</th>
                <th>Due Date</th>
                <th>Premium</th>
                <th>Status</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 700 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: 0, fontWeight: 700 }}
                      onClick={() => navigate(`/clients/${p.client_id}/crm`)}
                    >
                      {p.partner_clients?.full_name || 'Client'}
                    </button>
                  </td>
                  <td>{displayLine(p)}</td>
                  <td style={{ fontWeight: 600 }}>{p.insurer_name || '—'}</td>
                  <td>{formatDate(p.next_premium_due_date)}</td>
                  <td>{formatMoney(p.total_premium)}</td>
                  <td><span className="badge badge-teal">Active</span></td>
                  <td>
                    {p.sourced_by_partner ? (
                      <span
                        style={{
                          display: 'inline-block',
                          background: 'rgba(15,118,110,0.12)',
                          color: 'var(--primary,#0f766e)',
                          fontWeight: 700,
                          fontSize: '0.74rem',
                          padding: '0.2rem 0.6rem',
                          borderRadius: '12px',
                          border: '1px solid rgba(15,118,110,0.3)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        We Sold
                      </span>
                    ) : (
                      <span className="muted" style={{ fontSize: '0.78rem' }}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  );
}
