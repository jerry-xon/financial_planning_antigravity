/**
 * partner-api — B2B partner portal backend.
 * Auth via getUser(); service-role for Auth Admin + ledger writes.
 * verify_jwt = false at gateway (ES256).
 */
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { handleCors } from '../_shared/cors.ts';
import { json, readJsonBody } from '../_shared/http.ts';
import { requireUser } from '../_shared/auth.ts';
import {
  clientReportEmailHtml,
  partnerInviteEmailHtml,
  randomTempPassword,
  sendCredentialEmail,
} from '../_shared/partnerEmail.ts';
import { buildPartnerReportSections } from '../_shared/partnerReport.ts';

const SEAT_SINGLE_INR = 250;
const SEAT_PACK_INR = 2000;
const SEAT_PACK_COUNT = 5;
const SIGNUP_BONUS_SEATS = 5;

function computePlanMfNavValue(item: any): number {
  const u = parseFloat(item?.units);
  const n = parseFloat(item?.latestNav);
  if (Number.isFinite(u) && u > 0 && Number.isFinite(n) && n > 0) return Math.round(u * n);
  const m = parseFloat(item?.currentValue);
  return Number.isFinite(m) && m > 0 ? Math.round(m) : 0;
}

function extractPlanMutualFunds(planData: any): any[] {
  if (!planData) return [];
  const mfInvestments = planData?.asset_categories?.investments || {};
  const mfConfig = mfInvestments.mutualFundsConfig || {};
  const mfVisible =
    mfConfig.investsInMutualFunds !== false || mfConfig.approvedByClient === true;
  if (!mfVisible) return [];

  const rows: any[] = [];
  const rawSip = planData?.expense_categories?.savings?.sip;
  const sipItems = Array.isArray(rawSip)
    ? rawSip
    : rawSip && typeof rawSip === 'object'
    ? [rawSip]
    : rawSip !== null && rawSip !== undefined && String(rawSip).trim() !== ''
    ? [{ schemeName: 'Mutual Fund SIP', amount: rawSip }]
    : [];

  for (const s of sipItems) {
    if (!s || typeof s !== 'object') continue;
    const explicitInv = Number(s.investedAmount ?? s.investmentAmount);
    const derivedInv =
      Number(s.amount) > 0 && Number(s.monthsInvested) > 0
        ? Math.round(Number(s.amount) * Number(s.monthsInvested))
        : 0;
    const sipInvested = Number.isFinite(explicitInv) && explicitInv > 0 ? explicitInv : derivedInv;
    rows.push({
      schemeCode: s.schemeCode ?? null,
      schemeName: s.schemeName || 'Mutual Fund SIP',
      type: 'SIP',
      sipAmount: Number(s.amount) || 0,
      investmentAmount: sipInvested > 0 ? sipInvested : null,
      monthsInvested: s.monthsInvested ? Number(s.monthsInvested) : null,
      sipStartDate: s.sipStartDate || null,
      units: s.units !== '' && s.units != null ? Number(s.units) : null,
      latestNav: s.latestNav != null ? Number(s.latestNav) : null,
      navDate: s.navDate || null,
      currentValue: computePlanMfNavValue(s),
    });
  }

  const lumpItems = Array.isArray(mfInvestments?.mutualFundsBreakdown?.lumpsum)
    ? mfInvestments.mutualFundsBreakdown.lumpsum
    : [];
  for (const l of lumpItems) {
    if (!l || typeof l !== 'object') continue;
    rows.push({
      schemeCode: l.schemeCode ?? null,
      schemeName: l.schemeName || 'Mutual Fund Lumpsum',
      type: 'Lumpsum',
      sipAmount: null,
      investmentAmount: Number(l.investmentAmount) || 0,
      units: l.units !== '' && l.units != null ? Number(l.units) : null,
      latestNav: l.latestNav != null ? Number(l.latestNav) : null,
      navDate: l.navDate || null,
      currentValue: computePlanMfNavValue(l),
    });
  }
  return rows;
}

function unwrapWealthTickerError(wtPayload: unknown, status: number): string {
  const rawErr =
    wtPayload && typeof wtPayload === 'object'
      ? ((wtPayload as Record<string, unknown>).error ?? (wtPayload as Record<string, unknown>).message)
      : null;
  if (typeof rawErr === 'string') return rawErr;
  if (rawErr && typeof rawErr === 'object' && 'message' in rawErr && typeof (rawErr as Record<string, unknown>).message === 'string') {
    return (rawErr as Record<string, unknown>).message as string;
  }
  return rawErr ? JSON.stringify(rawErr) : `WealthTicker API error (${status})`;
}

