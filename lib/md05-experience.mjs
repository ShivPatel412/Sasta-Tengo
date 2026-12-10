import { z } from 'zod';
import { HttpError, insert, query, transaction } from './db.mjs';
import { dialectSql, isPg, whereBuilder } from './dialect-sql.mjs';
import { experienceSchema, serialize, storageData } from './validation.mjs';
import { sanitizeCsvCell } from './crm-csv.mjs';

export const employmentTypes = ['full_time', 'part_time', 'contract', 'freelance', 'internship', 'advisory', 'founder'];
export const portfolioVisibilities = ['draft_private', 'preview_ready', 'published_intentional'];

export const validExpId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const safeHttpUrl = z.string().trim().max(2048).refine(
  v => v === '' || /^https?:\/\/[^\s]+$/i.test(v),
  'Use an HTTP or HTTPS URL.'
);

const achievementSchema = z.object({
  metric: z.string().trim().min(1).max(120),
  outcome: z.string().trim().min(1).max(400),
  impact_area: z.string().trim().max(80).default('')
}).strict();

const certificationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  issuer: z.string().trim().min(1).max(160),
  issued_date: z.iso.date().nullable().optional(),
  credential_url: safeHttpUrl.default('')
}).strict();

const referenceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(160).default(''),
  relationship: z.string().trim().max(160).default(''),
  contact_note: z.string().trim().max(240).default('')
}).strict();

export const experienceProfileSchema = z.object({
  employment_type: z.enum(employmentTypes).default('full_time'),
  responsibilities: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
  measurable_achievements: z.array(achievementSchema).max(20).default([]),
  certifications: z.array(certificationSchema).max(20).default([]),
  supporting_references: z.array(referenceSchema).max(15).default([]),
  portfolio_visibility: z.enum(portfolioVisibilities).default('published_intentional'),
  preview_notes: z.string().trim().max(1000).default('')
}).strict();

export const extendedExperienceCreateSchema = experienceSchema.safeExtend(experienceProfileSchema.shape).strict()
  .refine(v => v.is_current || !v.end_date || v.end_date >= v.start_date, {
    message: 'End date precedes start date',
    path: ['end_date']
  });

export const extendedExperienceUpdateSchema = experienceSchema.safeExtend({
  ...experienceProfileSchema.shape,
  version: z.number().int().positive().default(1)
}).strict().refine(v => v.is_current || !v.end_date || v.end_date >= v.start_date, {
  message: 'End date precedes start date',
  path: ['end_date']
});

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

