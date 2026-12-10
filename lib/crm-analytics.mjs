import { z } from 'zod';
import { HttpError, query } from './db.mjs';
import { isPg, whereBuilder } from './dialect-sql.mjs';
import { salesStages } from './crm-sales-leads.mjs';
import { landingSubjectPrefix } from './form-sources.mjs';

export async function crmAnalytics(url, run = query) {
  const pg = isPg();
  const params = url.searchParams;
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if ([from, to].some(d => d && !z.iso.date().safeParse(d).success) || (from && to && from > to)) {
    throw new HttpError(422, 'Choose a valid date range.');
  }

  const buildDate = (col = 'created_at', w = whereBuilder(pg)) => ({
    ...w.range(col, col, from, to),
    args: w.values
  });

  const q1 = buildDate('l.created_at');
  const q2 = buildDate('l.created_at');
  const w3 = whereBuilder(pg);
  const subContact3 = w3.range('created_at', 'created_at', from, to);
  const subAppt3 = w3.range('created_at', 'created_at', from, to);
  const lead3a = w3.range('l.created_at', 'l.created_at', from, to);
  const lead3b = w3.range('l.created_at', 'l.created_at', from, to);
  const q4 = buildDate('l.created_at');
  const q5 = buildDate('COALESCE(a.appointment_date, a.created_at)');
  const q6 = buildDate('COALESCE(a.appointment_date, a.created_at)');
  const w7 = whereBuilder(pg);
  const subContact7 = w7.range('created_at', 'created_at', from, to);
  const subAppt7 = w7.range('created_at', 'created_at', from, to);
  const manualFalse = pg ? 'is_manual IS FALSE' : 'is_manual = 0';
  const dayExpr = pg ? "(created_at AT TIME ZONE 'UTC')::date" : 'DATE(created_at)';

  const [
    stageRows,
    valueRows,
    conversionRows,
    sourceRows,
    apptStatusRows,
    apptTypeRows,
    trendRows
  ] = await Promise.all([
    run(`SELECT l.stage, COUNT(*) AS total FROM next_crm_leads l ${q1.where} GROUP BY l.stage`, q1.args),
    run(
      `SELECT l.currency, l.stage, SUM(l.estimated_value) AS estimated_value, COUNT(l.estimated_value) AS valued_leads
       FROM next_crm_leads l ${q2.where}
       GROUP BY l.currency, l.stage`,
      q2.args
    ),
    run(
      `SELECT
         (SELECT COUNT(*) FROM contacts WHERE ${manualFalse} ${subContact3.and}) +
         (SELECT COUNT(*) FROM appointments WHERE 1=1 ${subAppt3.and}) AS total_submissions,
         (SELECT COUNT(*) FROM next_crm_lead_sources ls JOIN next_crm_leads l ON l.id = ls.lead_id ${lead3a.where}) AS converted_submissions,
         (SELECT COUNT(*) FROM next_crm_leads l ${lead3b.where}) AS total_leads`,
      w3.values
    ),
    run(
      `SELECT
         COALESCE(ls.resource, 'manual') AS source_type,
         COUNT(*) AS lead_count,
         SUM(CASE WHEN l.stage = 'won' THEN 1 ELSE 0 END) AS won_count
       FROM next_crm_leads l
       LEFT JOIN next_crm_lead_sources ls ON ls.lead_id = l.id
       ${q4.where}
       GROUP BY COALESCE(ls.resource, 'manual')`,
      q4.args
    ),
    run(
      `SELECT a.status, COUNT(*) AS total
       FROM appointments a ${q5.where}
       GROUP BY a.status`,
      q5.args
    ),
    run(
      `SELECT COALESCE(a.meeting_type, 'unassigned') AS meeting_type, COUNT(*) AS total
       FROM appointments a ${q6.where}
       GROUP BY COALESCE(a.meeting_type, 'unassigned')`,
      q6.args
    ),
    run(
      `SELECT day, submission_kind, COUNT(*) AS total
       FROM (
         SELECT ${dayExpr} AS day,
           CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing' ELSE 'contact' END AS submission_kind
         FROM contacts WHERE ${manualFalse} ${subContact7.and}
         UNION ALL
         SELECT ${dayExpr} AS day,
           CASE WHEN request_data IS NOT NULL THEN 'project' WHEN appointment_date IS NOT NULL THEN 'booking' ELSE 'service' END AS submission_kind
         FROM appointments WHERE 1=1 ${subAppt7.and}
       ) t
       GROUP BY day, submission_kind
       ORDER BY day DESC, submission_kind ASC
       LIMIT 120`,
      w7.values
    )
  ]);

  const stageCounts = Object.fromEntries(salesStages.map(s => [s, 0]));
  for (const row of stageRows) stageCounts[row.stage] = Number(row.total);
  const totalLeads = Object.values(stageCounts).reduce((a, b) => a + b, 0);
  const won = stageCounts.won;
  const lost = stageCounts.lost;
  const onHold = stageCounts.on_hold;
  const active = totalLeads - won - lost - onHold;
  const decided = won + lost;

  const conv = conversionRows[0] || {};
  const totalSubmissions = Number(conv.total_submissions || 0);
  const convertedSubmissions = Number(conv.converted_submissions || 0);

  // Aggregate estimated deal values by currency (never labelled collected revenue).
  const currencyTotals = new Map();
  for (const row of valueRows) {
    if (row.estimated_value === null || row.estimated_value === undefined) continue;
    const cur = String(row.currency || 'INR');
    if (!currencyTotals.has(cur)) {
      currencyTotals.set(cur, { currency: cur, total_estimated_cents: 0n, active_estimated_cents: 0n, won_estimated_cents: 0n, lost_estimated_cents: 0n });
    }
    const match = String(row.estimated_value).trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!match) continue;
    const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
    const entry = currencyTotals.get(cur);
    entry.total_estimated_cents += cents;
    if (row.stage === 'won') entry.won_estimated_cents += cents;
    else if (row.stage === 'lost') entry.lost_estimated_cents += cents;
    else if (row.stage !== 'on_hold') entry.active_estimated_cents += cents;
  }

  const fmt = cents => `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
  const estimatedDealValues = [...currencyTotals.values()].map(e => ({
    currency: e.currency,
    total_estimated: fmt(e.total_estimated_cents),
    active_estimated: fmt(e.active_estimated_cents),
    won_estimated: fmt(e.won_estimated_cents),
    lost_estimated: fmt(e.lost_estimated_cents)
  }));

  const appointmentsByStatus = { pending: 0, confirmed: 0, completed: 0, cancelled: 0 };
  for (const r of apptStatusRows) {
    if (Object.hasOwn(appointmentsByStatus, r.status)) appointmentsByStatus[r.status] = Number(r.total);
  }
  const totalAppointments = Object.values(appointmentsByStatus).reduce((a, b) => a + b, 0);

  return {
    range: { from: from || null, to: to || null },
    revenue_disclaimer: 'Estimated deal values reflect pipeline projections only, not collected or invoiced revenue.',
    leads: {
      total: totalLeads,
      active,
      won,
      lost,
      on_hold: onHold,
      win_rate_percent: decided > 0 ? Number(((won / decided) * 100).toFixed(1)) : null,
      stages: stageCounts,
      by_stage_and_currency: valueRows.map(r => ({
        currency: r.currency,
        stage: r.stage,
        estimated_value: r.estimated_value == null ? null : String(r.estimated_value),
        valued_leads: Number(r.valued_leads || 0)
      }))
    },
    conversion: {
      total_submissions: totalSubmissions,
      converted_submissions: convertedSubmissions,
      submission_to_lead_percent: totalSubmissions > 0 ? Number(((convertedSubmissions / totalSubmissions) * 100).toFixed(1)) : null
    },
    estimated_deal_values: estimatedDealValues,
    sources: sourceRows.map(r => ({
      source_type: r.source_type,
      lead_count: Number(r.lead_count || 0),
      won_count: Number(r.won_count || 0)
    })),
    appointments: {
      total: totalAppointments,
      by_status: appointmentsByStatus,
      by_meeting_type: apptTypeRows.map(r => ({
        meeting_type: r.meeting_type,
        total: Number(r.total || 0)
      }))
    },
    submission_trends: trendRows.map(r => ({
      day: String(r.day).slice(0, 10),
      submission_kind: r.submission_kind,
      total: Number(r.total || 0)
    }))
  };
}
