export interface RawCronFields {
  second: string;
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
}

export interface ParsedCron {
  expression: string;
  normalized: string;
  hasSeconds: boolean;
  seconds: number[];
  minutes: number[];
  hours: number[];
  daysOfMonth: number[];
  months: number[];
  daysOfWeek: number[];
  secondSet: Set<number>;
  minuteSet: Set<number>;
  hourSet: Set<number>;
  dayOfMonthSet: Set<number>;
  monthSet: Set<number>;
  dayOfWeekSet: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
  rawFields: RawCronFields;
}

export type ValidationResult =
  | { valid: true; parsed: ParsedCron }
  | { valid: false; error: string };

export interface TimeZoneDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dayOfWeek: number;
}

export interface MatchOptions {
  tz?: string;
}

export interface NextRunOptions {
  tz?: string;
  from?: Date | number | string;
}

export interface DescribeOptions {
  locale?: 'en' | 'id';
}

export interface JobContext {
  name: string;
  scheduledAt: Date;
  attempt: number;
  manual: boolean;
}

export type JobHandler = (ctx: JobContext) => unknown | Promise<unknown>;

export interface SchedulerOptions {
  tz?: string;
  concurrency?: number;
  autoStart?: boolean;
  onError?: (err: unknown, ctx: JobContext) => void;
}

export interface JobOptions {
  tz?: string;
  allowOverlap?: boolean;
  jitterMs?: number;
  retries?: number;
  retryDelayMs?: number;
  paused?: boolean;
}

export interface StopOptions {
  timeoutMs?: number;
}

export interface JobMetrics {
  name: string;
  runs: number;
  failures: number;
  skippedOverlaps: number;
  lastDurationMs: number | null;
  nextRun: Date | null;
  paused: boolean;
  running: boolean;
}

export interface SchedulerMetrics {
  runs: number;
  failures: number;
  skippedOverlaps: number;
  lastDurationMs: number | null;
  nextRun: Date | null;
  activeJobs: number;
  jobs: Record<string, JobMetrics>;
}

export function parseCron(expression: string): ParsedCron;
export function validateCron(expression: string): ValidationResult;
export function getDatePartsInTimeZone(date: Date, tz?: string): TimeZoneDateParts;
export function matches(
  exprOrParsed: string | ParsedCron,
  date?: Date | number | string,
  options?: MatchOptions
): boolean;
export function nextRun(
  exprOrParsed: string | ParsedCron,
  options?: NextRunOptions
): Date | null;
export function nextRuns(
  exprOrParsed: string | ParsedCron,
  count?: number,
  options?: NextRunOptions
): Date[];
export function describeCron(expression: string, options?: DescribeOptions): string;

export class CronScheduler {
  constructor(options?: SchedulerOptions);
  schedule(name: string, expression: string, handler: JobHandler, options?: JobOptions): this;
  remove(name: string): boolean;
  pause(name: string): void;
  resume(name: string): void;
  triggerNow(name: string): Promise<unknown>;
  start(): void;
  stop(options?: StopOptions): Promise<void>;
  list(): string[];
  metrics(): SchedulerMetrics;
  metrics(name: string): JobMetrics;
}