export function calculateMonthsTenure(startDateStr, endDateStr, isCurrent, refNow = new Date()) {
  if (!startDateStr || !/^\d{4}-\d{2}-\d{2}/.test(String(startDateStr))) return 0;
  const start = new Date(`${String(startDateStr).slice(0, 10)}T00:00:00.000Z`);
  const end = isCurrent || !endDateStr
    ? refNow
    : new Date(`${String(endDateStr).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth()) + 1;
  return Math.max(1, months);
}

function formatExperienceRow(row) {
  const base = serialize({
    id: row.id,
    title: row.title,
    company: row.company,
    logo: row.logo,
    website: row.website,
    location: row.location,
    start_date: row.start_date ? String(row.start_date).slice(0, 10) : null,
    end_date: row.end_date ? String(row.end_date).slice(0, 10) : null,
    is_current: row.is_current,
    description: row.description,
    summary: row.summary,
    highlights: row.highlights,
    technologies: row.technologies,
    order: row.order,
    created_at: row.created_at,
    updated_at: row.updated_at
  }, 'experience');

  const employmentType = row.employment_type || 'full_time';
  const responsibilities = parseJson(row.responsibilities, []);
  const measurableAchievements = parseJson(row.measurable_achievements, []);
  const certifications = parseJson(row.certifications, []);
  const supportingReferences = parseJson(row.supporting_references, []);
  const visibility = row.portfolio_visibility || 'published_intentional';
  const months = calculateMonthsTenure(base.start_date, base.end_date, base.is_current);

  return {
    ...base,
    id: String(row.id),
    order: Number(row.order || 0),
    highlights: Array.isArray(base.highlights) ? base.highlights : [],
    technologies: Array.isArray(base.technologies) ? base.technologies : [],
    employment_type: employmentType,
    responsibilities: Array.isArray(responsibilities) ? responsibilities : [],
    measurable_achievements: Array.isArray(measurableAchievements) ? measurableAchievements : [],
    certifications: Array.isArray(certifications) ? certifications : [],
    supporting_references: Array.isArray(supportingReferences) ? supportingReferences : [],
    portfolio_visibility: visibility,
    preview_notes: row.preview_notes || '',
    profile_version: Number(row.profile_version || 1),
    tenure_months: months
  };
}

export async function listExperienceWorkspace(owner, url, run = query) {
  const pg = isPg();
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 200);
  const employmentType = sp.get('employment_type') || '';
  const visibility = sp.get('visibility') || '';
  const skill = (sp.get('skill') || '').trim().slice(0, 80);

  const w = whereBuilder(pg);
  const pOwner = w.next(owner);
  if (search) {
    const like = `%${search}%`;
    w.add(
      '(e.title LIKE ? OR e.company LIKE ? OR e.location LIKE ? OR e.description LIKE ?)',
      (p1, p2, p3, p4) => `(e.title ILIKE ${p1} OR e.company ILIKE ${p2} OR COALESCE(e.location,'') ILIKE ${p3} OR e.description ILIKE ${p4})`,
      like, like, like, like
    );
  }
  if (employmentType && employmentType !== 'all') {
    if (!employmentTypes.includes(employmentType)) throw new HttpError(422, 'Invalid employment type filter.');
    w.add("COALESCE(p.employment_type, 'full_time') = ?", p => `COALESCE(p.employment_type, 'full_time') = ${p}`, employmentType);
  }
  if (visibility && visibility !== 'all') {
    if (!portfolioVisibilities.includes(visibility)) throw new HttpError(422, 'Invalid visibility filter.');
    w.add("COALESCE(p.portfolio_visibility, 'published_intentional') = ?", p => `COALESCE(p.portfolio_visibility, 'published_intentional') = ${p}`, visibility);
  }

  const qOrder = pg ? 'e."order"' : 'e.`order`';
  const where = w.clauses.length ? w.clauses.join(' AND ') : '1=1';
  const rows = await run(`
    SELECT
      e.*,
      p.employment_type, p.responsibilities, p.measurable_achievements,
      p.certifications, p.supporting_references, p.portfolio_visibility,
      p.preview_notes, p.version AS profile_version
    FROM experience e
    LEFT JOIN next_experience_profiles p ON p.experience_id = e.id AND p.owner_id = ${pOwner}
    WHERE ${where}
    ORDER BY e.is_current DESC, e.start_date DESC, ${qOrder} ASC, e.id DESC
    LIMIT 200
  `, w.values);

  let items = rows.map(formatExperienceRow);
  if (skill) {
    const sLow = skill.toLowerCase();
    items = items.filter(it => it.technologies.some(t => String(t).toLowerCase() === sLow));
  }

  return { data: items, total: items.length };
}

export async function getExperienceOverview(owner, run = query) {
  const rows = await run(dialectSql(`
    SELECT
      e.*,
      p.employment_type, p.responsibilities, p.measurable_achievements,
      p.certifications, p.supporting_references, p.portfolio_visibility,
      p.preview_notes, p.version AS profile_version
    FROM experience e
    LEFT JOIN next_experience_profiles p ON p.experience_id = e.id AND p.owner_id = ?
    ORDER BY e.is_current DESC, e.start_date DESC, e.\`order\` ASC
  `, `
    SELECT
      e.*,
      p.employment_type, p.responsibilities, p.measurable_achievements,
      p.certifications, p.supporting_references, p.portfolio_visibility,
      p.preview_notes, p.version AS profile_version
    FROM experience e
    LEFT JOIN next_experience_profiles p ON p.experience_id = e.id AND p.owner_id = $1
    ORDER BY e.is_current DESC, e.start_date DESC, e."order" ASC
  `), [owner]);

  const items = rows.map(formatExperienceRow);
  const skillMap = new Map();
  const typeCounts = {};
  let totalMonths = 0;
  let totalAchievements = 0;
  let totalCertifications = 0;
  let totalReferences = 0;

  for (const item of items) {
    totalMonths += item.tenure_months;
    totalAchievements += item.measurable_achievements.length;
    totalCertifications += item.certifications.length;
    totalReferences += item.supporting_references.length;
    typeCounts[item.employment_type] = (typeCounts[item.employment_type] || 0) + 1;
    for (const tech of item.technologies) {
      const key = String(tech).trim();
      if (!key) continue;
      if (!skillMap.has(key)) skillMap.set(key, { skill: key, count: 0, roles: [] });
      const rec = skillMap.get(key);
      rec.count++;
      rec.roles.push({ id: item.id, title: item.title, company: item.company });
    }
  }

  const skills = [...skillMap.values()].sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill));

  return {
    summary: {
      total_entries: items.length,
      current_roles: items.filter(i => i.is_current).length,
      previous_roles: items.filter(i => !i.is_current).length,
      total_months_tenure: totalMonths,
      distinct_skills_count: skills.length,
      achievements_count: totalAchievements,
      certifications_count: totalCertifications,
      references_count: totalReferences,
      by_employment_type: typeCounts
    },
    skills,
    timeline: items.map(i => ({
      id: i.id,
      title: i.title,
      company: i.company,
      location: i.location,
      employment_type: i.employment_type,
      start_date: i.start_date,
      end_date: i.end_date,
      is_current: i.is_current,
      tenure_months: i.tenure_months,
      portfolio_visibility: i.portfolio_visibility,
      technologies: i.technologies
    }))
  };
}

