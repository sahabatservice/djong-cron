import { parseCron } from './parser.js';
import { assertValidTimeZone, nextRun } from './timezone.js';

const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Production-grade zero-dependency cron job scheduler.
 */
export class CronScheduler {
  /**
   * @param {{ tz?: string, concurrency?: number, autoStart?: boolean, onError?: (err: Error, ctx: object) => void }} [options={}]
   */
  constructor(options = {}) {
    const tz = options.tz ?? 'UTC';
    assertValidTimeZone(tz);

    const concurrency = options.concurrency ?? Infinity;
    if (
      concurrency !== Infinity &&
      (!Number.isInteger(concurrency) || concurrency < 1)
    ) {
      throw new RangeError('concurrency must be a positive integer or Infinity');
    }

    this._tz = tz;
    this._concurrency = concurrency;
    this._onError = typeof options.onError === 'function' ? options.onError : null;
    this._running = options.autoStart !== false;
    this._stopping = false;

    /** @type {Map<string, object>} */
    this._jobs = new Map();
    /** @type {Set<Promise<unknown>>} */
    this._inFlight = new Set();
    /** @type {Set<ReturnType<typeof setTimeout>>} */
    this._auxiliaryTimers = new Set();
    /** @type {Array<() => void>} */
    this._waitQueue = [];
    this._activeCount = 0;
  }

