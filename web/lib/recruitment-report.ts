/**
 * Recruitment report built from ATS data only (no Excel rules).
 * Period = year (default), quarter, month or week. The current period is compared with the same elapsed
 * part of the previous period (year-to-date vs the same days last year, etc.).
 * Counting reuses summarizeRange, the function behind Pipeline › Theo tuần, so a week here equals a week there.
 */
import type { Job } from "./policy";
import {
  addWeeks, filledCount, reasonLabel, summarizeRange, weekStart,
  type ActivityEvent, type ApplicationState, type WeekStats,
} from "./application-outcomes";

export const UNSET = "__unset__";
export const ACTIVE_JOB = new Set(["OPEN", "ON_HOLD"]);
export const FEEDBACK_DAYS = 3;
export const NO_NEW_DAYS = 14;
export const OFFER_EXPIRY_DAYS = 3;
export const LONG_OPEN_DAYS = 60;
/** Below these sizes a % change or a ratio is noise, so the report shows counts instead. */
export const MIN_TREND = 10;
export const MIN_RATIO = 3;
const DAY = 86_400_000;
const VN = 7 * 3600_000;

export type Period = "year" | "quarter" | "month" | "week";
export const PERIODS: Period[] = ["year", "quarter", "month", "week"];
export type Bucket = { start: Date; end: Date; kind: "month" | "week" };
export type PeriodRange = { period: Period; start: Date; end: Date; prevStart: Date; prevEnd: Date; buckets: Bucket[]; from: Date; to: Date };

/** Midnight (GMT+7) of a local calendar date, as a UTC instant. */
const local = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m, d) - VN);
const parts = (date: Date) => { const l = new Date(date.getTime() + VN); return { y: l.getUTCFullYear(), m: l.getUTCMonth() }; };

export function periodRange(period: Period, now: Date): PeriodRange {
  const { y, m } = parts(now);
  let start: Date, end: Date, prevStart: Date, buckets: Bucket[];
  if (period === "year") {
    start = local(y, 0); end = local(y + 1, 0); prevStart = local(y - 1, 0);
    buckets = Array.from({ length: 12 }, (_, i) => ({ start: local(y, i), end: local(y, i + 1), kind: "month" as const }));
  } else if (period === "quarter") {
    const q = Math.floor(m / 3) * 3;
    start = local(y, q); end = local(y, q + 3); prevStart = local(y, q - 3);
    buckets = Array.from({ length: 3 }, (_, i) => ({ start: local(y, q + i), end: local(y, q + i + 1), kind: "month" as const }));
  } else if (period === "month") {
    start = local(y, m); end = local(y, m + 1); prevStart = local(y, m - 1);
    buckets = [];
    for (let w = weekStart(start); w < end; w = addWeeks(w, 1)) buckets.push({ start: w, end: addWeeks(w, 1), kind: "week" });
  } else {
    start = weekStart(now); end = addWeeks(start, 1); prevStart = addWeeks(start, -1);
    buckets = Array.from({ length: 8 }, (_, i) => ({ start: addWeeks(start, i - 7), end: addWeeks(start, i - 6), kind: "week" as const }));
  }
  /** Same elapsed span of the previous period, so a half-finished year is not compared with a full one. */
  const elapsed = Math.min(now.getTime(), end.getTime()) - start.getTime();
  const prevEnd = new Date(Math.min(start.getTime(), prevStart.getTime() + elapsed));
  const from = new Date(Math.min(prevStart.getTime(), buckets[0].start.getTime()));
  const to = new Date(Math.max(end.getTime(), buckets[buckets.length - 1].end.getTime()));
  return { period, start, end, prevStart, prevEnd, buckets, from, to };
}

/** ats_job_activity accepts at most 400 days per call. */
export function chunks(from: Date, to: Date, days = 360): [Date, Date][] {
  const out: [Date, Date][] = [];
  for (let a = from.getTime(); a < to.getTime(); a += days * DAY) out.push([new Date(a), new Date(Math.min(to.getTime(), a + days * DAY))]);
  return out;
}

