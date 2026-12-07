import type { Job } from "./policy";
import { talentSupplyLabel, talentSupplyModels } from "./talent-supply";
import type { WorkflowOffer } from "./offer-approval";
import { positionTypeLabel } from "./job-report-fields";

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
export function levelKey(job: Job): string { return job.target_level || (job.level == null ? UNSET : `L${job.level}`); }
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
  // Excel: #Recruited HC = #Offer accepted. ATS also counts hires, so use whichever is higher.
  const accepted = (job as ReportJob).offerStats?.accepted ?? 0;
  const recruited = job.status === "FILLED" ? requested : Math.min(Math.max(hired, accepted), requested);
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

/* ---------- Excel "2026 Recruitment Report" sheet: one row per Job ---------- */

export type OfferStats = {
  offered: number; accepted: number; refused: number; pending: number;
  joiners: { name: string; startDate: string | null; level: string | null }[];
};
export type ReportJob = Job & { offerStats?: OfferStats };

const SENT_STATES = new Set(["SENT", "ACCEPTED", "DECLINED", "EXPIRED"]);
/** Offers per Job. Offered = sent to the candidate; refused = declined or expired without an answer. */
export function offerStatsByJob(offers: WorkflowOffer[]): Map<string, OfferStats> {
  const out = new Map<string, OfferStats>();
  for (const offer of offers) {
    if (!offer.job_id || !SENT_STATES.has(offer.status)) continue;
    const stats = out.get(offer.job_id) || { offered: 0, accepted: 0, refused: 0, pending: 0, joiners: [] };
    stats.offered++;
    if (offer.status === "ACCEPTED") {
      stats.accepted++;
      const fields = offer.snapshot || offer.fields;
      stats.joiners.push({ name: offer.candidate_name, startDate: fields?.start_date || null, level: fields?.level || null });
    } else if (offer.status === "SENT") stats.pending++;
    else stats.refused++;
    out.set(offer.job_id, stats);
  }
  return out;
}
export function withOfferStats(jobs: Job[], stats: Map<string, OfferStats> | null): ReportJob[] {
  return stats ? jobs.map((job) => ({ ...job, offerStats: stats.get(job.id) || { offered: 0, accepted: 0, refused: 0, pending: 0, joiners: [] } })) : jobs;
}

export type ExcelStatus = "Processing" | "On Hold" | "Closed" | "Cancelled";
/** ATS Job status mapped to the Excel STATUS droplist. */
export function excelStatus(job: Job): ExcelStatus | null {
  if (job.status === "DRAFT") return null;
  const hc = jobHeadcount(job);
  // Guidelines 1.1/1.3: a Job whose HC is fully recruited is Closed (Remaining = 0), never Processing.
  if ((job.status === "OPEN" || job.status === "ON_HOLD" || job.status === "PAUSED") && hc.requested > 0 && hc.recruited >= hc.requested) return "Closed";
  if (job.status === "OPEN") return "Processing";
  if (job.status === "ON_HOLD" || job.status === "PAUSED") return "On Hold";
  if (job.status === "FILLED") return "Closed";
  if (job.status === "CANCELLED") return "Cancelled";
  if (job.status === "CLOSED") return jobHeadcount(job).recruited > 0 ? "Closed" : "Cancelled";
  return null;
}
const DAY = 86_400_000;
const days = (from: string, to: string) => {
  const value = Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);
  return Number.isFinite(value) ? value : null;
};
/** Excel Duration (CD): Closed/Cancelled = closed − approved; Processing = today − approved; otherwise blank. */
export function durationDays(job: Job, today: string): number | null {
  const status = excelStatus(job);
  if (!job.approved_date) return null;
  if (status === "Closed" || status === "Cancelled") return job.closed_date ? days(job.approved_date, job.closed_date) : null;
  if (status === "Processing") return days(job.approved_date, today);
  return null;
}

export type ExcelRow = {
  job: ReportJob; no: number; status: ExcelStatus | null; duration: number | null;
  requested: number; recruited: number; cancelled: number; remaining: number;
  applications: number | null; shortlisted: number | null; interview: number | null;
  offered: number | null; accepted: number | null; refused: number | null; offerCheck: number | null;
  joinerName: string; joinerLevel: string; joinerDate: string | null; obDeviation: number | null;
  issues: string[];
};
export type ExcelIssue = "negativeDuration" | "missingApproved" | "missingClosed" | "offerOpen" | "stillOpen" | "internLevel" | "mobilityChannel";

