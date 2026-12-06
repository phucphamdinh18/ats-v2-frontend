import type { Job } from "./policy";
import { talentSupplyModels } from "./talent-supply";

/**
 * Read-only recruitment dashboard model, modelled on the weekly recruitment report.
 *
 * Headcount comes from the Job's headcount field (1 when unknown). Pipeline metrics come
 * from the same authorized per-Job snapshot as the Jobs page; a Job whose metrics are
 * missing stays unknown instead of being counted as zero.
 */
export type DashboardRow = {
  key: string;
  section: string;
  requested: number;
  recruited: number;
  cancelled: number;
  remaining: number;
  onHold: number;
  applications: number | null;
  newCount: number | null;
  screening: number | null;
  interview: number | null;
  offer: number | null;
  hired: number | null;
};

export type DashboardFilters = { year: string; section: string; unit: string; location: string; model: string };
export const ALL = "ALL";
export const UNSET = "__unset__";
export const emptyFilters: DashboardFilters = { year: ALL, section: ALL, unit: ALL, location: ALL, model: ALL };

const OPEN_STATES = new Set(["OPEN", "ON_HOLD", "PAUSED"]);
const ENDED_STATES = new Set(["CANCELLED", "CLOSED"]);

/** The report counts a requisition from its approved date; fall back to the request date. */
export function requestDate(job: Job): string | null {
  const value = job.approved_date || job.req_date || null;
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value : null;
}
export function jobYear(job: Job): string | null { return requestDate(job)?.slice(0, 4) ?? null; }
export function levelKey(job: Job): string { return job.level == null ? UNSET : `L${job.level}`; }
export function unitKey(job: Job): string { return job.business_unit?.trim() || UNSET; }
export function sectionKey(job: Job): string { return job.section?.trim() || UNSET; }
export function locationKey(job: Job): string { return job.location?.trim() || UNSET; }
export function modelKey(job: Job): string { return job.talent_supply_model || UNSET; }
export function headcountOf(job: Job): number {
  return job.headcount != null && job.headcount >= 1 ? Math.trunc(job.headcount) : 1;
}

/** Jobs that represent a hiring request (drafts are not yet requested HC). */
export function requestedJobs(jobs: Job[], filters: DashboardFilters): Job[] {
  return jobs.filter((job) => job.status !== "DRAFT"
    && (filters.year === ALL || (jobYear(job) || UNSET) === filters.year)
    && (filters.section === ALL || sectionKey(job) === filters.section)
    && (filters.unit === ALL || unitKey(job) === filters.unit)
    && (filters.location === ALL || locationKey(job) === filters.location)
    && (filters.model === ALL || modelKey(job) === filters.model));
}

function addMetric(current: number | null, value: number | null | undefined): number | null {
  if (current == null || value == null) return null;
  return current + value;
}

function emptyRow(key: string, section = ""): DashboardRow {
  return { key, section, requested: 0, recruited: 0, cancelled: 0, remaining: 0, onHold: 0, applications: 0, newCount: 0, screening: 0, interview: 0, offer: 0, hired: 0 };
}

/** HC split for one Job: requested = recruited + cancelled + remaining (for open/ended states). */
export function jobHeadcount(job: Job) {
  const requested = headcountOf(job);
  const hired = job.metrics ? job.metrics.hired_count ?? 0 : 0;
  const recruited = job.status === "FILLED" ? requested : Math.min(hired, requested);
  const open = requested - recruited;
  const cancelled = ENDED_STATES.has(job.status) ? open : 0;
  const remaining = OPEN_STATES.has(job.status) ? open : 0;
  return { requested, recruited, cancelled, remaining, onHold: job.status === "OPEN" ? 0 : remaining };
}

export function addJob(row: DashboardRow, job: Job): DashboardRow {
  const hc = jobHeadcount(job);
  const m = job.metrics;
  return {
    key: row.key,
    section: row.section,
    requested: row.requested + hc.requested,
    recruited: row.recruited + hc.recruited,
    cancelled: row.cancelled + hc.cancelled,
    remaining: row.remaining + hc.remaining,
    onHold: row.onHold + hc.onHold,
    applications: addMetric(row.applications, m ? m.total_candidates : null),
    newCount: addMetric(row.newCount, m ? m.new_count : null),
    screening: addMetric(row.screening, m ? m.screening_count : null),
    interview: addMetric(row.interview, m ? m.interview_count : null),
    offer: addMetric(row.offer, m ? m.offer_count : null),
    hired: addMetric(row.hired, m ? m.hired_count ?? 0 : null),
  };
}

