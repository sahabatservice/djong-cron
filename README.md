# @djong/cron

[![npm](https://img.shields.io/npm/v/%40djong%2Fcron?style=flat-square&color=CB3837)](https://www.npmjs.com/package/@djong/cron)

[Bahasa Indonesia](./README.id.md)

Zero-dependency, timezone-aware cron expression parser, explainer, and job scheduler for Node.js (`>=22.0.0`). Uses only built-in `Intl.DateTimeFormat` for IANA timezone calculations.

## Features

- Zero runtime and development dependencies.
- 5-field (`min hour dom month dow`) and 6-field (`sec min hour dom month dow`) cron expressions.
- Wildcards (`*`), ranges (`1-5`), steps (`*/15`, `10-50/5`), lists (`1,15,30`), named months (`JAN`-`DEC`), named weekdays (`SUN`-`SAT`, with `0` and `7` both representing Sunday), and macros (`@yearly`, `@annually`, `@monthly`, `@weekly`, `@daily`, `@midnight`, `@hourly`).
- Strict syntax validation with descriptive error messages.
- IANA timezone calculations (`UTC`, `Asia/Jakarta`, `America/New_York`, etc.) including Daylight Saving Time transitions via native `Intl.DateTimeFormat`.
- Human-readable schedule descriptions in English (`en`) and Bahasa Indonesia (`id`).
- Production-ready `CronScheduler` with named jobs, overlap protection, jitter, retries with exponential backoff, concurrency limiting, pause/resume, manual trigger, graceful shutdown, and metrics.
- Full TypeScript type definitions included.

## Installation

Install from [npm](https://www.npmjs.com/package/@djong/cron):

```bash
npm install @djong/cron
```

## Quick Start

```js
import {
  parseCron,
  validateCron,
  nextRun,
  nextRuns,
  matches,
  describeCron,
  CronScheduler,
} from '@djong/cron';

// Validate and parse
const check = validateCron('0 9 * * MON-FRI');
console.log(check.valid); // true

// Calculate next runs in an IANA timezone
const next = nextRun('0 9 * * MON-FRI', { tz: 'Asia/Jakarta' });
const upcoming = nextRuns('*/15 * * * *', 3, { tz: 'UTC' });

// Check if a Date matches a schedule
const isMatch = matches('0 9 * * *', next, { tz: 'Asia/Jakarta' });

// Describe in English or Bahasa Indonesia
console.log(describeCron('0 9 * * 1-5', { locale: 'en' }));
// "At 09:00, Monday through Friday"

console.log(describeCron('0 9 * * 1-5', { locale: 'id' }));
// "Pukul 09:00, Senin sampai Jumat"
```

## Scheduler Usage

```js
import { CronScheduler } from '@djong/cron';

const scheduler = new CronScheduler({
  tz: 'Asia/Jakarta',
  concurrency: 2,
  onError(err, ctx) {
    console.error(`Job ${ctx.name} failed on attempt ${ctx.attempt}:`, err);
  },
});

scheduler.schedule(
  'daily-report',
  '0 8 * * MON-FRI',
  async (ctx) => {
    console.log(`Running ${ctx.name} (attempt ${ctx.attempt})`);
  },
  {
    allowOverlap: false,
    jitterMs: 500,
    retries: 3,
    retryDelayMs: 1000,
  }
);

// Control and observability
scheduler.pause('daily-report');
scheduler.resume('daily-report');
await scheduler.triggerNow('daily-report');

console.log(scheduler.metrics('daily-report'));
console.log(scheduler.metrics());

// Graceful shutdown (waits for in-flight jobs)
await scheduler.stop();
```

## API Reference

### `parseCron(expression)`

Parses a 5-field, 6-field, or macro cron expression into a structured object containing sorted arrays and lookup sets for each field. Throws on invalid syntax.

### `validateCron(expression)`

Returns `{ valid: true, parsed }` or `{ valid: false, error }` without throwing.

### `nextRun(exprOrParsed, { tz = 'UTC', from = new Date() })`

Returns the next `Date` strictly after `from` matching the expression in the given IANA timezone, or `null` if no valid date exists within 28 years.

### `nextRuns(exprOrParsed, count = 5, { tz = 'UTC', from = new Date() })`

Returns an array of up to `count` upcoming `Date` instances.

### `matches(exprOrParsed, date = new Date(), { tz = 'UTC' })`

Returns `true` if `date` matches the cron expression in the specified IANA timezone.

### `describeCron(expression, { locale = 'en' })`

Returns a human-readable string describing the cron schedule. Supported locales: `'en'`, `'id'`.

### `CronScheduler`

Constructor options:
- `tz` (`string`, default `'UTC'`): Default IANA timezone for jobs.
- `concurrency` (`number`, default `Infinity`): Maximum number of concurrently executing jobs.
- `autoStart` (`boolean`, default `true`): Whether scheduled jobs arm timers immediately.
- `onError` (`function`): Optional error hook invoked when a job exhausts its retries.

Job options for `schedule(name, expression, handler, options)`:
- `tz` (`string`): Per-job IANA timezone override.
- `allowOverlap` (`boolean`, default `false`): Allow concurrent executions of the same job.
- `jitterMs` (`number`, default `0`): Maximum random delay in milliseconds before firing.
- `retries` (`number`, default `0`): Retry count on failure.
- `retryDelayMs` (`number`, default `1000`): Base delay in milliseconds for exponential backoff (`retryDelayMs * 2^(attempt - 1)`).
- `paused` (`boolean`, default `false`): Register the job in a paused state.

Methods:
- `schedule(name, expression, handler, options)`
- `remove(name)`
- `pause(name)` / `resume(name)`
- `triggerNow(name)`
- `start()` / `stop({ timeoutMs })`
- `list()`
- `metrics(name?)`

## Testing

```bash
npm test
```

## License

MIT