export async function createExtendedExperience(owner, input, runTx = transaction) {
  const parsed = extendedExperienceCreateSchema.parse(input);
  const baseInput = {
    title: parsed.title,
    company: parsed.company,
    logo: parsed.logo ?? null,
    website: parsed.website ?? null,
    location: parsed.location ?? null,
    start_date: parsed.start_date,
    end_date: parsed.is_current ? null : (parsed.end_date ?? null),
    is_current: parsed.is_current,
    description: parsed.description,
    summary: parsed.summary ?? null,
    highlights: parsed.highlights,
    technologies: parsed.technologies,
    order: parsed.order
  };

  return runTx(async connection => {
    const id = await insert('experience', storageData(baseInput), connection);
    await query(dialectSql(`
      INSERT INTO next_experience_profiles (
        experience_id, owner_id, employment_type, responsibilities,
        measurable_achievements, certifications, supporting_references,
        portfolio_visibility, preview_notes, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_experience_profiles (
        experience_id, owner_id, employment_type, responsibilities,
        measurable_achievements, certifications, supporting_references,
        portfolio_visibility, preview_notes, version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `), [
      id,
      owner,
      parsed.employment_type,
      JSON.stringify(parsed.responsibilities),
      JSON.stringify(parsed.measurable_achievements),
      JSON.stringify(parsed.certifications),
      JSON.stringify(parsed.supporting_references),
      parsed.portfolio_visibility,
      parsed.preview_notes
    ], connection);
    return { id: String(id), version: 1 };
  });
}

