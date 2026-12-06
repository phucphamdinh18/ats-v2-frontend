import type { Job } from "./policy";

/**
 * Read-only recruitment dashboard model, modelled on the weekly recruitment report.
 *
 * ATS has no headcount field on a Job yet, so every non-draft Job counts as one
 * requested HC. Metrics come from the same authorized per-Job snapshot as the Jobs page;
 * a Job whose metrics are missing stays unknown instead of being counted as zero.
 */
export type DashboardRow = {
  key: string;
  requested: number;
  recruited: number;
  cancelled: number;
  remaining: number;
  onHold: number;
  applications: number | null;
  interview: number | null;
  offer: number | null;
  hired: number | null;
};

export type DashboardFilters = { location: string; unit: string; year: string };
export const ALL = "ALL";
export const UNSET = "__unset__";

const OPEN_STATES = new Set(["OPEN", "ON_HOLD", "PAUSED"]);

export function jobYear(job: Job): string | null {
  const value = job.req_date || null;
  return value && /^\d{4}/.test(value) ? value.slice(0, 4) : null;
}

export function levelKey(job: Job): string {
  return job.level == null ? UNSET : `L${job.level}`;
}

export function unitKey(job: Job): string {
  return job.business_unit?.trim() || UNSET;
}

export function locationKey(job: Job): string {
  return job.location?.trim() || UNSET;
}

/** Jobs that represent a hiring request (drafts are not yet requested HC). */
export function requestedJobs(jobs: Job[], filters: DashboardFilters): Job[] {
  return jobs.filter((job) => job.status !== "DRAFT"
    && (filters.location === ALL || locationKey(job) === filters.location)
    && (filters.unit === ALL || unitKey(job) === filters.unit)
    && (filters.year === ALL || (jobYear(job) || UNSET) === filters.year));
}

function hiredOf(job: Job): number | null {
  return job.metrics ? job.metrics.hired_count ?? 0 : null;
}

function addMetric(current: number | null, value: number | null | undefined): number | null {
  if (current == null || value == null) return null;
  return current + value;
}

function emptyRow(key: string): DashboardRow {
  return { key, requested: 0, recruited: 0, cancelled: 0, remaining: 0, onHold: 0, applications: 0, interview: 0, offer: 0, hired: 0 };
}

/**
 * One HC per Job, so requested = recruited + cancelled + remaining (+ jobs in other states).
 * Recruited: the Job has a hire or is FILLED. Cancelled: CANCELLED, or CLOSED without a hire.
 */
export function addJob(row: DashboardRow, job: Job): DashboardRow {
  const hired = hiredOf(job);
  const hasHire = (hired ?? 0) > 0 || job.status === "FILLED";
  const isCancelled = !hasHire && (job.status === "CANCELLED" || job.status === "CLOSED");
  const isRecruited = hasHire;
  const isRemaining = !isCancelled && !isRecruited && OPEN_STATES.has(job.status);
  return {
    key: row.key,
    requested: row.requested + 1,
    recruited: row.recruited + (isRecruited ? 1 : 0),
    cancelled: row.cancelled + (isCancelled ? 1 : 0),
    remaining: row.remaining + (isRemaining ? 1 : 0),
    onHold: row.onHold + (isRemaining && job.status !== "OPEN" ? 1 : 0),
    applications: addMetric(row.applications, job.metrics ? job.metrics.total_candidates : null),
    interview: addMetric(row.interview, job.metrics ? job.metrics.interview_count : null),
    offer: addMetric(row.offer, job.metrics ? job.metrics.offer_count : null),
    hired: addMetric(row.hired, hired),
  };
}

export function summarize(jobs: Job[], key = "total"): DashboardRow {
  return jobs.reduce(addJob, emptyRow(key));
}

export function groupBy(jobs: Job[], keyOf: (job: Job) => string): DashboardRow[] {
  const groups = new Map<string, DashboardRow>();
  for (const job of jobs) {
    const key = keyOf(job);
    groups.set(key, addJob(groups.get(key) || emptyRow(key), job));
  }
  return [...groups.values()].sort((a, b) =>
    (a.key === UNSET ? 1 : 0) - (b.key === UNSET ? 1 : 0) || b.requested - a.requested || a.key.localeCompare(b.key));
}

/** Remaining HC by unit × level, like the report's pivot sheet. */
export function remainingPivot(jobs: Job[]) {
  const levels = new Set<string>();
  const rows = new Map<string, Map<string, number>>();
  for (const job of jobs) {
    if (!addJob(emptyRow(""), job).remaining) continue;
    const level = levelKey(job);
    const unit = unitKey(job);
    levels.add(level);
    const row = rows.get(unit) || new Map<string, number>();
    row.set(level, (row.get(level) || 0) + 1);
    rows.set(unit, row);
  }
  const levelOrder = [...levels].sort((a, b) =>
    (a === UNSET ? 1 : 0) - (b === UNSET ? 1 : 0) || Number(a.slice(1)) - Number(b.slice(1)));
  const unitOrder = [...rows.keys()].sort((a, b) => (a === UNSET ? 1 : 0) - (b === UNSET ? 1 : 0) || a.localeCompare(b));
  return {
    levels: levelOrder,
    rows: unitOrder.map((unit) => {
      const cells = levelOrder.map((level) => rows.get(unit)?.get(level) || 0);
      return { unit, cells, total: cells.reduce((sum, value) => sum + value, 0) };
    }),
  };
}

/** Requested HC per month of request date for the selected year. */
export function requestsByMonth(jobs: Job[]): number[] {
  const months = Array.from({ length: 12 }, () => 0);
  for (const job of jobs) {
    const month = job.req_date ? Number(job.req_date.slice(5, 7)) : NaN;
    if (month >= 1 && month <= 12) months[month - 1] += 1;
  }
  return months;
}

export function fillRate(row: DashboardRow): number | null {
  const base = row.requested - row.cancelled;
  return base > 0 ? Math.round((row.recruited / base) * 100) : null;
}

export function filterOptions(jobs: Job[]) {
  const requested = jobs.filter((job) => job.status !== "DRAFT");
  const unique = (values: string[]) => [...new Set(values)].sort((a, b) =>
    (a === UNSET ? 1 : 0) - (b === UNSET ? 1 : 0) || a.localeCompare(b));
  return {
    locations: unique(requested.map(locationKey)),
    units: unique(requested.map(unitKey)),
    years: unique(requested.map((job) => jobYear(job) || UNSET)).sort((a, b) =>
      (a === UNSET ? 1 : 0) - (b === UNSET ? 1 : 0) || b.localeCompare(a)),
  };
}