export type JobData = { job: Job; states: ApplicationState[]; events: ActivityEvent[] };
export const unitOf = (job: Job) => job.business_unit?.trim() || UNSET;
export const hcOf = (job: Job) => (job.headcount != null && job.headcount >= 1 ? Math.trunc(job.headcount) : 1);
const inRange = (iso: string | null | undefined, a: Date, b: Date) => !!iso && new Date(iso).getTime() >= a.getTime() && new Date(iso).getTime() < b.getTime();

/** Jobs the report needs: open now, or approved or closed inside the loaded range. */
export function jobsInScope(jobs: Job[], from: Date, to: Date): Job[] {
  return jobs.filter((job) => job.status !== "DRAFT"
    && (ACTIVE_JOB.has(job.status) || inRange(job.approved_date, from, to) || inRange(job.closed_date, from, to) || !job.closed_date));
}

export type JobProgress = { hc: number; hired: number; waiting: number; remaining: number };
/** Open Jobs keep their unfilled HC as remaining; closed or cancelled Jobs only count what was filled. */
export function jobProgress(job: Job, states: ApplicationState[]): JobProgress {
  const hired = Math.min(hcOf(job), states.filter((s) => s.stage === "HIRED").length);
  const filled = Math.min(hcOf(job), filledCount(states));
  const hc = ACTIVE_JOB.has(job.status) ? hcOf(job) : filled;
  return { hc, hired, waiting: filled - hired, remaining: hc - filled };
}

export type Delta = { now: number; before: number; diff: number; pct: number | null };
const delta = (now: number, before: number): Delta => ({ now, before, diff: now - before, pct: before ? Math.round(((now - before) / before) * 100) : null });

export type FunnelStep = { key: "screen" | "interview" | "offer" | "hire"; now: number | null; before: number | null; diff: number | null };
const ratio = (a: number, b: number) => (b >= MIN_RATIO ? Math.min(100, Math.round((a / b) * 100)) : null);
function funnel(cur: WeekStats, prev: WeekStats): FunnelStep[] {
  const pairs: [FunnelStep["key"], "screened" | "interviewed" | "offers" | "hired", "newApplicants" | "screened" | "interviewed" | "offers"][] = [
    ["screen", "screened", "newApplicants"], ["interview", "interviewed", "screened"], ["offer", "offers", "interviewed"], ["hire", "hired", "offers"],
  ];
  return pairs.map(([key, a, b]) => {
    const now = ratio(cur[a], cur[b]), before = ratio(prev[a], prev[b]);
    return { key, now, before, diff: now != null && before != null ? now - before : null };
  });
}

export type StopRow = { key: string; count: number; market: boolean };
const MARKET = new Set(["SALARY_MISMATCH", "COMPENSATION", "ACCEPTED_OTHER_OFFER", "OFFER_DECLINED"]);
function stops(cur: WeekStats): StopRow[] {
  const counts = new Map<string, number>();
  for (const [k, n] of [...cur.rejectReasons, ...cur.withdrawReasons]) {
    const reason = k === "OFFER_DECLINED" ? "OFFER_DECLINED" : k.split(":")[1] || k.split(":")[0];
    counts.set(reason, (counts.get(reason) ?? 0) + n);
  }
  return [...counts].map(([key, count]) => ({ key, count, market: MARKET.has(key) })).sort((a, b) => b.count - a.count);
}
export function stopLabel(key: string, en: boolean) {
  if (key === "OFFER_DECLINED") return en ? "Declined offer" : "Từ chối offer";
  if (key === "REJECTED") return en ? "Rejected" : "Bị loại";
  if (key === "WITHDRAWN") return en ? "Withdrew" : "Ứng viên rút";
  return reasonLabel(key, en) || key;
}

export type RiskKind = "feedback" | "noNew" | "offerExpiring" | "noInterview";
export type RiskJob = { job: Job; remaining: number; openDays: number | null; feedback: number; feedbackDays: number; kinds: RiskKind[]; score: number };
const daysSince = (iso: string | null | undefined, now: Date) => (iso ? Math.floor((now.getTime() - new Date(iso).getTime()) / DAY) : null);

