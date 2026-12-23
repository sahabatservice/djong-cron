const MACROS = Object.freeze({
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
});

const MONTH_NAMES = Object.freeze({
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
});

const DOW_NAMES = Object.freeze({
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
});

const FIELD_SPECS = Object.freeze({
  second: { min: 0, max: 59, names: null, normalize: null },
  minute: { min: 0, max: 59, names: null, normalize: null },
  hour: { min: 0, max: 23, names: null, normalize: null },
  dayOfMonth: { min: 1, max: 31, names: null, normalize: null },
  month: { min: 1, max: 12, names: MONTH_NAMES, normalize: null },
  dayOfWeek: { min: 0, max: 7, names: DOW_NAMES, normalize: (v) => (v === 7 ? 0 : v) },
});

/**
 * Parse a single numeric or named value within a field spec.
 * @param {string} token
 * @param {string} fieldName
 * @param {typeof FIELD_SPECS[keyof typeof FIELD_SPECS]} spec
 * @returns {number}
 */
function parseValue(token, fieldName, spec) {
  if (!token) {
    throw new Error(`Invalid ${fieldName} field: empty value`);
  }

  const upper = token.toUpperCase();
  if (spec.names && Object.prototype.hasOwnProperty.call(spec.names, upper)) {
    return spec.names[upper];
  }

  if (!/^\d+$/.test(token)) {
    throw new Error(`Invalid ${fieldName} value "${token}"`);
  }

  const num = Number.parseInt(token, 10);
  if (num < spec.min || num > spec.max) {
    throw new Error(
      `Invalid ${fieldName} value "${token}": expected ${spec.min}-${spec.max}`
    );
  }

  return num;
}

/**
 * Parse a single cron field into a sorted array of unique integers.
 * @param {string} raw
 * @param {keyof typeof FIELD_SPECS} fieldName
 * @returns {number[]}
 */
function parseField(raw, fieldName) {
  const spec = FIELD_SPECS[fieldName];
  if (!raw || typeof raw !== 'string') {
    throw new Error(`Invalid ${fieldName} field: empty`);
  }

  const values = new Set();
  const segments = raw.split(',');

  for (const segment of segments) {
    if (!segment) {
      throw new Error(`Invalid ${fieldName} field "${raw}": empty list entry`);
    }

    const slashParts = segment.split('/');
    if (slashParts.length > 2) {
      throw new Error(`Invalid ${fieldName} field "${segment}": multiple step separators`);
    }

    const [rangePart, stepPart] = slashParts;
    let step = 1;

    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) {
        throw new Error(`Invalid ${fieldName} step "${stepPart}" in "${segment}"`);
      }
      step = Number.parseInt(stepPart, 10);
      if (step <= 0) {
        throw new Error(`Invalid ${fieldName} step "${stepPart}": step must be >= 1`);
      }
    }

    let start;
    let end;

    if (rangePart === '*') {
      start = spec.min;
      end = fieldName === 'dayOfWeek' ? 6 : spec.max;
    } else if (rangePart.includes('-')) {
      const dashParts = rangePart.split('-');
      if (dashParts.length !== 2) {
        throw new Error(`Invalid ${fieldName} range "${rangePart}"`);
      }
      start = parseValue(dashParts[0], fieldName, spec);
      end = parseValue(dashParts[1], fieldName, spec);
      if (start > end) {
        throw new Error(
          `Invalid ${fieldName} range "${rangePart}": start (${start}) > end (${end})`
        );
      }
    } else {
      start = parseValue(rangePart, fieldName, spec);
      end = stepPart !== undefined ? (fieldName === 'dayOfWeek' ? 6 : spec.max) : start;
    }

    for (let v = start; v <= end; v += step) {
      const normalized = spec.normalize ? spec.normalize(v) : v;
      values.add(normalized);
    }
  }

  return Array.from(values).sort((a, b) => a - b);
}

/**
 * Parse a 5-field or 6-field cron expression (or standard macro).
 * @param {string} expression
 * @returns {object}
 */
export function parseCron(expression) {
  if (typeof expression !== 'string') {
    throw new TypeError('Cron expression must be a string');
  }

  const trimmed = expression.trim();
  if (!trimmed) {
    throw new Error('Cron expression cannot be empty');
  }

  let expanded = trimmed;
  if (trimmed.startsWith('@')) {
    const macroKey = trimmed.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(MACROS, macroKey)) {
      throw new Error(`Unknown cron macro "${trimmed}"`);
    }
    expanded = MACROS[macroKey];
  }

  const parts = expanded.split(/\s+/);
  if (parts.length !== 5 && parts.length !== 6) {
    throw new Error(
      `Invalid cron expression "${expression}": expected 5 or 6 fields, got ${parts.length}`
    );
  }

  const hasSeconds = parts.length === 6;
  const rawFields = hasSeconds
    ? {
        second: parts[0],
        minute: parts[1],
        hour: parts[2],
        dayOfMonth: parts[3],
        month: parts[4],
        dayOfWeek: parts[5],
      }
    : {
        second: '0',
        minute: parts[0],
        hour: parts[1],
        dayOfMonth: parts[2],
        month: parts[3],
        dayOfWeek: parts[4],
      };

  const seconds = parseField(rawFields.second, 'second');
  const minutes = parseField(rawFields.minute, 'minute');
  const hours = parseField(rawFields.hour, 'hour');
  const daysOfMonth = parseField(rawFields.dayOfMonth, 'dayOfMonth');
  const months = parseField(rawFields.month, 'month');
  const daysOfWeek = parseField(rawFields.dayOfWeek, 'dayOfWeek');

  return {
    expression: trimmed,
    normalized: expanded,
    hasSeconds,
    seconds,
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    secondSet: new Set(seconds),
    minuteSet: new Set(minutes),
    hourSet: new Set(hours),
    dayOfMonthSet: new Set(daysOfMonth),
    monthSet: new Set(months),
    dayOfWeekSet: new Set(daysOfWeek),
    domWildcard: rawFields.dayOfMonth === '*',
    dowWildcard: rawFields.dayOfWeek === '*',
    rawFields,
  };
}

/**
 * Validate a cron expression without throwing.
 * @param {string} expression
 * @returns {{ valid: true, parsed: object } | { valid: false, error: string }}
 */
export function validateCron(expression) {
  try {
    const parsed = parseCron(expression);
    return { valid: true, parsed };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export { MACROS, MONTH_NAMES, DOW_NAMES };
