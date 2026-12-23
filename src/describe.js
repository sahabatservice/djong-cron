import { parseCron } from './parser.js';

const LOCALES = Object.freeze({
  en: {
    days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    months: [
      '',
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ],
    everySecond: 'Every second',
    everyNSeconds: (n) => `Every ${n} seconds`,
    everyMinute: 'Every minute',
    everyNMinutes: (n) => `Every ${n} minutes`,
    everyHour: 'Every hour',
    everyNHours: (n) => `Every ${n} hours`,
    everyDayAt: (t) => `Every day at ${t}`,
    atTime: (t) => `At ${t}`,
    atSecond: (s) => `at second ${s}`,
    atMinute: (m) => `at minute ${m}`,
    pastHour: (h) => `past hour ${h}`,
    onDom: (d) => `on day ${d} of the month`,
    onDow: (d) => `${d}`,
    inMonth: (m) => `in ${m}`,
    through: (a, b) => `${a} through ${b}`,
    and: 'and',
  },
  id: {
    days: ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'],
    months: [
      '',
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ],
    everySecond: 'Setiap detik',
    everyNSeconds: (n) => `Setiap ${n} detik`,
    everyMinute: 'Setiap menit',
    everyNMinutes: (n) => `Setiap ${n} menit`,
    everyHour: 'Setiap jam',
    everyNHours: (n) => `Setiap ${n} jam`,
    everyDayAt: (t) => `Setiap hari pukul ${t}`,
    atTime: (t) => `Pukul ${t}`,
    atSecond: (s) => `pada detik ke-${s}`,
    atMinute: (m) => `pada menit ke-${m}`,
    pastHour: (h) => `pada jam ${h}`,
    onDom: (d) => `pada tanggal ${d} setiap bulan`,
    onDow: (d) => `${d}`,
    inMonth: (m) => `pada bulan ${m}`,
    through: (a, b) => `${a} sampai ${b}`,
    and: 'dan',
  },
});

/**
 * Format a number as a two-digit zero-padded string.
 * @param {number} n
 * @returns {string}
 */
function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Join a list of strings into a natural-language list using the locale's conjunction.
 * @param {string[]} items
 * @param {string} andWord
 * @returns {string}
 */