function riskOf(d: JobData, now: Date): RiskJob | null {
  if (d.job.status !== "OPEN") return null;
  const { remaining } = jobProgress(d.job, d.states);
  if (remaining <= 0) return null;
  const active = d.states.filter((s) => s.status === "ACTIVE");
  const late = active.filter((s) => s.awaiting_feedback && (daysSince(s.last_interview_at, now) ?? 0) > FEEDBACK_DAYS);
  const kinds: RiskKind[] = [];
  if (late.length) kinds.push("feedback");
  const lastNew = Math.max(0, ...d.events.filter((e) => e.kind === "NEW").map((e) => new Date(e.at).getTime()));
  const openDays = daysSince(d.job.approved_date, now);
  if (now.getTime() - lastNew > NO_NEW_DAYS * DAY && (openDays == null || openDays > NO_NEW_DAYS)) kinds.push("noNew");
  if (active.some((s) => s.offer_status === "SENT" && s.offer_expires_at && new Date(s.offer_expires_at).getTime() - now.getTime() < OFFER_EXPIRY_DAYS * DAY)) kinds.push("offerExpiring");
  const soon = now.getTime() + 7 * DAY;
  const inInterview = active.filter((s) => s.stage === "INTERVIEW" && !s.awaiting_feedback && s.offer_status == null);
  if (inInterview.length && !inInterview.some((s) => s.next_interview_at && new Date(s.next_interview_at).getTime() <= soon)) kinds.push("noInterview");
  if (!kinds.length) return null;
  const feedbackDays = Math.max(0, ...late.map((s) => daysSince(s.last_interview_at, now) ?? 0));
  const score = kinds.length * 10 + late.length * 2 + remaining + ((openDays ?? 0) > LONG_OPEN_DAYS ? 5 : 0);
  return { job: d.job, remaining, openDays, feedback: late.length, feedbackDays, kinds, score };
}

export type UnitRow = { unit: string } & JobProgress;
export type Report = {
  range: PeriodRange; buckets: (WeekStats & { bucket: Bucket })[]; current: WeekStats; previous: WeekStats;
  jobs: number; progress: JobProgress; units: UnitRow[]; requested: number;
  newApplicants: Delta; hires: Delta; activeCandidates: number; lateFeedback: number;
  /** Hires in the period that belong to Jobs no longer hiring (closed or filled), so the story can explain both numbers. */
  hiresClosedJobs: number;
  timeToHire: { now: number | null; before: number | null };
  funnel: FunnelStep[]; stops: StopRow[]; risks: RiskJob[];
  rows: ({ job: Job; openDays: number | null; active: number } & JobProgress)[];
};