export function summarize(jobs: Job[], key = "total"): DashboardRow {
  return jobs.reduce(addJob, emptyRow(key));
}

const unsetLast = (a: string, b: string) => (a === UNSET ? 1 : 0) - (b === UNSET ? 1 : 0);

export function groupBy(jobs: Job[], keyOf: (job: Job) => string, sectionOf?: (job: Job) => string): DashboardRow[] {
  const groups = new Map<string, DashboardRow>();
  for (const job of jobs) {
    const key = keyOf(job);
    const section = sectionOf ? sectionOf(job) : "";
    const id = `${section}␟${key}`;
    groups.set(id, addJob(groups.get(id) || emptyRow(key, section), job));
  }
  return [...groups.values()].sort((a, b) =>
    unsetLast(a.section, b.section) || a.section.localeCompare(b.section)
    || unsetLast(a.key, b.key) || b.requested - a.requested || a.key.localeCompare(b.key));
}

/** Remaining HC by section × level, like the report's pivot sheet. */
export function remainingPivot(jobs: Job[]) {
  const levels = new Set<string>();
  const rows = new Map<string, Map<string, number>>();
  for (const job of jobs) {
    const { remaining } = jobHeadcount(job);
    if (!remaining) continue;
    const level = levelKey(job);
    const group = sectionKey(job) === UNSET ? unitKey(job) : sectionKey(job);
    levels.add(level);
    const row = rows.get(group) || new Map<string, number>();
    row.set(level, (row.get(level) || 0) + remaining);
    rows.set(group, row);
  }
  const levelOrder = [...levels].sort((a, b) => unsetLast(a, b) || Number(a.slice(1)) - Number(b.slice(1)));
  const groupOrder = [...rows.keys()].sort((a, b) => unsetLast(a, b) || a.localeCompare(b));
  return {
    levels: levelOrder,
    rows: groupOrder.map((group) => {
      const cells = levelOrder.map((level) => rows.get(group)?.get(level) || 0);
      return { unit: group, cells, total: cells.reduce((sum, value) => sum + value, 0) };
    }),
  };
}

/** Requested HC per month of approved (or request) date. */
export function requestsByMonth(jobs: Job[]): number[] {
  const months = Array.from({ length: 12 }, () => 0);
  for (const job of jobs) {
    const month = Number(requestDate(job)?.slice(5, 7));
    if (month >= 1 && month <= 12) months[month - 1] += headcountOf(job);
  }
  return months;
}

/** Average calendar days from approved date to closed date, like the report's Duration (CD). */
export function averageDuration(jobs: Job[]): { days: number; jobs: number } | null {
  const durations = jobs.flatMap((job) => {
    if (!job.approved_date || !job.closed_date) return [];
    const days = (Date.parse(job.closed_date) - Date.parse(job.approved_date)) / 86_400_000;
    return Number.isFinite(days) && days >= 0 ? [days] : [];
  });
  if (!durations.length) return null;
  return { days: Math.round(durations.reduce((a, b) => a + b, 0) / durations.length), jobs: durations.length };
}

export function fillRate(row: DashboardRow): number | null {
  const base = row.requested - row.cancelled;
  return base > 0 ? Math.round((row.recruited / base) * 100) : null;
}

export function modelOrder(a: string, b: string) {
  const index = (value: string) => {
    const i = talentSupplyModels.findIndex(([key]) => key === value);
    return i < 0 ? 99 : i;
  };
  return index(a) - index(b);
}

export function filterOptions(jobs: Job[]) {
  const requested = jobs.filter((job) => job.status !== "DRAFT");
  const unique = (values: string[]) => [...new Set(values)].sort((a, b) => unsetLast(a, b) || a.localeCompare(b));
  return {
    years: unique(requested.map((job) => jobYear(job) || UNSET)).sort((a, b) => unsetLast(a, b) || b.localeCompare(a)),
    sections: unique(requested.map(sectionKey)),
    units: unique(requested.map(unitKey)),
    locations: unique(requested.map(locationKey)),
    models: unique(requested.map(modelKey)).sort((a, b) => modelOrder(a, b)),
  };
}
