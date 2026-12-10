import { sqlDialect } from './auth-sql.mjs';

export function isPg(env = process.env) {
  return sqlDialect(env) === 'postgres';
}

export function dialectSql(mysql, postgres, env = process.env) {
  return isPg(env) ? postgres : mysql;
}

export function insertedId(result, pg = isPg()) {
  if (pg) {
    if (Array.isArray(result)) return String(result[0]?.id ?? '');
    return String(result?.rows?.[0]?.id ?? result?.insertId ?? '');
  }
  return String(result?.insertId ?? '');
}

export function affectedCount(result, pg = isPg()) {
  if (pg) {
    if (Array.isArray(result)) return result.length;
    return Number(result?.rowCount ?? result?.affectedRows ?? 0);
  }
  return Number(result?.affectedRows ?? 0);
}

export function isDuplicateError(error) {
  return error?.code === 'ER_DUP_ENTRY' || error?.errno === 1062 || error?.code === '23505';
}

export function parseUtcMs(value) {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  const s = String(value).trim().replace(/([+-]\d{2})$/, '$1:00');
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s.replace(' ', 'T') : `${s.replace(' ', 'T')}Z`;
  return Date.parse(iso);
}

export function whereBuilder(pg = isPg()) {
  const values = [];
  const clauses = [];

  const next = val => {
    values.push(val);
    return pg ? `$${values.length}` : '?';
  };

  const add = (mysqlExpr, pgExpr, ...args) => {
    const placeholders = args.map(next);
    if (pg) {
      clauses.push(typeof pgExpr === 'function' ? pgExpr(...placeholders) : pgExpr);
    } else {
      clauses.push(mysqlExpr);
    }
  };

  const addRaw = (mysqlExpr, pgExpr = mysqlExpr) => {
    clauses.push(pg ? pgExpr : mysqlExpr);
  };

  const locateAny = (cols, term) => {
    const sub = cols.map(col => {
      const p = next(term);
      return pg
        ? `STRPOS(LOWER(COALESCE((${col})::text, '')), LOWER(${p}::text)) > 0`
        : `LOCATE(${p}, ${col}) > 0`;
    });
    clauses.push(`(${sub.join(' OR ')})`);
  };

  const range = (mysqlCol, pgCol, from, to) => {
    const sub = [];
    if (from) {
      const p = next(pg ? `${from}T00:00:00Z` : `${from} 00:00:00`);
      sub.push(pg ? `${pgCol} >= ${p}::timestamptz` : `${mysqlCol} >= ?`);
    }
    if (to) {
      const p = next(to);
      sub.push(
        pg
          ? `${pgCol} < ((${p}::date)::timestamp AT TIME ZONE 'UTC' + INTERVAL '1 day')`
          : `${mysqlCol} < DATE_ADD(?, INTERVAL 1 DAY)`
      );
    }
    return {
      where: sub.length ? `WHERE ${sub.join(' AND ')}` : '',
      and: sub.length ? ` AND ${sub.join(' AND ')}` : ''
    };
  };

  return {
    values,
    clauses,
    next,
    add,
    addRaw,
    locateAny,
    range,
    where: () => (clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''),
    and: () => (clauses.length ? ` AND ${clauses.join(' AND ')}` : '')
  };
}