function joinList(items, andWord) {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} ${andWord} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${andWord} ${items[items.length - 1]}`;
}

/**
 * Check whether an array of at least three sorted integers forms a contiguous sequence.
 * @param {number[]} values
 * @returns {boolean}
 */
function isContiguous(values) {
  if (values.length < 3) return false;
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== values[i - 1] + 1) return false;
  }
  return true;
}

/**
 * Extract the integer step from a wildcard step expression (e.g. `*\/5`), or return null.
 * @param {string} raw
 * @returns {number | null}
 */
function extractStep(raw) {
  const match = /^\*\/(\d+)$/.exec(raw);
  return match ? Number.parseInt(match[1], 10) : null;
}

/**
 * Format numeric cron values as a range or conjunction list using localized display names.
 * @param {number[]} values
 * @param {string[]} names
 * @param {typeof LOCALES[keyof typeof LOCALES]} strings
 * @returns {string}
 */
function formatNamedValues(values, names, strings) {
  if (isContiguous(values)) {
    return strings.through(names[values[0]], names[values[values.length - 1]]);
  }
  return joinList(
    values.map((v) => names[v]),
    strings.and
  );
}

/**
 * Format numeric cron values as a range or conjunction list.
 * @param {number[]} values
 * @param {typeof LOCALES[keyof typeof LOCALES]} strings
 * @returns {string}
 */
function formatNumericValues(values, strings) {
  if (isContiguous(values)) {
    return strings.through(String(values[0]), String(values[values.length - 1]));
  }
  return joinList(values.map(String), strings.and);
}

/**
 * Generate a human-readable description of a cron expression.
 * Supports English (`'en'`) and Bahasa Indonesia (`'id'`).
 * @param {string} expression
 * @param {{ locale?: 'en' | 'id' }} [options={}]
 * @returns {string}
 */
export function describeCron(expression, options = {}) {
  const locale = options.locale ?? 'en';
  if (!Object.prototype.hasOwnProperty.call(LOCALES, locale)) {
    throw new RangeError(`Unsupported locale "${locale}": expected "en" or "id"`);
  }

  const parsed = parseCron(expression);
  const s = LOCALES[locale];
  const { rawFields, hasSeconds } = parsed;

  const isAllDates =
    rawFields.dayOfMonth === '*' &&
    rawFields.month === '*' &&
    rawFields.dayOfWeek === '*';

  // Time clause
  const timeParts = [];
  const secStep = extractStep(rawFields.second);
  const minStep = extractStep(rawFields.minute);
  const hourStep = extractStep(rawFields.hour);

  const singleHour = parsed.hours.length === 1;
  const singleMinute = parsed.minutes.length === 1;
  const singleSecond = parsed.seconds.length === 1;

  if (
    hasSeconds &&
    rawFields.second === '*' &&
    rawFields.minute === '*' &&
    rawFields.hour === '*'
  ) {
    timeParts.push(s.everySecond);
  } else if (
    hasSeconds &&
    secStep !== null &&
    rawFields.minute === '*' &&
    rawFields.hour === '*'
  ) {
    timeParts.push(secStep === 1 ? s.everySecond : s.everyNSeconds(secStep));
  } else if (
    (!hasSeconds || (singleSecond && parsed.seconds[0] === 0)) &&
    rawFields.minute === '*' &&
    rawFields.hour === '*'
  ) {
    timeParts.push(s.everyMinute);
  } else if (
    (!hasSeconds || (singleSecond && parsed.seconds[0] === 0)) &&
    minStep !== null &&
    rawFields.hour === '*'
  ) {
    timeParts.push(minStep === 1 ? s.everyMinute : s.everyNMinutes(minStep));
  } else if (
    (!hasSeconds || (singleSecond && parsed.seconds[0] === 0)) &&
    singleMinute &&
    parsed.minutes[0] === 0 &&
    rawFields.hour === '*'
  ) {
    timeParts.push(s.everyHour);
  } else if (
    (!hasSeconds || (singleSecond && parsed.seconds[0] === 0)) &&
    singleMinute &&
    parsed.minutes[0] === 0 &&
    hourStep !== null
  ) {
    timeParts.push(hourStep === 1 ? s.everyHour : s.everyNHours(hourStep));
  } else if (singleHour && singleMinute && singleSecond) {
    const formattedTime = hasSeconds
      ? `${pad2(parsed.hours[0])}:${pad2(parsed.minutes[0])}:${pad2(parsed.seconds[0])}`
      : `${pad2(parsed.hours[0])}:${pad2(parsed.minutes[0])}`;
    timeParts.push(isAllDates ? s.everyDayAt(formattedTime) : s.atTime(formattedTime));
  } else {
    if (hasSeconds && rawFields.second !== '*') {
      if (secStep !== null) {
        timeParts.push(s.everyNSeconds(secStep));
      } else {
        timeParts.push(s.atSecond(formatNumericValues(parsed.seconds, s)));
      }
    } else if (hasSeconds && rawFields.second === '*') {
      timeParts.push(s.everySecond);
    }

    if (rawFields.minute === '*') {
      if (!hasSeconds) {
        timeParts.push(s.everyMinute);
      }
    } else if (minStep !== null) {
      timeParts.push(s.everyNMinutes(minStep));
    } else {
      timeParts.push(s.atMinute(formatNumericValues(parsed.minutes, s)));
    }

    if (rawFields.hour !== '*') {
      if (hourStep !== null) {
        timeParts.push(s.everyNHours(hourStep));
      } else {
        timeParts.push(s.pastHour(formatNumericValues(parsed.hours, s)));
      }
    }
  }

  // Date clauses
  const dateParts = [];
  if (rawFields.dayOfMonth !== '*') {
    dateParts.push(s.onDom(formatNumericValues(parsed.daysOfMonth, s)));
  }
  if (rawFields.dayOfWeek !== '*') {
    dateParts.push(s.onDow(formatNamedValues(parsed.daysOfWeek, s.days, s)));
  }
  if (rawFields.month !== '*') {
    dateParts.push(s.inMonth(formatNamedValues(parsed.months, s.months, s)));
  }

  const combined = [...timeParts, ...dateParts].join(', ');
  return combined.charAt(0).toUpperCase() + combined.slice(1);
}
