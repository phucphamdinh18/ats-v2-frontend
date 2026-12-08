/**
 * Recruitment report built from ATS data only (no Excel rules).
 * Weekly numbers reuse summarizeWeek, the same counting as Pipeline › Theo tuần.
 * Story structure: conclusion first (title), evidence (KPIs, charts), next steps (risk Jobs, actions).
 */
import type { Job } from "./policy";
import {
  addWeeks, filledCount, reasonLabel, summarizeWeek, weekStart,
  type ActivityEvent, type ApplicationState, type WeekStats,
} from "./application-outcomes";

export const UNSET = "__unset__";
export const ACTIVE_JOB = new Set(["OPEN", "ON_HOLD"]);
export const WEEKS = 8;
export const FEEDBACK_DAYS = 3;
export const NO_NEW_DAYS = 14;
export const OFFER_EXPIRY_DAYS = 3;
export const LONG_OPEN_DAYS = 60;
/** Below these sizes a % change or a ratio is noise, so the report shows counts instead. */
export const MIN_TREND = 10;
export const MIN_RATIO = 3;
const DAY = 86_400_000;

export type JobData = { job: Job; states: ApplicationState[]; events: ActivityEvent[] };
export const unitOf = (job: Job) => job.business_unit?.trim() || UNSET;
export const hcOf = (job: Job) => (job.headcount != null && job.headcount >= 1 ? Math.trunc(job.headcount) : 1);

/** Range of activity to load: the 8 report weeks, current week included. */
export function reportRange(now: Date) {
  const current = weekStart(now);
  return { from: addWeeks(current, -(WEEKS - 1)), to: addWeeks(current, 1), current };
}

/** Jobs whose activity is needed: active Jobs plus Jobs closed inside the range. */
export function jobsInScope(jobs: Job[], from: Date, unit: string): Job[] {
  return jobs.filter((job) => job.status !== "DRAFT"
    && (unit === "ALL" || unitOf(job) === unit)
    && (ACTIVE_JOB.has(job.status) || !job.closed_date || new Date(job.closed_date).getTime() >= from.getTime()));
}

export type JobProgress = { hc: number; hired: number; waiting: number; remaining: number };
export function jobProgress(job: Job, states: ApplicationState[]): JobProgress {
  const hc = hcOf(job);
  const hired = Math.min(hc, states.filter((s) => s.stage === "HIRED").length);
  const filled = Math.min(hc, filledCount(states));
  return { hc, hired, waiting: filled - hired, remaining: hc - filled };
}

export type Delta = { now: number; before: number; diff: number; pct: number | null };
const delta = (now: number, before: number): Delta => ({ now, before, diff: now - before, pct: before ? Math.round(((now - before) / before) * 100) : null });
const sum = (weeks: WeekStats[], key: "newApplicants" | "screened" | "interviewed" | "offers" | "hired") => weeks.reduce((n, w) => n + w[key], 0);

export type FunnelStep = { key: "screen" | "interview" | "offer" | "hire"; now: number | null; before: number | null; diff: number | null };
const ratio = (a: number, b: number) => (b >= MIN_RATIO ? Math.min(100, Math.round((a / b) * 100)) : null);
function funnel(recent: WeekStats[], earlier: WeekStats[]): FunnelStep[] {
  const pairs: [FunnelStep["key"], "screened" | "interviewed" | "offers" | "hired", "newApplicants" | "screened" | "interviewed" | "offers"][] = [
    ["screen", "screened", "newApplicants"], ["interview", "interviewed", "screened"], ["offer", "offers", "interviewed"], ["hire", "hired", "offers"],
  ];
  return pairs.map(([key, a, b]) => {
    const now = ratio(sum(recent, a), sum(recent, b)), before = ratio(sum(earlier, a), sum(earlier, b));
    return { key, now, before, diff: now != null && before != null ? now - before : null };
  });
}

export type StopRow = { key: string; count: number; market: boolean };
const MARKET = new Set(["SALARY_MISMATCH", "COMPENSATION", "ACCEPTED_OTHER_OFFER", "OFFER_DECLINED"]);
function stops(recent: WeekStats[]): StopRow[] {
  const counts = new Map<string, number>();
  for (const w of recent) for (const [k, n] of [...w.rejectReasons, ...w.withdrawReasons]) {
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
export type RiskJob = {
  job: Job; remaining: number; openDays: number | null; feedback: number; feedbackDays: number;
  kinds: RiskKind[]; score: number;
};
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
  weeks: WeekStats[]; jobs: number; progress: JobProgress; units: UnitRow[];
  newApplicants: Delta; hires: Delta; activeCandidates: number; lateFeedback: number;
  timeToHire: { now: number | null; before: number | null };
  funnel: FunnelStep[]; stops: StopRow[]; risks: RiskJob[];
  /** Per active Job rows for the appendix. */
  rows: ({ job: Job; openDays: number | null; active: number } & JobProgress)[];
};

export function buildReport(data: JobData[], now: Date): Report {
  const { from } = reportRange(now);
  const events = data.flatMap((d) => d.events);
  const weeks = Array.from({ length: WEEKS }, (_, i) => summarizeWeek(events, addWeeks(from, i)));
  const earlier = weeks.slice(0, WEEKS / 2), recent = weeks.slice(WEEKS / 2);
  const active = data.filter((d) => ACTIVE_JOB.has(d.job.status));
  const rows = active.map((d) => ({ job: d.job, openDays: daysSince(d.job.approved_date, now), active: d.states.filter((s) => s.status === "ACTIVE" && s.stage !== "HIRED").length, ...jobProgress(d.job, d.states) }));
  const progress = rows.reduce((t, r) => ({ hc: t.hc + r.hc, hired: t.hired + r.hired, waiting: t.waiting + r.waiting, remaining: t.remaining + r.remaining }), { hc: 0, hired: 0, waiting: 0, remaining: 0 });
  const unitMap = new Map<string, UnitRow>();
  for (const r of rows) {
    const key = unitOf(r.job), u = unitMap.get(key) ?? { unit: key, hc: 0, hired: 0, waiting: 0, remaining: 0 };
    unitMap.set(key, { unit: key, hc: u.hc + r.hc, hired: u.hired + r.hired, waiting: u.waiting + r.waiting, remaining: u.remaining + r.remaining });
  }
  const half = addWeeks(from, WEEKS / 2).getTime();
  const durations = (inRecent: boolean) => data.flatMap((d) => {
    if (!d.job.approved_date) return [];
    const approved = new Date(d.job.approved_date).getTime();
    return d.events.filter((e) => e.kind === "HIRED" && (new Date(e.at).getTime() >= half) === inRecent)
      .map((e) => Math.max(0, Math.round((new Date(e.at).getTime() - approved) / DAY)));
  });
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const lateFeedback = active.reduce((n, d) => n + d.states.filter((s) => s.status === "ACTIVE" && s.awaiting_feedback && (daysSince(s.last_interview_at, now) ?? 0) > FEEDBACK_DAYS).length, 0);
  return {
    weeks, jobs: rows.length, progress, rows,
    units: [...unitMap.values()].sort((a, b) => b.remaining - a.remaining || b.hc - a.hc),
    newApplicants: delta(sum(recent, "newApplicants"), sum(earlier, "newApplicants")),
    hires: delta(sum(recent, "hired"), sum(earlier, "hired")),
    activeCandidates: rows.reduce((n, r) => n + r.active, 0), lateFeedback,
    timeToHire: { now: avg(durations(true)), before: avg(durations(false)) },
    funnel: funnel(recent, earlier), stops: stops(recent),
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
