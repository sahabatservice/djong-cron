import { parseCron } from './parser.js';

const WEEKDAY_MAP = Object.freeze({
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
});

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatterCache = new Map();

/**
 * Return a cached Intl.DateTimeFormat for an IANA timezone.
 * Throws RangeError if the timezone is invalid.
 * @param {string} tz
 * @returns {Intl.DateTimeFormat}
 */
function getFormatter(tz) {
  let formatter = formatterCache.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, formatter);
  }
  return formatter;
}

/**
 * Validate an IANA timezone name.
 * @param {string} tz
 */
export function assertValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) {
    throw new RangeError('Timezone must be a non-empty IANA timezone string');
  }
  if (tz === 'UTC') {
    return;
  }
  getFormatter(tz);
}

/**
 * Extract calendar and wall-clock date parts in a given IANA timezone.
 * @param {Date} date
 * @param {string} [tz='UTC']
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number, dayOfWeek: number }}
 */
export function getDatePartsInTimeZone(date, tz = 'UTC') {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError('Expected a valid Date instance');
  }

  if (tz === 'UTC') {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      dayOfWeek: date.getUTCDay(),
    };
  }

  const parts = getFormatter(tz).formatToParts(date);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let dayOfWeek = 0;

  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number.parseInt(part.value, 10);
        break;
      case 'month':
        month = Number.parseInt(part.value, 10);
        break;
      case 'day':
        day = Number.parseInt(part.value, 10);
        break;
      case 'hour': {
        const h = Number.parseInt(part.value, 10);
        hour = h === 24 ? 0 : h;
        break;
      }
      case 'minute':
        minute = Number.parseInt(part.value, 10);
        break;
      case 'second':
        second = Number.parseInt(part.value, 10);
        break;
      case 'weekday':
        dayOfWeek = WEEKDAY_MAP[part.value] ?? 0;
        break;
      default:
        break;
    }
  }

  return { year, month, day, hour, minute, second, dayOfWeek };
}

/**
 * Days in a Gregorian calendar month (month is 1-12).
 * @param {number} year
 * @param {number} month
 * @returns {number}
 */
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Day of week (0=Sun..6=Sat) for a calendar date (year, month 1-12, day 1-31).
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {number}
 */
function calendarDayOfWeek(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Check if a calendar date matches the parsed cron day-of-month and day-of-week rules.
 * Follows standard Vixie cron semantics: when both dom and dow are restricted,
 * either matching satisfies the day constraint.
 * @param {object} parsed
 * @param {number} day
 * @param {number} dayOfWeek
 * @returns {boolean}
 */
function matchesDay(parsed, day, dayOfWeek) {
  const domMatch = parsed.dayOfMonthSet.has(day);
  const dowMatch = parsed.dayOfWeekSet.has(dayOfWeek);

  if (parsed.domWildcard && parsed.dowWildcard) {
    return true;
  }
  if (parsed.domWildcard) {
    return dowMatch;
  }
  if (parsed.dowWildcard) {
    return domMatch;
  }
  return domMatch || dowMatch;
}

/**
 * Find the smallest value in a sorted array that is >= target, or -1 if none.
 * @param {number[]} sorted
 * @param {number} target
 * @returns {number}
 */
function findAtOrAfter(sorted, target) {
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] >= target) {
      return sorted[i];
    }
  }
  return -1;
}

/**
 * Resolve a wall-clock time (year, month, day, hour, minute, second) in `tz`
 * to a UTC epoch millisecond >= `minMs`.
 * Returns null if the wall-clock time does not exist (DST spring-forward gap)
 * or only occurs before `minMs`.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @param {number} second
 * @param {string} tz
 * @param {number} minMs
 * @returns {number | null}
 */