  /**
   * Register a named cron job.
   * @param {string} name
   * @param {string} expression
   * @param {(ctx: { name: string, scheduledAt: Date, attempt: number, manual: boolean }) => unknown | Promise<unknown>} handler
   * @param {{ tz?: string, allowOverlap?: boolean, jitterMs?: number, retries?: number, retryDelayMs?: number, paused?: boolean }} [options={}]
   */
  schedule(name, expression, handler, options = {}) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new TypeError('Job name must be a non-empty string');
    }
    if (this._jobs.has(name)) {
      throw new Error(`Job "${name}" is already registered`);
    }
    if (typeof handler !== 'function') {
      throw new TypeError('Job handler must be a function');
    }

    const parsed = parseCron(expression);
    const tz = options.tz ?? this._tz;
    assertValidTimeZone(tz);

    const jitterMs = options.jitterMs ?? 0;
    if (typeof jitterMs !== 'number' || jitterMs < 0 || Number.isNaN(jitterMs)) {
      throw new RangeError('jitterMs must be a non-negative number');
    }

    const retries = options.retries ?? 0;
    if (!Number.isInteger(retries) || retries < 0) {
      throw new RangeError('retries must be a non-negative integer');
    }

    const retryDelayMs = options.retryDelayMs ?? 1000;
    if (typeof retryDelayMs !== 'number' || retryDelayMs < 0 || Number.isNaN(retryDelayMs)) {
      throw new RangeError('retryDelayMs must be a non-negative number');
    }

    const job = {
      name,
      parsed,
      handler,
      tz,
      allowOverlap: Boolean(options.allowOverlap),
      jitterMs,
      retries,
      retryDelayMs,
      paused: Boolean(options.paused),
      timer: null,
      runningCount: 0,
      nextRun: null,
      runs: 0,
      failures: 0,
      skippedOverlaps: 0,
      lastDurationMs: null,
      lastError: null,
    };

    this._jobs.set(name, job);

    if (this._running && !job.paused) {
      this._armJob(job, new Date());
    }

    return this;
  }

  /**
   * Remove a job and cancel its pending timer.
   * @param {string} name
   * @returns {boolean}
   */
  remove(name) {
    const job = this._jobs.get(name);
    if (!job) return false;
    this._clearJobTimer(job);
    this._jobs.delete(name);
    return true;
  }

  /**
   * Pause a named job.
   * @param {string} name
   */
  pause(name) {
    const job = this._getJobOrThrow(name);
    job.paused = true;
    this._clearJobTimer(job);
    job.nextRun = null;
  }

  /**
   * Resume a paused job.
   * @param {string} name
   */
  resume(name) {
    const job = this._getJobOrThrow(name);
    if (!job.paused) return;
    job.paused = false;
    if (this._running) {
      this._armJob(job, new Date());
    }
  }

  /**
   * Trigger a named job immediately outside its cron schedule.
   * @param {string} name
   * @returns {Promise<unknown>}
   */
  triggerNow(name) {
    const job = this._getJobOrThrow(name);
    return this._executeJob(job, new Date(), true);
  }

  /**
   * Start or resume the scheduler for all non-paused jobs.
   */
  start() {
    this._stopping = false;
    if (this._running) return;
    this._running = true;
    const now = new Date();
    for (const job of this._jobs.values()) {
      if (!job.paused) {
        this._armJob(job, now);
      }
    }
  }

  /**
   * Gracefully stop the scheduler: cancel all pending timers and await in-flight jobs.
   * @param {{ timeoutMs?: number }} [options={}]
   * @returns {Promise<void>}
   */
  async stop(options = {}) {
    this._running = false;
    this._stopping = true;

    for (const job of this._jobs.values()) {
      this._clearJobTimer(job);
      job.nextRun = null;
    }

    for (const timer of this._auxiliaryTimers) {
      clearTimeout(timer);
    }
    this._auxiliaryTimers.clear();

    // Release any tasks waiting on concurrency slots so they observe stopped state.
    while (this._waitQueue.length > 0) {
      const release = this._waitQueue.shift();
      release();
    }

    if (this._inFlight.size === 0) {
      return;
    }

    const waitAll = Promise.allSettled(Array.from(this._inFlight));
    const timeoutMs = options.timeoutMs;

    if (typeof timeoutMs === 'number' && timeoutMs >= 0) {
      let timeoutHandle;
      const timeoutPromise = new Promise((resolve) => {
        timeoutHandle = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([waitAll, timeoutPromise]);
      clearTimeout(timeoutHandle);
    } else {
      await waitAll;
    }
  }

  /**
   * Return registered job names.
   * @returns {string[]}
   */
  list() {
    return Array.from(this._jobs.keys());
  }

  /**
   * Return metrics for a single job (when `name` is provided) or aggregated + per-job metrics.
   * @param {string} [name]
   */
  metrics(name) {
    if (name !== undefined) {
      const job = this._getJobOrThrow(name);
      return this._formatJobMetrics(job);
    }

    let runs = 0;
    let failures = 0;
    let skippedOverlaps = 0;
    let lastDurationMs = null;
    let earliestNextRun = null;
    const jobs = Object.create(null);

    for (const job of this._jobs.values()) {
      const m = this._formatJobMetrics(job);
      jobs[job.name] = m;
      runs += m.runs;
      failures += m.failures;
      skippedOverlaps += m.skippedOverlaps;
      if (m.lastDurationMs !== null) {
        lastDurationMs = m.lastDurationMs;
      }
      if (m.nextRun && (!earliestNextRun || m.nextRun < earliestNextRun)) {
        earliestNextRun = m.nextRun;
      }
    }

    return {
      runs,
      failures,
      skippedOverlaps,
      lastDurationMs,
      nextRun: earliestNextRun,
      activeJobs: this._activeCount,
      jobs,
    };
  }

  /**
   * Build a public metrics snapshot object for a single job.
   * @param {object} job
   * @returns {{ name: string, runs: number, failures: number, skippedOverlaps: number, lastDurationMs: number | null, nextRun: Date | null, paused: boolean, running: boolean }}
   */
  _formatJobMetrics(job) {
    return {
      name: job.name,
      runs: job.runs,
      failures: job.failures,
      skippedOverlaps: job.skippedOverlaps,
      lastDurationMs: job.lastDurationMs,
      nextRun: job.nextRun,
      paused: job.paused,
      running: job.runningCount > 0,
    };
  }

  /**
   * Look up a registered job by name, throwing an error if it does not exist.
   * @param {string} name
   * @returns {object}
   */
  _getJobOrThrow(name) {
    const job = this._jobs.get(name);
    if (!job) {
      throw new Error(`Job "${name}" is not registered`);
    }
    return job;
  }

  /**
   * Cancel any active timer on a job and clear its timer handle.
   * @param {object} job
   */
  _clearJobTimer(job) {
    if (job.timer !== null) {
      clearTimeout(job.timer);
      job.timer = null;
    }
  }

  /**
   * Compute a job's next execution time after `fromDate` and schedule its timer wakeup.
   * @param {object} job
   * @param {Date} fromDate
   */
  _armJob(job, fromDate) {
    this._clearJobTimer(job);
    if (!this._running || job.paused || !this._jobs.has(job.name)) {
      job.nextRun = null;
      return;
    }

    const next = nextRun(job.parsed, { tz: job.tz, from: fromDate });
    job.nextRun = next;
    if (!next) {
      return;
    }

    this._scheduleWakeup(job, next);
  }

  /**
   * Schedule a timer to fire at `targetDate` (chaining long delays beyond `MAX_TIMEOUT_MS`) with optional jitter.
   * @param {object} job
   * @param {Date} targetDate
   */
  _scheduleWakeup(job, targetDate) {
    const now = Date.now();
    const remaining = targetDate.getTime() - now;

    if (remaining > MAX_TIMEOUT_MS) {
      job.timer = setTimeout(() => {
        job.timer = null;
        if (!this._running || job.paused || !this._jobs.has(job.name)) return;
        this._scheduleWakeup(job, targetDate);
      }, MAX_TIMEOUT_MS);
      return;
    }

    const jitter = job.jitterMs > 0 ? Math.floor(Math.random() * (job.jitterMs + 1)) : 0;
    const delay = Math.max(0, remaining) + jitter;

    job.timer = setTimeout(() => {
      job.timer = null;
      if (!this._running || job.paused || !this._jobs.has(job.name)) return;

      // Immediately arm the next run strictly after `targetDate`
      this._armJob(job, targetDate);

      // Run handler without blocking the timer loop
      void this._executeJob(job, targetDate, false).catch(() => {
        // Errors are recorded in metrics and forwarded to onError
      });
    }, delay);
  }

  /**
   * Wait for an available global concurrency slot, returning false if the scheduler is stopping.
   * @returns {Promise<boolean>}
   */
  async _acquireConcurrencySlot() {
    if (this._activeCount < this._concurrency) {
      this._activeCount += 1;
      return true;
    }
    await new Promise((resolve) => {
      this._waitQueue.push(resolve);
    });
    if (this._stopping) {
      return false;
    }
    this._activeCount += 1;
    return true;
  }

  /**
   * Release a global concurrency slot and wake the next queued job if the scheduler is active.
   */
  _releaseConcurrencySlot() {
    this._activeCount = Math.max(0, this._activeCount - 1);
    if (this._waitQueue.length > 0 && !this._stopping) {
      const next = this._waitQueue.shift();
      next();
    }
  }

  /**
   * Sleep for `ms` milliseconds using a tracked timer that is cleared when `stop()` is called.
   * @param {number} ms
   * @returns {Promise<void>}
   */
  _sleepAbortable(ms) {
    return new Promise((resolve) => {
      if (this._stopping || ms <= 0) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        this._auxiliaryTimers.delete(timer);
        resolve();
      }, ms);
      this._auxiliaryTimers.add(timer);
    });
  }

  /**
   * Execute a job handler with overlap protection, concurrency limiting, retries with backoff, and metrics tracking.
   * @param {object} job
   * @param {Date} scheduledAt
   * @param {boolean} manual
   * @returns {Promise<unknown>}
   */
  _executeJob(job, scheduledAt, manual) {
    if (!job.allowOverlap && job.runningCount > 0) {
      job.skippedOverlaps += 1;
      return Promise.resolve(undefined);
    }

    const runPromise = (async () => {
      const acquired = await this._acquireConcurrencySlot();
      if (!acquired) {
        return undefined;
      }

      // Re-check overlap after waiting for a concurrency slot
      if (!job.allowOverlap && job.runningCount > 0) {
        this._releaseConcurrencySlot();
        job.skippedOverlaps += 1;
        return undefined;
      }

      job.runningCount += 1;
      job.runs += 1;
      const startTime = performance.now();

      try {
        let attempt = 0;
        while (true) {
          attempt += 1;
          try {
            const result = await job.handler({
              name: job.name,
              scheduledAt,
              attempt,
              manual,
            });
            job.lastError = null;
            return result;
          } catch (err) {
            if (attempt <= job.retries && !this._stopping) {
              const backoff = job.retryDelayMs * 2 ** (attempt - 1);
              await this._sleepAbortable(backoff);
              if (this._stopping) {
                throw err;
              }
              continue;
            }
            job.failures += 1;
            job.lastError = err;
            if (this._onError) {
              try {
                this._onError(err, {
                  name: job.name,
                  scheduledAt,
                  attempt,
                  manual,
                });
              } catch {
                // Ignore errors thrown by onError callback
              }
            }
            throw err;
          }
        }
      } finally {
        job.lastDurationMs = Math.round((performance.now() - startTime) * 100) / 100;
        job.runningCount = Math.max(0, job.runningCount - 1);
        this._releaseConcurrencySlot();
      }
    })();

    this._inFlight.add(runPromise);
    const cleanup = () => {
      this._inFlight.delete(runPromise);
    };
    runPromise.then(cleanup, cleanup);

    return runPromise;
  }
}