export async function updateExtendedExperience(owner, id, input, runTx = transaction) {
  const pg = isPg();
  if (!validExpId(id)) throw new HttpError(404, 'Experience record not found.');
  const parsed = extendedExperienceUpdateSchema.parse(input);
  const baseData = storageData({
    title: parsed.title,
    company: parsed.company,
    logo: parsed.logo ?? null,
    website: parsed.website ?? null,
    location: parsed.location ?? null,
    start_date: parsed.start_date,
    end_date: parsed.is_current ? null : (parsed.end_date ?? null),
    is_current: parsed.is_current,
    description: parsed.description,
    summary: parsed.summary ?? null,
    highlights: parsed.highlights,
    technologies: parsed.technologies,
    order: parsed.order
  });

  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT id FROM experience WHERE id = ? FOR UPDATE', 'SELECT id FROM experience WHERE id = $1 FOR UPDATE'), [id], connection);
    if (!existing) throw new HttpError(404, 'Experience record not found.');

    const [profile] = await query(dialectSql('SELECT version FROM next_experience_profiles WHERE experience_id = ? AND owner_id = ? FOR UPDATE', 'SELECT version FROM next_experience_profiles WHERE experience_id = $1 AND owner_id = $2 FOR UPDATE'), [id, owner], connection);
    if (profile && Number(profile.version) !== parsed.version) {
      throw new HttpError(409, 'Experience record changed on another device. Refresh before saving.');
    }

    const keys = Object.keys(baseData);
    await query(
      pg
        ? `UPDATE experience SET ${keys.map((k, i) => `"${k}"=$${i + 1}`).join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=$${keys.length + 1}`
        : `UPDATE experience SET ${keys.map(k => `\`${k}\`=?`).join(',')}, updated_at=UTC_TIMESTAMP() WHERE id=?`,
      [...Object.values(baseData), id],
      connection
    );

    if (profile) {
      await query(dialectSql(`
        UPDATE next_experience_profiles
        SET employment_type=?, responsibilities=?, measurable_achievements=?, certifications=?,
            supporting_references=?, portfolio_visibility=?, preview_notes=?,
            version=version+1, updated_at=UTC_TIMESTAMP()
        WHERE experience_id=? AND owner_id=? AND version=?
      `, `
        UPDATE next_experience_profiles
        SET employment_type=$1, responsibilities=$2::jsonb, measurable_achievements=$3::jsonb, certifications=$4::jsonb,
            supporting_references=$5::jsonb, portfolio_visibility=$6, preview_notes=$7,
            version=version+1, updated_at=CURRENT_TIMESTAMP
        WHERE experience_id=$8 AND owner_id=$9 AND version=$10
      `), [
        parsed.employment_type,
        JSON.stringify(parsed.responsibilities),
        JSON.stringify(parsed.measurable_achievements),
        JSON.stringify(parsed.certifications),
        JSON.stringify(parsed.supporting_references),
        parsed.portfolio_visibility,
        parsed.preview_notes,
        id,
        owner,
        parsed.version
      ], connection);
      return { ok: true, version: parsed.version + 1 };
    }

    await query(dialectSql(`
      INSERT INTO next_experience_profiles (
        experience_id, owner_id, employment_type, responsibilities,
        measurable_achievements, certifications, supporting_references,
        portfolio_visibility, preview_notes, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_experience_profiles (
        experience_id, owner_id, employment_type, responsibilities,
        measurable_achievements, certifications, supporting_references,
        portfolio_visibility, preview_notes, version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `), [
      id,
      owner,
      parsed.employment_type,
      JSON.stringify(parsed.responsibilities),
      JSON.stringify(parsed.measurable_achievements),
      JSON.stringify(parsed.certifications),
      JSON.stringify(parsed.supporting_references),
      parsed.portfolio_visibility,
      parsed.preview_notes
    ], connection);
    return { ok: true, version: 1 };
  });
}

export async function exportExperienceData(owner, format = 'json', run = query) {
  if (!['json', 'csv'].includes(format)) throw new HttpError(422, 'Format must be json or csv.');
  const { data } = await listExperienceWorkspace(owner, new URL('https://example.test/'), run);
  if (format === 'json') {
    return {
      contentType: 'application/json; charset=utf-8',
      filename: 'experience-export.json',
      body: JSON.stringify({ exported_at: new Date().toISOString(), count: data.length, experiences: data }, null, 2)
    };
  }
  const header = ['id', 'title', 'company', 'employment_type', 'location', 'start_date', 'end_date', 'is_current', 'tenure_months', 'portfolio_visibility', 'technologies', 'achievements_count', 'certifications_count'];
  const lines = [header.join(',')];
  for (const row of data) {
    lines.push([
      row.id,
      row.title,
      row.company,
      row.employment_type,
      row.location || '',
      row.start_date || '',
      row.is_current ? 'Present' : (row.end_date || ''),
      row.is_current ? 'yes' : 'no',
      row.tenure_months,
      row.portfolio_visibility,
      row.technologies.join('; '),
      row.measurable_achievements.length,
      row.certifications.length
    ].map(sanitizeCsvCell).join(','));
  }
  return {
    contentType: 'text/csv; charset=utf-8',
    filename: 'experience-export.csv',
    body: lines.join('\r\n') + '\r\n'
  };
}