export function buildReport(data: JobData[], now: Date, period: Period = "year"): Report {
  const range = periodRange(period, now);
  const events = data.flatMap((d) => d.events);
  const current = summarizeRange(events, range.start, range.end);
  const previous = summarizeRange(events, range.prevStart, range.prevEnd);
  const buckets = range.buckets.map((bucket) => ({ ...summarizeRange(events, bucket.start, bucket.end), bucket }));
  const shown = data.filter((d) => ACTIVE_JOB.has(d.job.status) || inRange(d.job.approved_date, range.start, range.end) || inRange(d.job.closed_date, range.start, range.end));
  const rows = shown.map((d) => ({ job: d.job, openDays: ACTIVE_JOB.has(d.job.status) ? daysSince(d.job.approved_date, now) : null,
    active: d.states.filter((s) => s.status === "ACTIVE" && s.stage !== "HIRED").length, ...jobProgress(d.job, d.states) }));
  const open = rows.filter((r) => ACTIVE_JOB.has(r.job.status));
  const progress = open.reduce((t, r) => ({ hc: t.hc + r.hc, hired: t.hired + r.hired, waiting: t.waiting + r.waiting, remaining: t.remaining + r.remaining }), { hc: 0, hired: 0, waiting: 0, remaining: 0 });
  const unitMap = new Map<string, UnitRow>();
  for (const r of rows) {
    const key = unitOf(r.job), u = unitMap.get(key) ?? { unit: key, hc: 0, hired: 0, waiting: 0, remaining: 0 };
    unitMap.set(key, { unit: key, hc: u.hc + r.hc, hired: u.hired + r.hired, waiting: u.waiting + r.waiting, remaining: u.remaining + r.remaining });
  }
  const durations = (a: Date, b: Date) => data.flatMap((d) => {
    if (!d.job.approved_date) return [];
    const approved = new Date(d.job.approved_date).getTime();
    return d.events.filter((e) => e.kind === "HIRED" && inRange(e.at, a, b)).map((e) => Math.max(0, Math.round((new Date(e.at).getTime() - approved) / DAY)));
  });
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((x, y) => x + y, 0) / xs.length) : null);
  const lateFeedback = data.filter((d) => ACTIVE_JOB.has(d.job.status)).reduce((n, d) => n + d.states.filter((s) => s.status === "ACTIVE" && s.awaiting_feedback && (daysSince(s.last_interview_at, now) ?? 0) > FEEDBACK_DAYS).length, 0);
  return {
    range, buckets, current, previous, rows, jobs: open.length, progress,
    requested: shown.filter((d) => inRange(d.job.approved_date, range.start, range.end)).reduce((n, d) => n + hcOf(d.job), 0),
    units: [...unitMap.values()].sort((a, b) => b.remaining - a.remaining || b.hc - a.hc),
    newApplicants: delta(current.newApplicants, previous.newApplicants),
    hires: delta(current.hired, previous.hired),
    hiresClosedJobs: summarizeRange(data.filter((d) => !ACTIVE_JOB.has(d.job.status)).flatMap((d) => d.events), range.start, range.end).hired,
    activeCandidates: open.reduce((n, r) => n + r.active, 0), lateFeedback,
    timeToHire: { now: avg(durations(range.start, range.end)), before: avg(durations(range.prevStart, range.prevEnd)) },
    funnel: funnel(current, previous), stops: stops(current),
    risks: data.map((d) => riskOf(d, now)).filter((r): r is RiskJob => r != null).sort((a, b) => b.score - a.score),
  };
}

/* ---------- Story: conclusion, problems, actions (rule-based, from the numbers above) ---------- */
export type Problem =
  | { kind: "newDrop"; pct: number } | { kind: "feedback"; count: number }
  | { kind: "funnel"; step: FunnelStep["key"]; now: number; before: number } | { kind: "market"; count: number; total: number };
export function problems(r: Report): Problem[] {
  const out: Problem[] = [];
  if (r.newApplicants.pct != null && r.newApplicants.before >= MIN_TREND && r.newApplicants.pct <= -20) out.push({ kind: "newDrop", pct: -r.newApplicants.pct });
  if (r.lateFeedback > 0) out.push({ kind: "feedback", count: r.lateFeedback });
  const worst = bottleneck(r.funnel);
  if (worst && worst.diff != null && worst.diff <= -10) out.push({ kind: "funnel", step: worst.key, now: worst.now ?? 0, before: worst.before ?? 0 });
  const total = r.stops.reduce((n, s) => n + s.count, 0), market = r.stops.filter((s) => s.market).reduce((n, s) => n + s.count, 0);
  if (total >= 5 && market / total >= 0.3) out.push({ kind: "market", count: market, total });
  return out;
}
export function bottleneck(steps: FunnelStep[]): FunnelStep | null {
  const known = steps.filter((s) => s.diff != null);
  if (known.length) return known.reduce((a, b) => ((b.diff ?? 0) < (a.diff ?? 0) ? b : a));
  const rated = steps.filter((s) => s.now != null);
  return rated.length ? rated.reduce((a, b) => ((b.now ?? 0) < (a.now ?? 0) ? b : a)) : null;
}

