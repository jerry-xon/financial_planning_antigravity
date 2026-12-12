function motorDueDate(odEnd, tpEnd) {
  const od = odEnd || null;
  const tp = tpEnd || null;
  if (!od && !tp) return null;
  if (!od) return tp;
  if (!tp) return od;
  return tp < od ? tp : od;
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr);
  if (Number.isNaN(due.getTime())) return null;
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

/**
 * Extract normalised policy records from a client + their financial_plan.
 * Mirrors extractPlanPolicies in supabase/functions/partner-api/index.ts.
 */
export function extractPlanPolicies(client, plan) {
  const ins = plan?.expense_categories?.insurance || {};
  const clientRef = {
    full_name: client.full_name,
    email: client.email,
    phone: client.phone,
  };
  const result = [];
  const makeId = (suffix) => `plan_${client.id}_${suffix}`;

  // ── Health ────────────────────────────────────────────────────────────────
  const health = ins.health || {};
  if (health.insurer || health.value || health.sumInsured || health.planName || health.policyEndDate) {
    const dueDate = health.policyEndDate || null;
    result.push({
      id: makeId('health'),
      client_id: client.id,
      partner_clients: clientRef,
      category: 'health',
      plan_type: health.planType || '',
      insurer_name: health.insurer || '',
      policy_no: '',
      plan_name: health.planName || '',
      total_premium: Number(health.value || 0),
      sum_insured: Number(health.sumInsured || 0),
      policy_end_date: dueDate,
      next_premium_due_date: dueDate,
      days_until_due: daysUntil(dueDate),
      status: 'Active',
      sourced_by_partner: Boolean(health.sourcedByPartner),
      source_tag: Boolean(health.sourcedByPartner) ? 'we_sold' : null,
    });
  }

  // ── Life (per-member from plan.policies) ──────────────────────────────────
  const lifeFallbackSourced = Boolean(ins.lifeSourcedByPartner);
  const lifePolicies = Array.isArray(plan?.policies) ? plan.policies : [];
  for (const lp of lifePolicies) {
    if (!lp.isProposed) {
      const dueDate = lp.endDate || null;
      const lpSourced = Boolean(lp.sourcedByPartner ?? lifeFallbackSourced);
      result.push({
        id: makeId(`life_${lp.id}`),
        client_id: client.id,
        partner_clients: clientRef,
        category: 'life',
        plan_type: lp.planType || '',
        insurer_name: lp.company || '',
        policy_no: '',
        plan_name: lp.planName || '',
        total_premium: Number(lp.premium || 0),
        sum_insured: Number(lp.sumAssured || 0),
        policy_end_date: dueDate,
        next_premium_due_date: dueDate,
        days_until_due: daysUntil(dueDate),
        status: 'Active',
        insured_name: lp.insuredName || '',
        sourced_by_partner: lpSourced,
        source_tag: lpSourced ? 'we_sold' : null,
      });
    }
  }

  // ── Car ────────────────────────────────────────────────────────────────────
  const car = ins.car || {};
  if (car.insurer || car.value || car.odPremium || car.tpPremium || car.vehicleNo || car.odEndDate || car.tpEndDate) {
    const dueDate = motorDueDate(car.odEndDate, car.tpEndDate);
    result.push({
      id: makeId('car'),
      client_id: client.id,
      partner_clients: clientRef,
      category: 'motor',
      plan_type: 'Car Insurance',
      insurer_name: car.insurer || '',
      policy_no: car.vehicleNo || '',
      plan_name: '',
      total_premium: Number(car.value || 0),
      sum_insured: Number(car.idv || 0),
      policy_end_date: dueDate,
      next_premium_due_date: dueDate,
      days_until_due: daysUntil(dueDate),
      status: 'Active',
      sourced_by_partner: Boolean(car.sourcedByPartner),
      source_tag: Boolean(car.sourcedByPartner) ? 'we_sold' : null,
    });
  }

  // ── Bike ───────────────────────────────────────────────────────────────────
  const bike = ins.bike || {};
  if (bike.insurer || bike.value || bike.odPremium || bike.tpPremium || bike.vehicleNo || bike.odEndDate || bike.tpEndDate) {
    const dueDate = motorDueDate(bike.odEndDate, bike.tpEndDate);
    result.push({
      id: makeId('bike'),
      client_id: client.id,
      partner_clients: clientRef,
      category: 'motor',
      plan_type: 'Two-wheeler Insurance',
      insurer_name: bike.insurer || '',
      policy_no: bike.vehicleNo || '',
      plan_name: '',
      total_premium: Number(bike.value || 0),
      sum_insured: Number(bike.idv || 0),
      policy_end_date: dueDate,
      next_premium_due_date: dueDate,
      days_until_due: daysUntil(dueDate),
      status: 'Active',
      sourced_by_partner: Boolean(bike.sourcedByPartner),
      source_tag: Boolean(bike.sourcedByPartner) ? 'we_sold' : null,
    });
  }

  // ── Others (Property etc.) ─────────────────────────────────────────────────
  const others = ins.others || {};
  if (others.insurer || others.value || others.policyEndDate) {
    const dueDate = others.policyEndDate || null;
    result.push({
      id: makeId('others'),
      client_id: client.id,
      partner_clients: clientRef,
      category: 'non_motor',
      plan_type: 'Others (Property, etc.)',
      insurer_name: others.insurer || '',
      policy_no: '',
      plan_name: '',
      total_premium: Number(others.value || 0),
      sum_insured: 0,
      policy_end_date: dueDate,
      next_premium_due_date: dueDate,
      days_until_due: daysUntil(dueDate),
      status: 'Active',
      sourced_by_partner: Boolean(others.sourcedByPartner),
      source_tag: Boolean(others.sourcedByPartner) ? 'we_sold' : null,
    });
  }

  return result;
}