function resolveZonedWallTime(year, month, day, hour, minute, second, tz, minMs) {
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (tz === 'UTC') {
    return targetUtc >= minMs ? targetUtc : null;
  }

  const probe = getDatePartsInTimeZone(new Date(targetUtc), tz);
  const probeAsUtc = Date.UTC(
    probe.year,
    probe.month - 1,
    probe.day,
    probe.hour,
    probe.minute,
    probe.second
  );
  const offset1 = probeAsUtc - targetUtc;
  const candidate1 = targetUtc - offset1;

  const checkParts = (ms) => {
    const p = getDatePartsInTimeZone(new Date(ms), tz);
    return (
      p.year === year &&
      p.month === month &&
      p.day === day &&
      p.hour === hour &&
      p.minute === minute &&
      p.second === second
    );
  };

  // Refine once in case the initial probe crossed a DST boundary.
  const p1 = getDatePartsInTimeZone(new Date(candidate1), tz);
  const p1AsUtc = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, p1.second);
  const candidate2 = candidate1 - (p1AsUtc - targetUtc);

  // Collect distinct valid UTC instants for this wall-clock time (handles DST fall-back).
  const validCandidates = [];
  const rawCandidates = [
    candidate1 - 3600_000,
    candidate1,
    candidate2,
    candidate1 + 3600_000,
  ];
  const seen = new Set();

  for (const ms of rawCandidates) {
    if (seen.has(ms)) continue;
    seen.add(ms);
    if (checkParts(ms)) {
      validCandidates.push(ms);
    }
  }

  validCandidates.sort((a, b) => a - b);
  for (const ms of validCandidates) {
    if (ms >= minMs) {
      return ms;
    }
  }

  return null;
}

/**
 * Normalize an expression or already-parsed cron object.
 * @param {string | object} exprOrParsed
 * @returns {object}
 */
function ensureParsed(exprOrParsed) {
  if (typeof exprOrParsed === 'string') {
    return parseCron(exprOrParsed);
  }
  if (exprOrParsed && typeof exprOrParsed === 'object' && exprOrParsed.minuteSet instanceof Set) {
    return exprOrParsed;
  }
  throw new TypeError('Expected a cron expression string or parsed cron object');
}

/**
 * Test whether a Date matches a cron expression in the specified IANA timezone.
 * @param {string | object} exprOrParsed
 * @param {Date | number | string} [date=new Date()]
 * @param {{ tz?: string }} [options={}]
 * @returns {boolean}
 */
export function matches(exprOrParsed, date = new Date(), options = {}) {
  const parsed = ensureParsed(exprOrParsed);
  const tz = options.tz ?? 'UTC';
  assertValidTimeZone(tz);

  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    throw new TypeError('Invalid date provided to matches()');
  }

  const parts = getDatePartsInTimeZone(d, tz);
  return (
    parsed.secondSet.has(parts.second) &&
    parsed.minuteSet.has(parts.minute) &&
    parsed.hourSet.has(parts.hour) &&
    parsed.monthSet.has(parts.month) &&
    matchesDay(parsed, parts.day, parts.dayOfWeek)
  );
}

/**
 * Compute the next matching Date strictly after `from` in the specified IANA timezone.
 * Returns null if no match exists within 28 years (e.g. impossible date such as Feb 31).
 * @param {string | object} exprOrParsed
 * @param {{ tz?: string, from?: Date | number | string }} [options={}]
 * @returns {Date | null}
 */