export type Action = { kind: RiskKind; jobs: Job[]; count: number };
export function actions(r: Report): Action[] {
  const order: RiskKind[] = ["feedback", "offerExpiring", "noInterview", "noNew"];
  return order.map((kind) => {
    const jobs = r.risks.filter((x) => x.kinds.includes(kind)).map((x) => x.job);
    const count = kind === "feedback" ? r.risks.reduce((n, x) => n + x.feedback, 0) : jobs.length;
    return { kind, jobs, count };
  }).filter((a) => a.jobs.length).slice(0, 3);
}

/* ---------- CSV (appendix) ---------- */
const cell = (v: unknown) => { const s = String(v ?? ""); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function reportCsv(r: Report, en: boolean): string {
  const head = en ? ["Job", "Code", "Department", "Status", "HC", "Hired", "Waiting onboard", "Remaining", "Active candidates", "Days open"]
    : ["Job", "Mã", "Phòng ban", "Trạng thái", "HC", "Hired", "Chờ onboard", "Còn lại", "Ứng viên đang xử lý", "Số ngày đang tuyển"];
  const lines = r.rows.map((x) => [x.job.title, x.job.job_code, x.job.business_unit, x.job.status, x.hc, x.hired, x.waiting, x.remaining, x.active, x.openDays ?? ""].map(cell).join(","));
  return "﻿" + [head.join(","), ...lines].join("\n");
}

/* ---------- Department comparison (Head view, Peter 2026-12-09) ---------- */
export type DepartmentRow = {
  unit: string; jobs: number; hc: number; remaining: number;
  /** Average days the department's live Jobs have been open (since approval). */
  aging: number | null;
  newApplicants: Delta; interviewed: Delta; offers: Delta; hires: Delta;
  /** HC of Jobs approved in the period, and hires in the period against it (plan attainment, %). */
  requested: number; attainment: number | null;
  /** Offers sent in the period that the candidate answered: accepted / (accepted + declined + expired), %. */
  offerAccept: number | null; offersDecided: number;
  /** Average days from Job approval to hire, hires in the period. */
  timeToFill: number | null;
};
const DECIDED_OFFER = new Set(["ACCEPTED", "DECLINED", "EXPIRED"]);
function departmentRow(unit: string, rows: JobData[], now: Date, period: Period): DepartmentRow {
  const r = buildReport(rows, now, period);
  const live = r.rows.filter((x) => ACTIVE_JOB.has(x.job.status) && x.openDays != null).map((x) => x.openDays as number);
  const sent = rows.flatMap((d) => d.events).filter((e) => e.kind === "OFFER" && inRange(e.at, r.range.start, r.range.end));
  const decided = sent.filter((e) => DECIDED_OFFER.has(e.outcome ?? ""));
  const accepted = decided.filter((e) => e.outcome === "ACCEPTED").length;
  return {
    unit, jobs: r.jobs, hc: r.progress.hc, remaining: r.progress.remaining,
    aging: live.length ? Math.round(live.reduce((a, b) => a + b, 0) / live.length) : null,
    newApplicants: r.newApplicants, hires: r.hires,
    interviewed: delta(r.current.interviewed, r.previous.interviewed),
    offers: delta(r.current.offers, r.previous.offers),
    requested: r.requested, attainment: r.requested ? Math.round((r.hires.now / r.requested) * 100) : null,
    offerAccept: decided.length ? Math.round((accepted / decided.length) * 100) : null, offersDecided: decided.length,
    timeToFill: r.timeToHire.now,
  };
}
/** Each department's period vs the same elapsed part of the previous period, same counting as the report. */
export function departmentCompare(data: JobData[], now: Date, period: Period): DepartmentRow[] {
  const byUnit = new Map<string, JobData[]>();
  for (const d of data) byUnit.set(unitOf(d.job), [...(byUnit.get(unitOf(d.job)) ?? []), d]);
  return [...byUnit].map(([unit, rows]) => departmentRow(unit, rows, now, period))
    .filter((u) => u.jobs || u.requested || u.hires.now || u.hires.before || u.newApplicants.now || u.newApplicants.before || u.offers.now || u.interviewed.now)
    .sort((a, b) => b.hires.now - a.hires.now || b.remaining - a.remaining || a.unit.localeCompare(b.unit));
}
/** Same numbers for all departments together (the Total row). */
export const departmentTotal = (data: JobData[], now: Date, period: Period) => departmentRow("__total__", data, now, period);

/* ---------- Talent scarcity (Peter 2026-12-09): where hiring is hard, replaces stop reasons on the report ---------- */
const SCARCITY_ORDER = ["Niche", "Common"];
/** Same numbers as the department table, grouped by the Job's talent scarcity (unset Jobs in their own row, last). */
export function scarcityCompare(data: JobData[], now: Date, period: Period): DepartmentRow[] {
  const keyOf = (j: Job) => j.talent_scarcity?.trim() || UNSET;
  const byKey = new Map<string, JobData[]>();
  for (const d of data) byKey.set(keyOf(d.job), [...(byKey.get(keyOf(d.job)) ?? []), d]);
  const rank = (k: string) => (k === UNSET ? 99 : SCARCITY_ORDER.indexOf(k) < 0 ? 50 : SCARCITY_ORDER.indexOf(k));
  return [...byKey].map(([key, rows]) => departmentRow(key, rows, now, period))
    .filter((u) => u.jobs || u.requested || u.hires.now || u.hires.before)
    .sort((a, b) => rank(a.unit) - rank(b.unit) || a.unit.localeCompare(b.unit));
}

/* ---------- Hiring channels (Peter 2026-12-09): where new candidates and hires come from ---------- */
export type SourceRow = { source: string; newApplicants: Delta; hires: Delta; share: number };
/** Source of an application = its NEW event's detail (applications.source). Unknown when missing. */
export function sourceCompare(data: JobData[], now: Date, period: Period): SourceRow[] {
  const range = periodRange(period, now);
  const events = data.flatMap((d) => d.events);
  const sourceOf = new Map<string, string>();
  for (const e of events) if (e.kind === "NEW") sourceOf.set(e.application_id, e.detail?.trim() || UNSET);
  const count = (kind: "NEW" | "HIRED", a: Date, b: Date) => {
    const out = new Map<string, number>();
    for (const e of events) if (e.kind === kind && inRange(e.at, a, b)) {
      const s = sourceOf.get(e.application_id) ?? UNSET;
      out.set(s, (out.get(s) ?? 0) + 1);
    }
    return out;
  };
  const nNow = count("NEW", range.start, range.end), nBefore = count("NEW", range.prevStart, range.prevEnd);
  const hNow = count("HIRED", range.start, range.end), hBefore = count("HIRED", range.prevStart, range.prevEnd);
  const total = [...nNow.values()].reduce((x, y) => x + y, 0);
  const keys = new Set([...nNow.keys(), ...nBefore.keys(), ...hNow.keys(), ...hBefore.keys()]);
  return [...keys].map((source) => ({
    source,
    newApplicants: delta(nNow.get(source) ?? 0, nBefore.get(source) ?? 0),
    hires: delta(hNow.get(source) ?? 0, hBefore.get(source) ?? 0),
    share: total ? Math.round(((nNow.get(source) ?? 0) / total) * 100) : 0,
  })).sort((a, b) => b.hires.now - a.hires.now || b.newApplicants.now - a.newApplicants.now || a.source.localeCompare(b.source));
}
export const OTHER_SOURCE = "__other__";
/** Top sources by hires then new candidates; the rest (and unknown) folded into one "Other" row. */
export function topSources(rows: SourceRow[], limit = 5): SourceRow[] {
  const known = rows.filter((r) => r.source !== UNSET);
  const head = known.slice(0, limit);
  const rest = [...known.slice(limit), ...rows.filter((r) => r.source === UNSET)];
  if (!rest.length) return head;
  const sum = (f: (r: SourceRow) => Delta) => delta(rest.reduce((n, r) => n + f(r).now, 0), rest.reduce((n, r) => n + f(r).before, 0));
  return [...head, { source: OTHER_SOURCE, newApplicants: sum((r) => r.newApplicants), hires: sum((r) => r.hires), share: rest.reduce((n, r) => n + r.share, 0) }];
}