async function fetchWealthTicker(pathWithQuery: string, apiKey: string) {
  const wtRes = await fetch(`https://wealthticker.in/api/v1${pathWithQuery}`, {
    method: 'GET',
    headers: {
      'X-Api-Key': apiKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });
  const wtPayload = await wtRes.json().catch(() => null);
  if (!wtRes.ok) {
    return {
      ok: false as const,
      response: json(wtRes.status >= 400 && wtRes.status < 600 ? wtRes.status : 502, {
        success: false,
        error: unwrapWealthTickerError(wtPayload, wtRes.status),
      }),
    };
  }
  return { ok: true as const, payload: wtPayload };
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function adminClient() {
  const url = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// -------------------------------------------------------------------
// Helper: validate absolute partner path (Windows or macOS whitelist)
// -------------------------------------------------------------------
function isValidPartnerPath(p: string): boolean {
  // Windows whitelist: C:\PartnerDocs\Policies\
  const windowsRoot = /^C:\\PartnerDocs\\Policies\\/i;
  // macOS whitelist: /Users/<any>/PartnerDocs/Policies/
  const macRoot = /^\/Users\/[^\/]+\/PartnerDocs\/Policies\/.*/;
  // Reject directory‑traversal attempts
  if (p.includes('..')) return false;
  return windowsRoot.test(p) || macRoot.test(p);
}

async function getSeatBalance(admin: ReturnType<typeof adminClient>, partnerId: string) {
  const { data } = await admin
    .from('partner_seat_balance')
    .select('seats_remaining, seats_earned, seats_used')
    .eq('partner_id', partnerId)
    .maybeSingle();
  return {
    seats_remaining: data?.seats_remaining ?? 0,
    seats_earned: data?.seats_earned ?? 0,
    seats_used: data?.seats_used ?? 0,
  };
}

async function assertPartner(admin: ReturnType<typeof adminClient>, userId: string) {
  const { data, error } = await admin.from('partners').select('*').eq('id', userId).maybeSingle();
  if (error || !data) {
    return { ok: false as const, response: json(403, { success: false, error: 'Partner account required' }) };
  }
  if (data.status === 'disabled') {
    return { ok: false as const, response: json(403, { success: false, error: 'Partner account disabled' }) };
  }
  return { ok: true as const, partner: data };
}

async function isMasterAdmin(userClient: ReturnType<typeof createClient>, userId: string) {
  const { data } = await userClient
    .from('user_profiles')
    .select('role, admin_permissions')
    .eq('id', userId)
    .maybeSingle();
  return data?.role === 'admin';
}

function partnerLoginUrl() {
  return (Deno.env.get('PARTNER_APP_URL') || 'http://localhost:5174').replace(/\/+$/, '');
}

// ──────────────────────────────────────────────────────────────────────────────
// Helper: pick the effective motor policy due date
//   • Use OD end date as the primary.
//   • If TP end date exists AND is earlier than OD, use TP instead.
// ──────────────────────────────────────────────────────────────────────────────
function motorDueDate(odEnd: string | undefined, tpEnd: string | undefined): string | null {
  const od = odEnd || null;
  const tp = tpEnd || null;
  if (!od && !tp) return null;
  if (!od) return tp;
  if (!tp) return od;
  return tp < od ? tp : od;
}

// ──────────────────────────────────────────────────────────────────────────────
// Helper: compute days until a due date (negative = overdue)
// ──────────────────────────────────────────────────────────────────────────────
function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr);
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

// ──────────────────────────────────────────────────────────────────────────────
// Helper: extract a unified policy list from a client + their financial_plan.
//   Returns normalised policy objects sourced ONLY from plan insurance data.
//   Each object carries all fields needed for dashboard, renewals, and
//   the policies table (including sourced_by_partner flag).
// ──────────────────────────────────────────────────────────────────────────────
function extractPlanPolicies(client: any, plan: any): any[] {
  const ins = plan?.expense_categories?.insurance || {};
  const clientRef = {
    full_name: client.full_name,
    email: client.email,
    phone: client.phone,
  };
  const result: any[] = [];
  const makeId = (suffix: string) => `plan_${client.id}_${suffix}`;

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
  const lifePolicies: any[] = Array.isArray(plan?.policies) ? plan.policies : [];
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

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return json(405, { success: false, error: 'Method not allowed' });

  const parsed = await readJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const action = String(body.action || '').trim();
  if (!action) return json(400, { success: false, error: 'action is required' });

  const admin = adminClient();

  // ── register_partner: secret OR logged-in admin ──
  if (action === 'register_partner') {
    const registerSecret = Deno.env.get('PARTNER_REGISTER_SECRET') || '';
    const headerSecret = req.headers.get('x-partner-register-secret') || '';
    let authorized = registerSecret && headerSecret && headerSecret === registerSecret;

    if (!authorized) {
      const auth = await requireUser(req);
      if (auth.ok && (await isMasterAdmin(auth.ctx.userClient, auth.ctx.user.id))) {
        authorized = true;
      }
    }
    if (!authorized) {
      return json(403, { success: false, error: 'Not authorized to register partners' });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const fullName = String(body.full_name || body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const companyName = String(body.company_name || body.companyName || '').trim();
    if (!email || !fullName) {
      return json(400, { success: false, error: 'email and full_name are required' });
    }

    const tempPassword = randomTempPassword();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role: 'agent',
        is_partner: true,
        must_change_password: true,
        company_name: companyName,
      },
    });
    if (createErr || !created.user) {
      return json(400, { success: false, error: createErr?.message || 'Failed to create partner user' });
    }

    const partnerId = created.user.id;
    const { error: partnerErr } = await admin.from('partners').insert({
      id: partnerId,
      email,
      full_name: fullName,
      phone,
      company_name: companyName,
      status: 'invited',
      must_change_password: true,
    });
    if (partnerErr) {
      await admin.auth.admin.deleteUser(partnerId);
      return json(400, { success: false, error: partnerErr.message });
    }

    await admin.from('partner_seat_ledger').insert({
      partner_id: partnerId,
      delta: SIGNUP_BONUS_SEATS,
      reason: 'signup_bonus',
      meta: { note: 'Initial 5 free client seats' },
    });

    const loginUrl = `${partnerLoginUrl()}/login`;
    const mail = await sendCredentialEmail({
      to: email,
      subject: 'Your Finbrella Partner account',
      html: partnerInviteEmailHtml({ fullName, email, tempPassword, loginUrl }),
      text: `Login: ${email}\nOne-time password: ${tempPassword}\n${loginUrl}`,
    });

    return json(200, {
      success: true,
      data: {
        partner_id: partnerId,
        email,
        seats_granted: SIGNUP_BONUS_SEATS,
        email_sent: mail.ok,
        email_error: mail.error || null,
      },
    });
  }

  // All other actions require a logged-in user
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const { user, userClient } = auth.ctx;

  try {
    switch (action) {
      case 'get_me': {
        // Partner path
        const partnerRes = await assertPartner(admin, user.id);
        if (partnerRes.ok) {
          const seats = await getSeatBalance(admin, user.id);
          return json(200, {
            success: true,
            data: {
              kind: 'partner',
              partner: partnerRes.partner,
              seats,
            },
          });
        }
        // Client path
        const { data: profile } = await userClient
          .from('user_profiles')
          .select('id, email, full_name, role, must_change_password')
          .eq('id', user.id)
          .maybeSingle();
        const { data: clientRow } = await admin
          .from('partner_clients')
          .select('id, partner_id, plan_id, email, full_name, phone, status, report_sent_at')
          .eq('client_user_id', user.id)
          .eq('status', 'active')
          .maybeSingle();
        if (!clientRow && profile?.role !== 'user') {
          return partnerRes.response;
        }
        return json(200, {
          success: true,
          data: {
            kind: 'client',
            profile,
            client: clientRow,
            must_change_password: Boolean(profile?.must_change_password),
          },
        });
      }

      case 'update_profile': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const updates: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        };
        if (body.full_name != null || body.fullName != null) {
          updates.full_name = String(body.full_name ?? body.fullName);
        }
        if (body.phone != null) updates.phone = String(body.phone);
        if (body.company_name != null || body.companyName != null) {
          updates.company_name = String(body.company_name ?? body.companyName);
        }
        if (body.profile && typeof body.profile === 'object') {
          updates.profile = body.profile;
        }
        const { data, error } = await admin
          .from('partners')
          .update(updates)
          .eq('id', user.id)
          .select('*')
          .single();
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data });
      }

      case 'complete_password_change': {
        const newPassword = String(body.new_password || body.newPassword || '');
        if (newPassword.length < 8) {
          return json(400, { success: false, error: 'Password must be at least 8 characters' });
        }
        const { error: pwErr } = await admin.auth.admin.updateUserById(user.id, {
          password: newPassword,
        });
        if (pwErr) return json(400, { success: false, error: pwErr.message });

        await admin.from('partners').update({
          must_change_password: false,
          status: 'active',
          updated_at: new Date().toISOString(),
        }).eq('id', user.id);

        await admin.from('user_profiles').update({
          must_change_password: false,
        }).eq('id', user.id);

        return json(200, { success: true, data: { ok: true } });
      }

      case 'list_clients': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const { data, error } = await admin
          .from('partner_clients')
          .select('*')
          .eq('partner_id', user.id)
          .neq('status', 'deleted')
          .order('created_at', { ascending: false });
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data: data || [] });
      }

      case 'create_client': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const seats = await getSeatBalance(admin, user.id);
        if (seats.seats_remaining < 1) {
          return json(402, {
            success: false,
            error: 'No seats remaining',
            code: 'SEATS_EXHAUSTED',
            seats,
          });
        }

        const email = String(body.email || '').trim().toLowerCase();
        const fullName = String(body.full_name || body.fullName || '').trim();
        const phone = String(body.phone || '').trim();
        const planPayload = asObject(body.plan || body.planPayload);

        if (!email || !fullName) {
          return json(400, { success: false, error: 'email and full_name are required' });
        }

        const tempPassword = randomTempPassword();
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email,
          password: tempPassword,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            role: 'user',
            must_change_password: true,
            mobile: phone,
          },
        });
        if (createErr || !created.user) {
          return json(400, { success: false, error: createErr?.message || 'Failed to create client' });
        }
        const clientUserId = created.user.id;

        // Deduct seat
        await admin.from('partner_seat_ledger').insert({
          partner_id: user.id,
          delta: -1,
          reason: 'client_create',
          meta: { client_email: email },
        });

        // Attach agent_id on the auto-created plan
        const { data: plans } = await admin
          .from('financial_plans')
          .select('id')
          .eq('user_id', clientUserId)
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(1);

        let planId = plans?.[0]?.id as string | undefined;
        if (planId) {
          const planUpdates: Record<string, unknown> = {
            agent_id: user.id,
            updated_at: new Date().toISOString(),
          };
          // Map camelCase wizard payload → snake_case columns
          if (planPayload.familyMembers) planUpdates.family_members = planPayload.familyMembers;
          if (planPayload.income) planUpdates.income = planPayload.income;
          if (planPayload.expenseCategories) planUpdates.expense_categories = planPayload.expenseCategories;
          if (planPayload.assetCategories) planUpdates.asset_categories = planPayload.assetCategories;
          if (planPayload.liabilityCategories) planUpdates.liability_categories = planPayload.liabilityCategories;
          if (planPayload.goals) planUpdates.goals = planPayload.goals;
          if (planPayload.policies) planUpdates.policies = planPayload.policies;
          if (planPayload.contingencyFund != null) {
            planUpdates.contingency_fund = Number(planPayload.contingencyFund) || 0;
          }
          if (planPayload.inflationRates) planUpdates.inflation_rates = planPayload.inflationRates;
          if (planPayload.currentYearLedger) planUpdates.current_year_ledger = planPayload.currentYearLedger;
          if (planPayload.hasLifeInsurance != null) planUpdates.has_life_insurance = planPayload.hasLifeInsurance;
          if (planPayload.hasHealthInsurance != null) {
            planUpdates.has_health_insurance = planPayload.hasHealthInsurance;
          }
          if (planPayload.summaryLifeCover != null) {
            planUpdates.summary_life_cover = Number(planPayload.summaryLifeCover) || null;
          }
          if (planPayload.summaryHealthCover != null) {
            planUpdates.summary_health_cover = Number(planPayload.summaryHealthCover) || null;
          }

          // Seed self name/mobile into family_members if empty
          if (!planPayload.familyMembers) {
            planUpdates.family_members = [{
              name: fullName,
              dob: '',
              occupation: 'Salaried',
              retirementAge: 60,
              relation: 'Self',
              mobile: phone,
            }];
          }

          await admin.from('financial_plans').update(planUpdates).eq('id', planId);
        }

        const { data: clientRow, error: clientErr } = await admin
          .from('partner_clients')
          .insert({
            partner_id: user.id,
            client_user_id: clientUserId,
            plan_id: planId || null,
            email,
            full_name: fullName,
            phone,
            status: 'active',
            source: 'report',
          })
          .select('*')
          .single();

        if (clientErr) {
          return json(400, { success: false, error: clientErr.message });
        }

        await admin.from('user_profiles').update({
          must_change_password: true,
          full_name: fullName,
        }).eq('id', clientUserId);

        const newSeats = await getSeatBalance(admin, user.id);
        return json(200, {
          success: true,
          data: {
            client: clientRow,
            temp_password: tempPassword,
            seats: newSeats,
          },
        });
      }

      case 'update_client': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        if (!clientId) return json(400, { success: false, error: 'client_id is required' });

        const { data: existing } = await admin
          .from('partner_clients')
          .select('*')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!existing) return json(404, { success: false, error: 'Client not found' });

        const rowUpdates: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (body.full_name != null || body.fullName != null) {
          rowUpdates.full_name = String(body.full_name ?? body.fullName);
        }
        if (body.phone != null) rowUpdates.phone = String(body.phone);

        const { data: clientRow, error } = await admin
          .from('partner_clients')
          .update(rowUpdates)
          .eq('id', clientId)
          .select('*')
          .single();
        if (error) return json(400, { success: false, error: error.message });

        const planPayload = asObject(body.plan || body.planPayload);
        if (existing.plan_id && Object.keys(planPayload).length > 0) {
          const planUpdates: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
          };
          if (planPayload.familyMembers) planUpdates.family_members = planPayload.familyMembers;
          if (planPayload.income) planUpdates.income = planPayload.income;
          if (planPayload.expenseCategories) planUpdates.expense_categories = planPayload.expenseCategories;
          if (planPayload.assetCategories) planUpdates.asset_categories = planPayload.assetCategories;
          if (planPayload.liabilityCategories) planUpdates.liability_categories = planPayload.liabilityCategories;
          if (planPayload.goals) planUpdates.goals = planPayload.goals;
          if (planPayload.policies) planUpdates.policies = planPayload.policies;
          if (planPayload.contingencyFund != null) {
            planUpdates.contingency_fund = Number(planPayload.contingencyFund) || 0;
          }
          if (planPayload.inflationRates) planUpdates.inflation_rates = planPayload.inflationRates;
          if (planPayload.currentYearLedger) planUpdates.current_year_ledger = planPayload.currentYearLedger;
          if (planPayload.investmentAllocations) {
            planUpdates.investment_allocations = planPayload.investmentAllocations;
          }
          if (planPayload.goalMappings) planUpdates.goal_mappings = planPayload.goalMappings;
          if (planPayload.hasLifeInsurance != null) planUpdates.has_life_insurance = planPayload.hasLifeInsurance;
          if (planPayload.hasHealthInsurance != null) {
            planUpdates.has_health_insurance = planPayload.hasHealthInsurance;
          }
          if (planPayload.summaryLifeCover != null) {
            planUpdates.summary_life_cover = Number(planPayload.summaryLifeCover) || null;
          }
          if (planPayload.summaryHealthCover != null) {
            planUpdates.summary_health_cover = Number(planPayload.summaryHealthCover) || null;
          }
          await admin.from('financial_plans').update(planUpdates).eq('id', existing.plan_id);
        }

        if (rowUpdates.full_name) {
          await admin.from('user_profiles').update({ full_name: rowUpdates.full_name }).eq('id', existing.client_user_id);
        }

        return json(200, { success: true, data: clientRow });
      }

      case 'delete_client': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        const { data: existing } = await admin
          .from('partner_clients')
          .select('*')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!existing) return json(404, { success: false, error: 'Client not found' });

        await admin.from('partner_clients').update({
          status: 'deleted',
          updated_at: new Date().toISOString(),
        }).eq('id', clientId);

        // Soft approach: disable auth user
        try {
          await admin.auth.admin.updateUserById(existing.client_user_id, { ban_duration: '876000h' });
        } catch {
          /* ignore */
        }

        return json(200, { success: true, data: { deleted: true, client_id: clientId } });
      }

      case 'get_client_plan': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        const { data: existing } = await admin
          .from('partner_clients')
          .select('*')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!existing?.plan_id) return json(404, { success: false, error: 'Client plan not found' });
        const { data: plan, error } = await admin
          .from('financial_plans')
          .select('*')
          .eq('id', existing.plan_id)
          .single();
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data: { client: existing, plan } });
      }

      case 'get_client_report':
      case 'get_my_report': {
        let planId = '';
        let hasSpouseIncome = false;

        if (action === 'get_my_report') {
          const { data: clientRow } = await admin
            .from('partner_clients')
            .select('*')
            .eq('client_user_id', user.id)
            .eq('status', 'active')
            .maybeSingle();
          if (!clientRow?.plan_id) {
            return json(404, { success: false, error: 'No report available' });
          }
          planId = clientRow.plan_id;
        } else {
          const partnerRes = await assertPartner(admin, user.id);
          if (!partnerRes.ok) return partnerRes.response;
          const clientId = String(body.client_id || body.clientId || '');
          const { data: existing } = await admin
            .from('partner_clients')
            .select('*')
            .eq('id', clientId)
            .eq('partner_id', user.id)
            .maybeSingle();
          if (!existing?.plan_id) return json(404, { success: false, error: 'Client plan not found' });
          planId = existing.plan_id;
        }

        const { data: plan } = await admin.from('financial_plans').select('*').eq('id', planId).single();
        if (!plan) return json(404, { success: false, error: 'Plan not found' });

        const income = plan.income || {};
        hasSpouseIncome = Boolean(income.spouse && Number(income.spouse) > 0);

        const payload = {
          familyMembers: plan.family_members,
          income: plan.income,
          expenseCategories: plan.expense_categories,
          assetCategories: plan.asset_categories,
          liabilityCategories: plan.liability_categories,
          goals: plan.goals,
          policies: plan.policies,
          contingencyFund: plan.contingency_fund,
          inflationRates: plan.inflation_rates,
          journeyAdjustments: plan.journey_adjustments,
          investmentAllocations: plan.investment_allocations,
          loanProposals: plan.loan_proposals,
          calculatorInputs: plan.calculator_inputs,
          currentYearLedger: plan.current_year_ledger,
          planStartMonth: plan.plan_start_month,
          hasSpouseIncome,
          hasLifeInsurance: plan.has_life_insurance,
          hasHealthInsurance: plan.has_health_insurance,
          summaryLifeCover: plan.summary_life_cover,
          summaryHealthCover: plan.summary_health_cover,
          goalMappings: plan.goal_mappings,
        };

        const sections = await buildPartnerReportSections(payload);
        return json(200, { success: true, data: { planId, plan, reports: sections } });
      }

      case 'send_client_report': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        const { data: existing } = await admin
          .from('partner_clients')
          .select('*')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!existing) return json(404, { success: false, error: 'Client not found' });

        const tempPassword = randomTempPassword();
        const { error: pwErr } = await admin.auth.admin.updateUserById(existing.client_user_id, {
          password: tempPassword,
        });
        if (pwErr) return json(400, { success: false, error: pwErr.message });

        await admin.from('user_profiles').update({ must_change_password: true }).eq('id', existing.client_user_id);
        await admin.from('partner_clients').update({
          report_sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }).eq('id', clientId);

        const loginUrl = `${partnerLoginUrl()}/login?mode=client`;
        const mail = await sendCredentialEmail({
          to: existing.email,
          subject: 'Your Finbrella financial report is ready',
          html: clientReportEmailHtml({
            fullName: existing.full_name || '',
            email: existing.email,
            tempPassword,
            loginUrl,
            partnerName: partnerRes.partner.full_name || partnerRes.partner.company_name || undefined,
          }),
          text: `Login: ${existing.email}\nPassword: ${tempPassword}\n${loginUrl}`,
        });

        return json(200, {
          success: true,
          data: { email_sent: mail.ok, email_error: mail.error || null },
        });
      }

      case 'create_seat_order': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const pack = String(body.pack || 'single'); // single | pack
        const amountInr = pack === 'pack' ? SEAT_PACK_INR : SEAT_SINGLE_INR;
        const seats = pack === 'pack' ? SEAT_PACK_COUNT : 1;

        const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
        const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
        if (!razorpayKeyId || !razorpayKeySecret) {
          return json(500, { success: false, error: 'Razorpay not configured' });
        }

        const amountPaise = Math.round(amountInr * 100);
        const authBasic = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
        const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authBasic}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            notes: {
              partner_id: user.id,
              pack,
              seats: String(seats),
              purpose: 'partner_seats',
            },
          }),
        });
        const order = await orderRes.json();
        if (!orderRes.ok) {
          return json(400, { success: false, error: order?.error?.description || 'Order failed' });
        }
        return json(200, {
          success: true,
          data: {
            order_id: order.id,
            amount: order.amount,
            currency: order.currency,
            key_id: razorpayKeyId,
            pack,
            seats,
            amount_inr: amountInr,
          },
        });
      }

      case 'confirm_seat_payment': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const razorpay_order_id = String(body.razorpay_order_id || '');
        const razorpay_payment_id = String(body.razorpay_payment_id || '');
        const razorpay_signature = String(body.razorpay_signature || '');
        const pack = String(body.pack || 'single');
        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
          return json(400, { success: false, error: 'Missing payment fields' });
        }

        const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET')!;
        const payload = `${razorpay_order_id}|${razorpay_payment_id}`;
        const key = await crypto.subtle.importKey(
          'raw',
          new TextEncoder().encode(razorpayKeySecret),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign'],
        );
        const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
        const expected = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
        if (expected !== razorpay_signature) {
          return json(400, { success: false, error: 'Invalid payment signature' });
        }

        // Idempotency: skip if payment already credited
        const { data: existing } = await admin
          .from('partner_seat_ledger')
          .select('id')
          .eq('razorpay_payment_id', razorpay_payment_id)
          .maybeSingle();
        if (existing) {
          const seats = await getSeatBalance(admin, user.id);
          return json(200, { success: true, data: { seats, already_credited: true } });
        }

        const delta = pack === 'pack' ? SEAT_PACK_COUNT : 1;
        const reason = pack === 'pack' ? 'purchase_pack' : 'purchase_single';
        await admin.from('partner_seat_ledger').insert({
          partner_id: user.id,
          delta,
          reason,
          razorpay_payment_id,
          meta: { razorpay_order_id, pack },
        });

        const seats = await getSeatBalance(admin, user.id);
        return json(200, { success: true, data: { seats, seats_added: delta } });
      }

      // ── CRM: book of business ────────────────────────────────────────────
      case 'crm_dashboard': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const seats = await getSeatBalance(admin, user.id);

        const [{ data: clients }, { data: holdings }, { data: activities }] =
          await Promise.all([
            admin
              .from('partner_clients')
              .select('id, full_name, email, phone, status, report_sent_at, source, created_at, plan_id')
              .eq('partner_id', user.id)
              .neq('status', 'deleted')
              .order('created_at', { ascending: false }),
            admin
              .from('crm_mf_holdings')
              .select('id, current_value, amount_invested, sip_amount, status')
              .eq('partner_id', user.id)
              .eq('status', 'Active'),
            admin
              .from('crm_activities')
              .select('id, client_id, activity_type, subject, due_at, completed_at, created_at')
              .eq('partner_id', user.id)
              .is('completed_at', null)
              .order('due_at', { ascending: true, nullsFirst: false })
              .limit(10),
          ]);

        const clientList = clients || [];
        const planIds = clientList.map((c: any) => c.plan_id).filter(Boolean);
        let plansById: Record<string, any> = {};
        if (planIds.length > 0) {
          const { data: plans } = await admin
            .from('financial_plans')
            .select('id, expense_categories, asset_categories, policies')
            .in('id', planIds);
          for (const pl of plans || []) plansById[pl.id] = pl;
        }

        const allPlanPolicies = clientList.flatMap((c: any) =>
          extractPlanPolicies(c, c.plan_id ? plansById[c.plan_id] : null),
        );
        const partnerPolicies = allPlanPolicies.filter((p) => p.sourced_by_partner);
        const premiumBook = partnerPolicies.reduce((sum, p) => sum + Number(p.total_premium || 0), 0);
        const byCategory: Record<string, number> = { life: 0, health: 0, motor: 0, non_motor: 0 };
        for (const p of partnerPolicies) {
          byCategory[p.category] = (byCategory[p.category] || 0) + 1;
        }

        const renewalsAll = allPlanPolicies
          .filter((p) => p.days_until_due !== null && p.days_until_due <= 45 && p.days_until_due >= -15)
          .sort((a, b) => String(a.next_premium_due_date).localeCompare(String(b.next_premium_due_date)));
        const renewals = renewalsAll.slice(0, 20).map((p) => ({
          policy_id: p.id,
          client_id: p.client_id,
          client_name: p.partner_clients?.full_name || 'Client',
          client_email: p.partner_clients?.email || '',
          client_phone: p.partner_clients?.phone || '',
          category: p.category,
          insurer_name: p.insurer_name,
          policy_no: p.policy_no,
          plan_name: p.plan_name,
          next_premium_due_date: p.next_premium_due_date,
          days_until_due: p.days_until_due,
          total_premium: p.total_premium,
          sourced_by_partner: p.sourced_by_partner,
        }));

        const allPlanMfRows = clientList.flatMap((c: any) =>
          extractPlanMutualFunds(c.plan_id ? plansById[c.plan_id] : null),
        );
        const legacyMfValue = (holdings || []).reduce((sum, h) => sum + Number(h.current_value || 0), 0);
        const legacyMfSip = (holdings || []).reduce((sum, h) => sum + Number(h.sip_amount || 0), 0);
        const mfValue =
          allPlanMfRows.length > 0
            ? allPlanMfRows.reduce((sum, r) => sum + Number(r.currentValue || 0), 0)
            : legacyMfValue;
        const mfSip =
          allPlanMfRows.length > 0
            ? allPlanMfRows.reduce((sum, r) => sum + Number(r.sipAmount || 0), 0)
            : legacyMfSip;
        const reportsSent = clientList.filter((c) => c.report_sent_at).length;

        return json(200, {
          success: true,
          data: {
            seats,
            kpis: {
              clients: clientList.length,
              reports_sent: reportsSent,
              active_policies: partnerPolicies.length,
              premium_book: premiumBook,
              renewals_45d: renewalsAll.filter((r) => Number(r.days_until_due) >= 0).length,
              mf_aum: mfValue,
              mf_monthly_sip: mfSip,
              open_followups: (activities || []).length,
            },
            by_category: byCategory,
            renewals,
            recent_clients: clientList.slice(0, 8),
            followups: activities || [],
          },
        });
      }

      case 'crm_get_client': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        if (!clientId) return json(400, { success: false, error: 'client_id is required' });

        const { data: client } = await admin
          .from('partner_clients')
          .select('*')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .neq('status', 'deleted')
          .maybeSingle();
        if (!client) return json(404, { success: false, error: 'Client not found' });

        const [{ data: folios }, { data: activities }, { data: documents }] =
          await Promise.all([
            admin
              .from('crm_mf_folios')
              .select('*, crm_mf_holdings(*)')
              .eq('partner_id', user.id)
              .eq('client_id', clientId)
              .order('created_at', { ascending: false }),
            admin
              .from('crm_activities')
              .select('*')
              .eq('partner_id', user.id)
              .eq('client_id', clientId)
              .order('created_at', { ascending: false })
              .limit(30),
            admin
              .from('crm_documents')
              .select('*')
              .eq('partner_id', user.id)
              .eq('client_id', clientId)
              .order('created_at', { ascending: false }),
          ]);

        // Fetch the client's plan to derive insurance policies, mutual funds, and stocks
        let planData: any = null;
        if (client.plan_id) {
          const { data: plan } = await admin
            .from('financial_plans')
            .select('id, expense_categories, asset_categories, policies')
            .eq('id', client.plan_id)
            .maybeSingle();
          planData = plan;
        }
        const planPolicies = extractPlanPolicies(client, planData);
        const planInsurance = planData?.expense_categories?.insurance || {};
        const mfInvestments = planData?.asset_categories?.investments || {};
        const planMutualFunds = extractPlanMutualFunds(planData);

        // Derive Stocks / ETFs
        const rawStocks = Array.isArray(mfInvestments?.equityHoldings)
          ? mfInvestments.equityHoldings
          : [];
        const planStocks = rawStocks.map((st: any) => {
          const qty = Number(st?.quantity) || 0;
          const buy = Number(st?.buyPrice) || 0;
          const curr = Number(st?.currentPrice) || 0;
          const investedValue = qty > 0 && buy > 0 ? qty * buy : 0;
          const currentValue =
            qty > 0 && curr > 0 ? Math.round(qty * curr) : Number(st?.currentValue) || 0;
          const gainLoss = investedValue > 0 && currentValue > 0 ? currentValue - investedValue : null;
          return {
            tickerId: st?.tickerId || '',
            companyName: st?.companyName || st?.tickerId || 'Stock / ETF',
            exchange: st?.exchange || '',
            quantity: qty,
            buyPrice: buy > 0 ? buy : null,
            currentPrice: curr > 0 ? curr : null,
            investedValue,
            currentValue,
            gainLoss,
          };
        });

        return json(200, {
          success: true,
          data: {
            client,
            policies: planPolicies,
            plan_insurance: planInsurance,
            plan_mutual_funds: planMutualFunds,
            plan_stocks: planStocks,
            folios: folios || [],
            activities: activities || [],
            documents: documents || [],
          },
        });
      }

      case 'crm_update_client': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        if (!clientId) return json(400, { success: false, error: 'client_id is required' });

        const { data: existing } = await admin
          .from('partner_clients')
          .select('id')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!existing) return json(404, { success: false, error: 'Client not found' });

        const allowed = [
          'full_name', 'phone', 'gender', 'dob', 'marital_status', 'occupation',
          'address', 'pan_last4', 'source', 'notes', 'tags',
        ] as const;
        const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
        for (const key of allowed) {
          if (body[key] !== undefined) updates[key] = body[key];
        }
        // camelCase aliases
        if (body.fullName != null) updates.full_name = String(body.fullName);
        if (body.maritalStatus != null) updates.marital_status = body.maritalStatus;
        if (body.panLast4 != null) updates.pan_last4 = body.panLast4;

        const { data, error } = await admin
          .from('partner_clients')
          .update(updates)
          .eq('id', clientId)
          .select('*')
          .single();
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data });
      }

      case 'crm_list_policies': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        let clientQuery = admin
          .from('partner_clients')
          .select('id, full_name, email, phone, plan_id')
          .eq('partner_id', user.id)
          .neq('status', 'deleted');
        if (body.client_id || body.clientId) {
          clientQuery = clientQuery.eq('id', String(body.client_id || body.clientId));
        }
        const { data: clients, error: cErr } = await clientQuery;
        if (cErr) return json(400, { success: false, error: cErr.message });

        const clientList = clients || [];
        const planIds = clientList.map((c: any) => c.plan_id).filter(Boolean);
        let plansById: Record<string, any> = {};
        if (planIds.length > 0) {
          const { data: plans, error: pErr } = await admin
            .from('financial_plans')
            .select('id, expense_categories, policies')
            .in('id', planIds);
          if (pErr) return json(400, { success: false, error: pErr.message });
          for (const pl of plans || []) plansById[pl.id] = pl;
        }

        let result = clientList.flatMap((c: any) =>
          extractPlanPolicies(c, c.plan_id ? plansById[c.plan_id] : null),
        );
        if (body.category) result = result.filter((p) => p.category === String(body.category));
        if (body.status) result = result.filter((p) => p.status === String(body.status));

        result.sort((a, b) => {
          if (!a.next_premium_due_date && !b.next_premium_due_date) return 0;
          if (!a.next_premium_due_date) return 1;
          if (!b.next_premium_due_date) return -1;
          return String(a.next_premium_due_date).localeCompare(String(b.next_premium_due_date));
        });

        return json(200, { success: true, data: result });
      }

      case 'crm_list_renewals': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const withinDays = Number(body.within_days ?? body.withinDays ?? 45);

        const { data: clients, error: cErr } = await admin
          .from('partner_clients')
          .select('id, full_name, email, phone, plan_id')
          .eq('partner_id', user.id)
          .neq('status', 'deleted');
        if (cErr) return json(400, { success: false, error: cErr.message });

        const clientList = clients || [];
        const planIds = clientList.map((c: any) => c.plan_id).filter(Boolean);
        let plansById: Record<string, any> = {};
        if (planIds.length > 0) {
          const { data: plans, error: pErr } = await admin
            .from('financial_plans')
            .select('id, expense_categories, policies')
            .in('id', planIds);
          if (pErr) return json(400, { success: false, error: pErr.message });
          for (const pl of plans || []) plansById[pl.id] = pl;
        }

        const renewals = clientList
          .flatMap((c: any) => extractPlanPolicies(c, c.plan_id ? plansById[c.plan_id] : null))
          .filter((p) => p.days_until_due !== null && p.days_until_due <= withinDays)
          .sort((a, b) => String(a.next_premium_due_date).localeCompare(String(b.next_premium_due_date)))
          .map((p) => ({
            policy_id: p.id,
            client_id: p.client_id,
            client_name: p.partner_clients?.full_name || 'Client',
            client_email: p.partner_clients?.email || '',
            client_phone: p.partner_clients?.phone || '',
            category: p.category,
            insurer_name: p.insurer_name,
            policy_no: p.policy_no,
            plan_name: p.plan_name,
            next_premium_due_date: p.next_premium_due_date,
            days_until_due: p.days_until_due,
            total_premium: p.total_premium,
            sourced_by_partner: p.sourced_by_partner,
          }));

        return json(200, { success: true, data: renewals });
      }

      case 'crm_upsert_policy': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const clientId = String(body.client_id || body.clientId || '');
        const category = String(body.category || '').trim();
        const policyNo = String(body.policy_no || body.policyNo || '').trim();
        const insurerName = String(body.insurer_name || body.insurerName || '').trim();
        if (!clientId || !category || !policyNo || !insurerName) {
          return json(400, {
            success: false,
            error: 'client_id, category, policy_no, and insurer_name are required',
          });
        }

        const { data: client } = await admin
          .from('partner_clients')
          .select('id')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!client) return json(404, { success: false, error: 'Client not found' });

        const policyId = body.policy_id || body.policyId
          ? String(body.policy_id || body.policyId)
          : null;

        const row: Record<string, unknown> = {
          partner_id: user.id,
          client_id: clientId,
          category,
          sub_category: body.sub_category ?? body.subCategory ?? null,
          policy_no: policyNo,
          insurer_name: insurerName,
          plan_name: body.plan_name ?? body.planName ?? null,
          insured_name: body.insured_name ?? body.insuredName ?? null,
          policy_start_date: body.policy_start_date ?? body.policyStartDate ?? null,
          policy_end_date: body.policy_end_date ?? body.policyEndDate ?? null,
          next_premium_due_date: body.next_premium_due_date ?? body.nextPremiumDueDate ?? null,
          premium_frequency: body.premium_frequency ?? body.premiumFrequency ?? null,
          premium_amount: Number(body.premium_amount ?? body.premiumAmount ?? 0) || 0,
          gst_amount: Number(body.gst_amount ?? body.gstAmount ?? 0) || 0,
          total_premium: Number(body.total_premium ?? body.totalPremium ?? body.premium_amount ?? body.premiumAmount ?? 0) || 0,
          status: body.status || 'Active',
          payment_mode: body.payment_mode ?? body.paymentMode ?? null,
          nominee_name: body.nominee_name ?? body.nomineeName ?? null,
          nominee_relation: body.nominee_relation ?? body.nomineeRelation ?? null,
          commission_amount: Number(body.commission_amount ?? body.commissionAmount ?? 0) || 0,
          commission_status: body.commission_status ?? body.commissionStatus ?? null,
          notes: body.notes ?? null,
          details: body.details && typeof body.details === 'object' ? body.details : {},
          updated_at: new Date().toISOString(),
        };

        // ---- Local policy path handling ----