export function nextRun(exprOrParsed, options = {}) {
  const parsed = ensureParsed(exprOrParsed);
  const tz = options.tz ?? 'UTC';
  assertValidTimeZone(tz);

  const fromDate =
    options.from === undefined
      ? new Date()
      : options.from instanceof Date
        ? options.from
        : new Date(options.from);

  if (Number.isNaN(fromDate.getTime())) {
    throw new TypeError('Invalid "from" date provided to nextRun()');
  }

  // Strictly after `from`, aligned to the next whole second.
  const minMs = Math.floor(fromDate.getTime() / 1000) * 1000 + 1000;
  const startParts = getDatePartsInTimeZone(new Date(minMs), tz);

  let year = startParts.year;
  let month = startParts.month;
  let day = startParts.day;
  let hour = startParts.hour;
  let minute = startParts.minute;
  let second = startParts.second;

  const maxYear = year + 28;
  const maxIterations = 500_000;

  for (let iter = 0; iter < maxIterations; iter++) {
    if (year > maxYear) {
      return null;
    }

    // 1. Month
    if (!parsed.monthSet.has(month)) {
      const nextM = findAtOrAfter(parsed.months, month + 1);
      if (nextM !== -1) {
        month = nextM;
      } else {
        year += 1;
        month = parsed.months[0];
      }
      day = 1;
      hour = 0;
      minute = 0;
      second = 0;
      continue;
    }

    // 2. Day bounds for current month
    const maxDay = daysInMonth(year, month);
    if (day > maxDay) {
      month += 1;
      if (month > 12) {
        year += 1;
        month = 1;
      }
      day = 1;
      hour = 0;
      minute = 0;
      second = 0;
      continue;
    }

    // 3. Day of month / day of week
    const dow = calendarDayOfWeek(year, month, day);
    if (!matchesDay(parsed, day, dow)) {
      day += 1;
      hour = 0;
      minute = 0;
      second = 0;
      continue;
    }

    // 4. Hour
    if (!parsed.hourSet.has(hour)) {
      const nextH = findAtOrAfter(parsed.hours, hour + 1);
      if (nextH !== -1) {
        hour = nextH;
        minute = 0;
        second = 0;
      } else {
        day += 1;
        hour = 0;
        minute = 0;
        second = 0;
      }
      continue;
    }

    // 5. Minute
    if (!parsed.minuteSet.has(minute)) {
      const nextMin = findAtOrAfter(parsed.minutes, minute + 1);
      if (nextMin !== -1) {
        minute = nextMin;
        second = 0;
      } else {
        hour += 1;
        minute = 0;
        second = 0;
        if (hour > 23) {
          day += 1;
          hour = 0;
        }
      }
      continue;
    }

    // 6. Second
    if (!parsed.secondSet.has(second)) {
      const nextSec = findAtOrAfter(parsed.seconds, second + 1);
      if (nextSec !== -1) {
        second = nextSec;
      } else {
        minute += 1;
        second = 0;
        if (minute > 59) {
          hour += 1;
          minute = 0;
          if (hour > 23) {
            day += 1;
            hour = 0;
          }
        }
      }
      continue;
    }

    // 7. Convert wall-clock time to UTC in target timezone
    const utcMs = resolveZonedWallTime(year, month, day, hour, minute, second, tz, minMs);
    if (utcMs !== null) {
      return new Date(utcMs);
    }

    // Non-existent DST spring-forward time or before minMs: advance by 1 second
    second += 1;
    if (second > 59) {
      minute += 1;
      second = 0;
      if (minute > 59) {
        hour += 1;
        minute = 0;
        if (hour > 23) {
          day += 1;
          hour = 0;
        }
      }
    }
  }

  return null;
}

/**
 * Compute the next `count` matching Dates strictly after `from` in `tz`.
 * @param {string | object} exprOrParsed
 * @param {number} [count=5]
 * @param {{ tz?: string, from?: Date | number | string }} [options={}]
 * @returns {Date[]}
 */
export function nextRuns(exprOrParsed, count = 5, options = {}) {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('count must be a non-negative integer');
  }

  const parsed = ensureParsed(exprOrParsed);
  const tz = options.tz ?? 'UTC';
  assertValidTimeZone(tz);

  const results = [];
  let cursor = options.from ?? new Date();

  for (let i = 0; i < count; i++) {
    const next = nextRun(parsed, { tz, from: cursor });
    if (!next) {
      break;
    }
    results.push(next);
    cursor = next;
  }

  return results;
}
