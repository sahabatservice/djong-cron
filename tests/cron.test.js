import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCron,
  validateCron,
  nextRun,
  nextRuns,
  matches,
  describeCron,
  CronScheduler,
} from '../src/index.js';

describe('parseCron and validateCron', () => {
  it('parses standard 5-field cron expressions', () => {
    const parsed = parseCron('*/15 9-17 1,15 * 1-5');
    assert.equal(parsed.hasSeconds, false);
    assert.deepEqual(parsed.seconds, [0]);
    assert.deepEqual(parsed.minutes, [0, 15, 30, 45]);
    assert.deepEqual(parsed.hours, [9, 10, 11, 12, 13, 14, 15, 16, 17]);
    assert.deepEqual(parsed.daysOfMonth, [1, 15]);
    assert.deepEqual(parsed.months, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.deepEqual(parsed.daysOfWeek, [1, 2, 3, 4, 5]);
  });

  it('parses 6-field cron expressions with seconds', () => {
    const parsed = parseCron('10-50/10 0 12 * * *');
    assert.equal(parsed.hasSeconds, true);
    assert.deepEqual(parsed.seconds, [10, 20, 30, 40, 50]);
    assert.deepEqual(parsed.minutes, [0]);
    assert.deepEqual(parsed.hours, [12]);
  });

  it('supports named months and weekdays including 0 and 7 as Sunday', () => {
    const parsed = parseCron('0 8 * JAN,JUN-AUG MON-FRI');
    assert.deepEqual(parsed.months, [1, 6, 7, 8]);
    assert.deepEqual(parsed.daysOfWeek, [1, 2, 3, 4, 5]);

    const sun0 = parseCron('0 0 * * 0');
    const sun7 = parseCron('0 0 * * 7');
    const sunNamed = parseCron('0 0 * * sun');
    assert.deepEqual(sun0.daysOfWeek, [0]);
    assert.deepEqual(sun7.daysOfWeek, [0]);
    assert.deepEqual(sunNamed.daysOfWeek, [0]);

    const friToSun = parseCron('0 0 * * 5-7');
    assert.deepEqual(friToSun.daysOfWeek, [0, 5, 6]);
  });

  it('expands all standard macros', () => {
    assert.equal(parseCron('@yearly').normalized, '0 0 1 1 *');
    assert.equal(parseCron('@annually').normalized, '0 0 1 1 *');
    assert.equal(parseCron('@monthly').normalized, '0 0 1 * *');
    assert.equal(parseCron('@weekly').normalized, '0 0 * * 0');
    assert.equal(parseCron('@daily').normalized, '0 0 * * *');
    assert.equal(parseCron('@midnight').normalized, '0 0 * * *');
    assert.equal(parseCron('@hourly').normalized, '0 * * * *');
  });

  it('rejects invalid syntax with clear error messages', () => {
    const invalidExprs = [
      '',
      '   ',
      '* * * *',
      '* * * * * * *',
      '60 * * * *',
      '* 24 * * *',
      '* * 0 * *',
      '* * 32 * *',
      '* * * 13 *',
      '* * * * 8',
      '*/0 * * * *',
      '10-5 * * * *',
      '1,,2 * * * *',
      '1/2/3 * * * *',
      '@unknown',
      '0 0 * FOO *',
      '0 0 * * BAR',
    ];

    for (const expr of invalidExprs) {
      const res = validateCron(expr);
      assert.equal(res.valid, false, `Expected "${expr}" to be invalid`);
      assert.ok(res.error.length > 0);
    }

    assert.equal(validateCron('*/5 * * * *').valid, true);
  });
});

describe('timezone-aware nextRun, nextRuns, and matches', () => {
  it('computes nextRun accurately in UTC', () => {
    const from = new Date('2026-01-15T10:07:30.000Z');
    const next = nextRun('*/15 * * * *', { tz: 'UTC', from });
    assert.equal(next.toISOString(), '2026-01-15T10:15:00.000Z');
    assert.equal(matches('*/15 * * * *', next, { tz: 'UTC' }), true);
    assert.equal(matches('*/15 * * * *', from, { tz: 'UTC' }), false);
  });

  it('computes nextRun accurately in Asia/Jakarta (UTC+7)', () => {
    // 2026-01-15T01:30:00Z is 08:30:00 WIB (Asia/Jakarta)
    const from = new Date('2026-01-15T01:30:00.000Z');
    // 09:00 WIB should be 02:00:00Z
    const next = nextRun('0 9 * * *', { tz: 'Asia/Jakarta', from });
    assert.equal(next.toISOString(), '2026-01-15T02:00:00.000Z');
    assert.equal(matches('0 9 * * *', next, { tz: 'Asia/Jakarta' }), true);
    assert.equal(matches('0 9 * * *', next, { tz: 'UTC' }), false);
  });

  it('handles America/New_York DST spring-forward and standard/daylight offsets', () => {
    // In 2026, US DST starts Sunday, March 8 at 02:00 EST -> jumps to 03:00 EDT.
    // 2026-03-08T06:30:00Z is 01:30 EST.
    const beforeSpring = new Date('2026-03-08T06:30:00.000Z');
    // 02:30 does not exist on March 8, so next run at 02:30 should be March 9 at 02:30 EDT (06:30Z).
    const nextNonExistent = nextRun('30 2 * * *', {
      tz: 'America/New_York',
      from: beforeSpring,
    });
    assert.equal(nextNonExistent.toISOString(), '2026-03-09T06:30:00.000Z');

    // 09:00 on March 8 is 09:00 EDT = 13:00:00Z (UTC-4)
    const morningDst = nextRun('0 9 * * *', {
      tz: 'America/New_York',
      from: beforeSpring,
    });
    assert.equal(morningDst.toISOString(), '2026-03-08T13:00:00.000Z');
  });

  it('computes multiple upcoming runs with nextRuns', () => {
    const from = new Date('2026-01-01T00:00:00.000Z');
    const runs = nextRuns('0 */6 * * *', 4, { tz: 'UTC', from });
    assert.deepEqual(
      runs.map((d) => d.toISOString()),
      [
        '2026-01-01T06:00:00.000Z',
        '2026-01-01T12:00:00.000Z',
        '2026-01-01T18:00:00.000Z',
        '2026-01-02T00:00:00.000Z',
      ]
    );
  });

  it('handles 6-field second-level schedules', () => {
    const from = new Date('2026-01-01T00:00:00.000Z');
    const runs = nextRuns('*/10 * * * * *', 3, { tz: 'UTC', from });
    assert.deepEqual(
      runs.map((d) => d.toISOString()),
      [
        '2026-01-01T00:00:10.000Z',
        '2026-01-01T00:00:20.000Z',
        '2026-01-01T00:00:30.000Z',
      ]
    );
  });

  it('returns null for impossible calendar dates like Feb 31', () => {
    const from = new Date('2026-01-01T00:00:00.000Z');
    assert.equal(nextRun('0 0 31 2 *', { tz: 'UTC', from }), null);
  });

  it('rejects invalid IANA timezones', () => {
    assert.throws(() => nextRun('* * * * *', { tz: 'Invalid/Zone' }), RangeError);
  });
});

describe('describeCron (EN & ID)', () => {
  it('describes common expressions in English', () => {
    assert.equal(describeCron('* * * * *', { locale: 'en' }), 'Every minute');
    assert.equal(describeCron('*/5 * * * *', { locale: 'en' }), 'Every 5 minutes');
    assert.equal(describeCron('@daily', { locale: 'en' }), 'Every day at 00:00');
    assert.equal(
      describeCron('0 9 * * 1-5', { locale: 'en' }),
      'At 09:00, Monday through Friday'
    );
    assert.equal(
      describeCron('@monthly', { locale: 'en' }),
      'At 00:00, on day 1 of the month'
    );
    assert.equal(describeCron('*/10 * * * * *', { locale: 'en' }), 'Every 10 seconds');
  });

  it('describes common expressions in Bahasa Indonesia', () => {
    assert.equal(describeCron('* * * * *', { locale: 'id' }), 'Setiap menit');
    assert.equal(describeCron('*/5 * * * *', { locale: 'id' }), 'Setiap 5 menit');
    assert.equal(describeCron('@daily', { locale: 'id' }), 'Setiap hari pukul 00:00');
    assert.equal(
      describeCron('0 9 * * 1-5', { locale: 'id' }),
      'Pukul 09:00, Senin sampai Jumat'
    );
    assert.equal(
      describeCron('@monthly', { locale: 'id' }),
      'Pukul 00:00, pada tanggal 1 setiap bulan'
    );
    assert.equal(describeCron('*/10 * * * * *', { locale: 'id' }), 'Setiap 10 detik');
  });

  it('throws RangeError for unsupported locales', () => {
    assert.throws(() => describeCron('* * * * *', { locale: 'fr' }), RangeError);
  });
});

describe('CronScheduler', () => {
  it('executes scheduled jobs and records metrics', async () => {
    const scheduler = new CronScheduler({ tz: 'UTC' });
    let count = 0;

    scheduler.schedule('tick', '* * * * * *', () => {
      count += 1;
    });

    await new Promise((r) => setTimeout(r, 1250));
    await scheduler.stop();

    assert.ok(count >= 1, `Expected at least 1 run, got ${count}`);
    const jobMetrics = scheduler.metrics('tick');
    assert.equal(jobMetrics.runs, count);
    assert.equal(jobMetrics.failures, 0);
    assert.equal(jobMetrics.skippedOverlaps, 0);
    assert.equal(typeof jobMetrics.lastDurationMs, 'number');
    assert.equal(jobMetrics.nextRun, null);
  });

  it('prevents overlapping executions when allowOverlap is false (default)', async () => {
    const scheduler = new CronScheduler({ autoStart: false });
    let releaseFirst;
    const firstRunning = new Promise((r) => {
      releaseFirst = r;
    });
    let executions = 0;

    scheduler.schedule('slow', '@daily', async () => {
      executions += 1;
      await firstRunning;
    });

    const p1 = scheduler.triggerNow('slow');
    // Second trigger while first is still running should be skipped
    await scheduler.triggerNow('slow');

    releaseFirst();
    await p1;

    const m = scheduler.metrics('slow');
    assert.equal(executions, 1);
    assert.equal(m.runs, 1);
    assert.equal(m.skippedOverlaps, 1);
    await scheduler.stop();
  });

  it('retries failed jobs with backoff and tracks failures', async () => {
    const scheduler = new CronScheduler({ autoStart: false });
    let attempts = 0;

    scheduler.schedule(
      'flaky',
      '@daily',
      () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error(`fail-${attempts}`);
        }
        return 'recovered';
      },
      { retries: 2, retryDelayMs: 15 }
    );

    const result = await scheduler.triggerNow('flaky');
    assert.equal(result, 'recovered');
    assert.equal(attempts, 3);
    assert.equal(scheduler.metrics('flaky').failures, 0);

    const errors = [];
    const failScheduler = new CronScheduler({
      autoStart: false,
      onError: (err, ctx) => errors.push({ msg: err.message, attempt: ctx.attempt }),
    });

    failScheduler.schedule(
      'always-fail',
      '@daily',
      () => {
        throw new Error('boom');
      },
      { retries: 1, retryDelayMs: 10 }
    );

    await assert.rejects(() => failScheduler.triggerNow('always-fail'), /boom/);
    assert.equal(failScheduler.metrics('always-fail').failures, 1);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].attempt, 2);

    await scheduler.stop();
    await failScheduler.stop();
  });

  it('supports pause, resume, concurrency limit, and graceful stop', async () => {
    const scheduler = new CronScheduler({ concurrency: 1 });
    let active = 0;
    let maxActive = 0;

    const makeSlowHandler = () => async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 40));
      active -= 1;
    };

    scheduler.schedule('j1', '@daily', makeSlowHandler());
    scheduler.schedule('j2', '@daily', makeSlowHandler());

    assert.ok(scheduler.metrics('j1').nextRun instanceof Date);

    scheduler.pause('j1');
    assert.equal(scheduler.metrics('j1').paused, true);
    assert.equal(scheduler.metrics('j1').nextRun, null);

    scheduler.resume('j1');
    assert.equal(scheduler.metrics('j1').paused, false);
    assert.ok(scheduler.metrics('j1').nextRun instanceof Date);

    // Concurrency limit of 1 should serialize simultaneous triggers
    const p1 = scheduler.triggerNow('j1');
    const p2 = scheduler.triggerNow('j2');
    await Promise.all([p1, p2]);
    assert.equal(maxActive, 1);

    // Graceful stop waits for in-flight job to complete
    let completed = false;
    scheduler.schedule('graceful', '@daily', async () => {
      await new Promise((r) => setTimeout(r, 50));
      completed = true;
    });

    void scheduler.triggerNow('graceful');
    await scheduler.stop();
    assert.equal(completed, true);

    const summary = scheduler.metrics();
    assert.equal(summary.runs, 3);
    assert.equal(summary.failures, 0);
  });
});