/** Builds the Excel sheet rows and the Guidelines validation checks for each Job. */
export function excelRows(jobs: ReportJob[], today: string): ExcelRow[] {
  return jobs.map((job, index) => {
    const hc = jobHeadcount(job);
    const status = excelStatus(job);
    const duration = durationDays(job, today);
    const stats = job.offerStats;
    const joiners = stats?.joiners || [];
    const joinerDate = joiners.map((j) => j.startDate).filter((d): d is string => !!d).sort()[0] || null;
    // Excel OB Date Deviation: blank for Cancelled/Processing, otherwise joiner OB date − expected OB date.
    const obDeviation = status !== "Closed" || !joinerDate || !job.expected_onboard_date ? null : days(job.expected_onboard_date, joinerDate);
    const offerCheck = stats ? stats.offered - stats.accepted - stats.refused : null;
    const issues: ExcelIssue[] = [];
    if (duration != null && duration < 0) issues.push("negativeDuration");
    if (!job.approved_date) issues.push("missingApproved");
    if ((status === "Closed" || status === "Cancelled") && !job.closed_date) issues.push("missingClosed");
    if ((status === "Closed" || status === "Cancelled") && offerCheck) issues.push("offerOpen");
    // Fully recruited in ATS but the Job is still Open/On Hold: close it and set the closed date.
    if (status === "Closed" && ["OPEN", "ON_HOLD", "PAUSED"].includes(job.status)) issues.push("stillOpen");
    // Guidelines 6 and 5.
    if (job.talent_supply_model === "INTERN_INTAKE" && job.target_level !== "Intern") issues.push("internLevel");
    if (job.talent_supply_model === "INTERNAL_MOBILITY" && hc.recruited > 0
      && !(job.new_joiner_channel === "Normal IJR" || job.new_joiner_channel === "Org re-assignment")) issues.push("mobilityChannel");
    const m = job.metrics;
    return {
      job, no: index + 1, status, duration, ...hc,
      applications: m ? m.total_candidates : null,
      // Excel counts everyone who ever reached the stage; fall back to the current stage count.
      shortlisted: m ? m.ever_screen_count ?? m.screening_count : null,
      interview: m ? m.ever_interview_count ?? m.interview_count : null,
      offered: stats ? stats.offered : null, accepted: stats ? stats.accepted : null, refused: stats ? stats.refused : null,
      offerCheck,
      joinerName: joiners.map((j) => j.name).join(", "),
      joinerLevel: [...new Set(joiners.map((j) => j.level).filter(Boolean))].join(", "),
      joinerDate, obDeviation, issues,
    };
  });
}

/** Columns in the same order as the Excel sheet (columns the ATS does not hold are left out). */
export const excelColumns: [string, (row: ExcelRow) => string | number | null | undefined][] = [
  ["No.", (r) => r.no],
  ["Talent Supply Model", (r) => talentSupplyLabel(r.job.talent_supply_model)],
  ["HRL-TA Partner", (r) => r.job.hrl_ta_partner],
  ["Section", (r) => r.job.section],
  ["Dept", (r) => r.job.business_unit],
  ["Group", (r) => r.job.hiring_group],
  ["Hiring Manager", (r) => r.job.hiring_manager_name],
  ["Position", (r) => r.job.title],
  ["SR Link (Google Drive)", (r) => r.job.sr_drive_url],
  ["SR REF Code", (r) => r.job.job_code],
  ["Position Type", (r) => positionTypeLabel(r.job.request_type)],
  ["Total HCs", (r) => r.requested],
  ["Target Level", (r) => r.job.target_level || (r.job.level == null ? null : `L${r.job.level}`)],
  ["YoE (Years)", (r) => r.job.years_of_experience],
  ["Expected OB Date", (r) => r.job.expected_onboard_date],
  ["Location", (r) => r.job.location],
  ["Domain", (r) => r.job.domain],
  ["Skill Name", (r) => r.job.skill_name],
  ["Skill Classification", (r) => r.job.skill_classification],
  ["Talent Scarcity Level", (r) => r.job.talent_scarcity],
  ["Approved Date", (r) => r.job.approved_date],
  ["Closed Date", (r) => r.job.closed_date],
  ["Duration (CD)", (r) => r.duration],
  ["STATUS", (r) => r.status],
  ["#Requested HC", (r) => r.requested],
  ["#Recruited HC", (r) => r.recruited],
  ["#Cancelled HC", (r) => r.cancelled],
  ["#Remaining HC", (r) => r.remaining],
  ["#Application", (r) => r.applications],
  ["#Shortlisted", (r) => r.shortlisted],
  ["#Interview", (r) => r.interview],
  ["#Offered", (r) => r.offered],
  ["#Offer accepted", (r) => r.accepted],
  ["#Offer refused", (r) => r.refused],
  ["New Joiner_Full Name", (r) => r.joinerName],
  ["New Joiner_Level", (r) => r.joinerLevel],
  ["New Joiner_OB Date", (r) => r.joinerDate],
  ["New Joiner_ Channel", (r) => r.job.new_joiner_channel],
  ["OB Date Deviation", (r) => r.obDeviation],
  ["Remarks", (r) => r.job.remarks],
  ["#Offer - #Offer accepted - #Offer refused", (r) => r.offerCheck],
];

export function excelCsv(rows: ExcelRow[]): string {
  const cell = (value: string | number | null | undefined) => {
    const text = value == null ? "" : String(value);
    // Keep spreadsheet formulas from running when the CSV is opened in Excel.
    const safe = /^[=+\-@\t\r]/.test(text) && typeof value !== "number" ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [excelColumns.map(([name]) => cell(name)).join(",")];
  for (const row of rows) lines.push(excelColumns.map(([, get]) => cell(get(row))).join(","));
  return "\ufeff" + lines.join("\r\n");
}

export const dimensionKeys = {
  domain: (job: Job) => job.domain?.trim() || UNSET,
  skill_classification: (job: Job) => job.skill_classification?.trim() || UNSET,
  talent_scarcity: (job: Job) => job.talent_scarcity?.trim() || UNSET,
  hiring_group: (job: Job) => job.hiring_group?.trim() || UNSET,
} as const;