const rawPath = String(body.local_policy_path || body.localPolicyPath || '').trim();
if (rawPath) {
  if (!isValidPartnerPath(rawPath)) {
    return json(400, { success: false, error: 'Invalid localPolicyPath – must be inside the partner whitelist folder' });
  }
  row.local_policy_path = rawPath;
}

let saved;
        if (policyId) {
          const { data, error } = await admin
            .from('crm_policies')
            .update(row)
            .eq('id', policyId)
            .eq('partner_id', user.id)
            .select('*')
            .single();
          if (error) return json(400, { success: false, error: error.message });
          saved = data;
        } else {
          const { data, error } = await admin
            .from('crm_policies')
            .insert(row)
            .select('*')
            .single();
          if (error) return json(400, { success: false, error: error.message });
          saved = data;
        }

        const detail = asObject(body.category_details || body.categoryDetails);
        const pid = saved.id as string;
        if (category === 'life' && Object.keys(detail).length) {
          await admin.from('crm_life_policy_details').upsert({
            policy_id: pid,
            sum_assured: detail.sum_assured ?? detail.sumAssured ?? null,
            policy_term_pt: detail.policy_term_pt ?? detail.policyTermPt ?? null,
            premium_paying_term_ppt: detail.premium_paying_term_ppt ?? detail.premiumPayingTermPpt ?? null,
            plan_short_description: detail.plan_short_description ?? detail.planShortDescription ?? null,
          });
        } else if (category === 'health' && Object.keys(detail).length) {
          await admin.from('crm_health_policy_details').upsert({
            policy_id: pid,
            sum_insured: detail.sum_insured ?? detail.sumInsured ?? null,
            policy_term_pt: detail.policy_term_pt ?? detail.policyTermPt ?? null,
            members_in_policy: detail.members_in_policy ?? detail.membersInPolicy ?? [],
            ped_details: detail.ped_details ?? detail.pedDetails ?? null,
            plan_short_description: detail.plan_short_description ?? detail.planShortDescription ?? null,
          });
        } else if (category === 'motor' && Object.keys(detail).length) {
          await admin.from('crm_motor_policy_details').upsert({
            policy_id: pid,
            vehicle_no: detail.vehicle_no ?? detail.vehicleNo ?? null,
            vehicle_model: detail.vehicle_model ?? detail.vehicleModel ?? null,
            idv: detail.idv ?? null,
            od_premium: detail.od_premium ?? detail.odPremium ?? null,
            tp_premium: detail.tp_premium ?? detail.tpPremium ?? null,
            addons_opted: detail.addons_opted ?? detail.addonsOpted ?? null,
          });
        } else if (category === 'non_motor' && Object.keys(detail).length) {
          await admin.from('crm_non_motor_policy_details').upsert({
            policy_id: pid,
            product_type: detail.product_type ?? detail.productType ?? null,
            sum_insured: detail.sum_insured ?? detail.sumInsured ?? null,
            location_or_asset_details: detail.location_or_asset_details ?? detail.locationOrAssetDetails ?? null,
          });
        }

        return json(200, { success: true, data: saved });
      }

      case 'crm_delete_policy': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const policyId = String(body.policy_id || body.policyId || '');
        if (!policyId) return json(400, { success: false, error: 'policy_id is required' });
        const { error } = await admin
          .from('crm_policies')
          .delete()
          .eq('id', policyId)
          .eq('partner_id', user.id);
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data: { deleted: true } });
      }

      case 'crm_upsert_mf_folio': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        if (!clientId) return json(400, { success: false, error: 'client_id is required' });
        const { data: client } = await admin
          .from('partner_clients')
          .select('id')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!client) return json(404, { success: false, error: 'Client not found' });

        const folioId = body.folio_id || body.folioId ? String(body.folio_id || body.folioId) : null;
        const folioRow = {
          partner_id: user.id,
          client_id: clientId,
          folio_number: body.folio_number ?? body.folioNumber ?? null,
          amc_name: body.amc_name ?? body.amcName ?? null,
          investor_name: body.investor_name ?? body.investorName ?? null,
          notes: body.notes ?? null,
          updated_at: new Date().toISOString(),
        };

        let folio;
        if (folioId) {
          const { data, error } = await admin
            .from('crm_mf_folios')
            .update(folioRow)
            .eq('id', folioId)
            .eq('partner_id', user.id)
            .select('*')
            .single();
          if (error) return json(400, { success: false, error: error.message });
          folio = data;
        } else {
          const { data, error } = await admin.from('crm_mf_folios').insert(folioRow).select('*').single();
          if (error) return json(400, { success: false, error: error.message });
          folio = data;
        }

        const holdings = Array.isArray(body.holdings) ? body.holdings : [];
        for (const h of holdings) {
          const holding = asObject(h);
          const holdingId = holding.id ? String(holding.id) : null;
          const hRow = {
            folio_id: folio.id,
            partner_id: user.id,
            scheme_name: String(holding.scheme_name ?? holding.schemeName ?? ''),
            amount_invested: Number(holding.amount_invested ?? holding.amountInvested ?? 0) || 0,
            current_value: Number(holding.current_value ?? holding.currentValue ?? 0) || 0,
            units: holding.units != null ? Number(holding.units) : null,
            nav: holding.nav != null ? Number(holding.nav) : null,
            sip_amount: Number(holding.sip_amount ?? holding.sipAmount ?? 0) || 0,
            sip_day_of_month: holding.sip_day_of_month ?? holding.sipDayOfMonth ?? null,
            status: String(holding.status || 'Active'),
            updated_at: new Date().toISOString(),
          };
          if (!hRow.scheme_name) continue;
          if (holdingId) {
            await admin.from('crm_mf_holdings').update(hRow).eq('id', holdingId).eq('partner_id', user.id);
          } else {
            await admin.from('crm_mf_holdings').insert(hRow);
          }
        }

        const { data: full } = await admin
          .from('crm_mf_folios')
          .select('*, crm_mf_holdings(*)')
          .eq('id', folio.id)
          .single();
        return json(200, { success: true, data: full || folio });
      }

      case 'crm_add_activity': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const clientId = String(body.client_id || body.clientId || '');
        const activityType = String(body.activity_type || body.activityType || 'note');
        if (!clientId) return json(400, { success: false, error: 'client_id is required' });

        const { data: client } = await admin
          .from('partner_clients')
          .select('id')
          .eq('id', clientId)
          .eq('partner_id', user.id)
          .maybeSingle();
        if (!client) return json(404, { success: false, error: 'Client not found' });

        const { data, error } = await admin
          .from('crm_activities')
          .insert({
            partner_id: user.id,
            client_id: clientId,
            policy_id: body.policy_id || body.policyId || null,
            activity_type: activityType,
            subject: body.subject || null,
            body: body.body || body.notes || null,
            due_at: body.due_at || body.dueAt || null,
          })
          .select('*')
          .single();
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data });
      }

      case 'crm_complete_activity': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;
        const activityId = String(body.activity_id || body.activityId || '');
        if (!activityId) return json(400, { success: false, error: 'activity_id is required' });
        const { data, error } = await admin
          .from('crm_activities')
          .update({ completed_at: new Date().toISOString() })
          .eq('id', activityId)
          .eq('partner_id', user.id)
          .select('*')
          .single();
        if (error) return json(400, { success: false, error: error.message });
        return json(200, { success: true, data });
      }

      case 'search_mf_schemes': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('WEALTHTICKER_API_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'WealthTicker API key is not configured on the server (WEALTHTICKER_API_KEY).',
          });
        }

        const search = String(body.search ?? '').trim();
        if (search.length < 2) {
          return json(400, {
            success: false,
            error: 'Please enter at least 2 characters to search mutual fund schemes.',
          });
        }

        const page = Math.max(1, Number(body.page) || 1);
        const limit = Math.min(25, Math.max(1, Number(body.limit) || 12));

        const params = new URLSearchParams({
          search,
          page: String(page),
          limit: String(limit),
        });
        for (const key of ['plan', 'option', 'category', 'subCategory', 'amc'] as const) {
          const val = typeof body[key] === 'string' ? body[key].trim() : '';
          if (val) params.set(key, val);
        }

        const wt = await fetchWealthTicker(`/funds?${params.toString()}`, apiKey);
        if (!wt.ok) return wt.response;
        const wtPayload = wt.payload;

        const items = Array.isArray(wtPayload?.data)
          ? wtPayload.data
          : Array.isArray(wtPayload?.data?.funds)
          ? wtPayload.data.funds
          : Array.isArray(wtPayload?.funds)
          ? wtPayload.funds
          : [];
        const meta = wtPayload?.meta && typeof wtPayload.meta === 'object' ? wtPayload.meta : {};
        return json(200, { success: true, data: { items, meta } });
      }

      case 'get_mf_scheme_metrics': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('WEALTHTICKER_API_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'WealthTicker API key is not configured on the server (WEALTHTICKER_API_KEY).',
          });
        }

        const schemeCode = String(body.schemeCode ?? body.scheme_code ?? '').trim();
        if (!/^\d+$/.test(schemeCode)) {
          return json(400, { success: false, error: 'Valid numeric schemeCode is required.' });
        }

        const wt = await fetchWealthTicker(`/funds/${encodeURIComponent(schemeCode)}`, apiKey);
        if (!wt.ok) return wt.response;
        const fund = wt.payload?.data ?? wt.payload;
        return json(200, { success: true, data: fund });
      }

      case 'get_mf_scheme_nav': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('WEALTHTICKER_API_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'WealthTicker API key is not configured on the server (WEALTHTICKER_API_KEY).',
          });
        }

        const schemeCode = String(body.schemeCode ?? body.scheme_code ?? '').trim();
        if (!/^\d+$/.test(schemeCode)) {
          return json(400, { success: false, error: 'Valid numeric schemeCode is required.' });
        }

        const params = new URLSearchParams();
        const from = typeof body.from === 'string' ? body.from.trim() : '';
        const to = typeof body.to === 'string' ? body.to.trim() : '';
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        const qs = params.toString();

        const wt = await fetchWealthTicker(
          `/funds/${encodeURIComponent(schemeCode)}/nav${qs ? `?${qs}` : ''}`,
          apiKey,
        );
        if (!wt.ok) return wt.response;
        const points = Array.isArray(wt.payload?.data) ? wt.payload.data : [];
        const meta = wt.payload?.meta && typeof wt.payload.meta === 'object' ? wt.payload.meta : {};
        return json(200, { success: true, data: { points, meta } });
      }

      case 'get_mf_categories': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('WEALTHTICKER_API_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'WealthTicker API key is not configured on the server (WEALTHTICKER_API_KEY).',
          });
        }

        const wt = await fetchWealthTicker('/categories', apiKey);
        if (!wt.ok) return wt.response;
        const items = Array.isArray(wt.payload?.data) ? wt.payload.data : [];
        return json(200, { success: true, data: { items, meta: wt.payload?.meta || {} } });
      }

      case 'list_mf_amcs': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('WEALTHTICKER_API_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'WealthTicker API key is not configured on the server (WEALTHTICKER_API_KEY).',
          });
        }

        const wt = await fetchWealthTicker('/amcs', apiKey);
        if (!wt.ok) return wt.response;
        const items = Array.isArray(wt.payload?.data) ? wt.payload.data : [];
        return json(200, { success: true, data: { items, meta: wt.payload?.meta || {} } });
      }

      case 'get_mf_amc_detail': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('WEALTHTICKER_API_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'WealthTicker API key is not configured on the server (WEALTHTICKER_API_KEY).',
          });
        }

        const slug = String(body.slug ?? '').trim();
        if (!/^[a-z0-9-]+$/i.test(slug)) {
          return json(400, { success: false, error: 'Valid AMC slug is required.' });
        }

        const wt = await fetchWealthTicker(`/amcs/${encodeURIComponent(slug)}`, apiKey);
        if (!wt.ok) return wt.response;
        const detail = wt.payload?.data ?? wt.payload;
        return json(200, { success: true, data: detail });
      }

      case 'search_stock': {
        const partnerRes = await assertPartner(admin, user.id);
        if (!partnerRes.ok) return partnerRes.response;

        const apiKey = Deno.env.get('INDIANAPI_KEY')?.trim();
        if (!apiKey) {
          return json(503, {
            success: false,
            error: 'IndianAPI key is not configured on the server (INDIANAPI_KEY).',
          });
        }

        const name = String(body.name ?? body.search ?? '').trim();
        if (name.length < 2) {
          return json(400, {
            success: false,
            error: 'Please enter at least 2 characters to search a stock or ETF.',
          });
        }

        const stockRes = await fetch(
          `https://stock.indianapi.in/stock?name=${encodeURIComponent(name)}`,
          {
            method: 'GET',
            headers: {
              'X-API-Key': apiKey,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(10000),
          },
        );

        const stockPayload = await stockRes.json().catch(() => null);
        if (!stockRes.ok) {
          const errMsg = unwrapWealthTickerError(stockPayload, stockRes.status);
          return json(stockRes.status >= 400 && stockRes.status < 600 ? stockRes.status : 502, {
            success: false,
            error: errMsg,
          });
        }

        if (!stockPayload || typeof stockPayload !== 'object' || (!stockPayload.companyName && !stockPayload.tickerId)) {
          return json(404, {
            success: false,
            error: `No stock or ETF found matching "${name}".`,
          });
        }

        const cp = stockPayload.currentPrice && typeof stockPayload.currentPrice === 'object'
          ? stockPayload.currentPrice
          : {};
        const nseNum = cp.NSE != null && cp.NSE !== '' ? Number(cp.NSE) : null;
        const bseNum = cp.BSE != null && cp.BSE !== '' ? Number(cp.BSE) : null;

        return json(200, {
          success: true,
          data: {
            tickerId: stockPayload.tickerId ?? name.toUpperCase(),
            companyName: stockPayload.companyName ?? name,
            industry: stockPayload.industry ?? '',
            percentChange: stockPayload.percentChange != null ? Number(stockPayload.percentChange) : null,
            currentPrice: {
              NSE: Number.isFinite(nseNum) ? nseNum : null,
              BSE: Number.isFinite(bseNum) ? bseNum : null,
            },
            yearHigh: stockPayload.yearHigh != null ? Number(stockPayload.yearHigh) : null,
            yearLow: stockPayload.yearLow != null ? Number(stockPayload.yearLow) : null,
          },
        });
      }

      default:
        return json(400, {
          success: false,
          error: `Unknown action: ${action}`,
          allowed: [
            'register_partner',
            'get_me',
            'update_profile',
            'complete_password_change',
            'list_clients',
            'create_client',
            'update_client',
            'delete_client',
            'get_client_plan',
            'get_client_report',
            'get_my_report',
            'send_client_report',
            'create_seat_order',
            'confirm_seat_payment',
            'crm_dashboard',
            'crm_get_client',
            'crm_update_client',
            'crm_list_policies',
            'crm_list_renewals',
            'crm_upsert_policy',
            'crm_delete_policy',
            'crm_upsert_mf_folio',
            'crm_add_activity',
            'crm_complete_activity',
            'search_mf_schemes',
            'get_mf_scheme_metrics',
            'get_mf_scheme_nav',
            'get_mf_categories',
            'list_mf_amcs',
            'get_mf_amc_detail',
            'search_stock',
          ],
        });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'partner-api failed';
    console.error('partner-api', action, message);
    return json(500, { success: false, error: message });
  }
});
