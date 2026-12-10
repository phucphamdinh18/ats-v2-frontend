/**
 * Dashboard tuyển dụng (CEO / Section Head / HRM), Peter 2026-12-10.
 * Replaces the "Báo cáo tuyển dụng" overview. Every number comes from the same ATS data as the report
 * (ats_application_states + ats_job_activity per Job) and the same counting (summarizeRange).
 * The current period is compared with the same elapsed days of the previous period (periodRange).
 */
import type { Job } from "./policy";
import { reasonLabel, summarizeRange, type ActivityEvent, type WeekStats } from "./application-outcomes";
import { ACTIVE_JOB, buildReport, hcOf, periodRange, unitOf, UNSET, type JobData, type Period, type PeriodRange, type Report } from "./recruitment-report";

const DAY = 86_400_000;
export type DashPeriod = Extract<Period, "month" | "quarter" | "year">;
export const DASH_PERIODS: DashPeriod[] = ["month", "quarter", "year"];
/** A Job is "stuck" when nothing moved for this many days. */
export const STUCK_DAYS = 14;

export const sectionOf = (job: Job) => job.section?.trim() || UNSET;
export function filterJobs(data: JobData[], unit: string, section: string): JobData[] {
  return data.filter((d) => (unit === "ALL" || unitOf(d.job) === unit) && (section === "ALL" || sectionOf(d.job) === section));
}

/* ---------- Linked highlighting: every block carries tags, hovering one lights the blocks sharing a tag ---------- */
export type Stage = "new" | "screen" | "interview" | "offer" | "hire";
/** Which funnel stage a stop reason belongs to, so a reason lights its stage and the Jobs stuck there. */
export const REASON_STAGE: Record<string, Stage> = {
  FAILED_CV: "screen", FAILED_PHONE_SCREEN: "screen", NO_RESPONSE: "screen",
  FAILED_INTERVIEW: "interview",
  SALARY_MISMATCH: "offer", COMPENSATION: "offer", ACCEPTED_OTHER_OFFER: "offer", OFFER_DECLINED: "offer",
};
export const reasonTag = (key: string) => `r:${key}`;
export const linked = (a: string[], b: string[]) => a.some((x) => b.includes(x));

/* ---------- Ratio with comparison ---------- */
export type Rate = { num: number; den: number; pct: number | null };
const rate = (num: number, den: number): Rate => ({ num, den, pct: den ? Math.round((num / den) * 100) : null });

/* ---------- HC fill rate at a moment: HC of Jobs live at that moment that are filled (hired or offer accepted) ---------- */
function fillAt(data: JobData[], start: Date, at: Date): Rate {
  let hc = 0, filled = 0;
  for (const d of data) {
    const approved = d.job.approved_date ? new Date(d.job.approved_date).getTime() : null;
    const closed = d.job.closed_date ? new Date(d.job.closed_date).getTime() : null;
    const live = (approved == null ? ACTIVE_JOB.has(d.job.status) : approved < at.getTime()) && (closed == null || closed >= start.getTime());
    if (!live) continue;
    const before = d.events.filter((e) => new Date(e.at).getTime() < at.getTime());
    const done = new Set([...before.filter((e) => e.kind === "HIRED"), ...before.filter((e) => e.kind === "OFFER" && e.outcome === "ACCEPTED")].map((e) => e.application_id));
    hc += hcOf(d.job);
    filled += Math.min(hcOf(d.job), done.size);
  }
  return rate(filled, hc);
}

/** Offers sent in the range that the candidate answered: accepted / (accepted + declined + expired). */
function offerAcceptIn(events: ActivityEvent[], a: Date, b: Date): Rate {
  const sent = events.filter((e) => e.kind === "OFFER" && new Date(e.at) >= a && new Date(e.at) < b);
  const decided = sent.filter((e) => ["ACCEPTED", "DECLINED", "EXPIRED"].includes(e.outcome ?? ""));
  return rate(decided.filter((e) => e.outcome === "ACCEPTED").length, decided.length);
}

/* ---------- Funnel: candidates reaching each stage in the period (one candidate once per stage) ---------- */
export type FunnelRow = { key: Stage; now: number; before: number; conv: number | null; convBefore: number | null };
const STAGE_FIELD: Record<Stage, keyof Pick<WeekStats, "newApplicants" | "screened" | "interviewed" | "offers" | "hired">> = {
  new: "newApplicants", screen: "screened", interview: "interviewed", offer: "offers", hire: "hired",
};
const STAGES: Stage[] = ["new", "screen", "interview", "offer", "hire"];
function funnelRows(cur: WeekStats, prev: WeekStats): FunnelRow[] {
  return STAGES.map((key, i) => {
    const f = STAGE_FIELD[key], p = i ? STAGE_FIELD[STAGES[i - 1]] : null;
    const conv = (s: WeekStats) => (p && s[p] >= 3 ? Math.min(100, Math.round((s[f] / s[p]) * 100)) : null);
    return { key, now: cur[f], before: prev[f], conv: conv(cur), convBefore: conv(prev) };
  });
}

/* ---------- Stop reasons with share and change in share (points) ---------- */
export type StopShare = { key: string; count: number; share: number; before: number | null; stage: Stage | null };
function stopCounts(s: WeekStats): Map<string, number> {
  const m = new Map<string, number>();
  for (const [k, n] of [...s.rejectReasons, ...s.withdrawReasons]) {
    const key = k === "OFFER_DECLINED" ? "OFFER_DECLINED" : k.split(":")[1] || k.split(":")[0];
    m.set(key, (m.get(key) ?? 0) + n);
  }
  return m;
}
function stopShares(cur: WeekStats, prev: WeekStats): StopShare[] {
  const a = stopCounts(cur), b = stopCounts(prev);
  const ta = [...a.values()].reduce((x, y) => x + y, 0), tb = [...b.values()].reduce((x, y) => x + y, 0);
  return [...a].map(([key, count]) => ({
    key, count, share: ta ? Math.round((count / ta) * 100) : 0,
    before: tb ? Math.round(((b.get(key) ?? 0) / tb) * 100) : null,
    stage: REASON_STAGE[key] ?? null,
  })).sort((x, y) => y.count - x.count);
}
export const stopName = (key: string, en: boolean) =>
  key === "OFFER_DECLINED" ? (en ? "Declined offer" : "Từ chối offer") : key === "REJECTED" ? (en ? "Rejected" : "Bị loại") : key === "WITHDRAWN" ? (en ? "Withdrew" : "Ứng viên rút") : reasonLabel(key, en) || key;

/* ---------- Stuck Jobs: open Jobs with HC left, ranked by days without any movement ---------- */
export type StuckKind = "feedback" | "offerApproval" | "offerReply" | "noInterview" | "screening" | "sourcing";
export type StuckJob = {
  job: Job; idleDays: number; remaining: number; hc: number; kind: StuckKind; stage: Stage;
  /** How many candidates the next step is about (e.g. waiting for feedback). */
  count: number; topReason: string | null; tags: string[];
};
const KIND_STAGE: Record<StuckKind, Stage> = { feedback: "interview", noInterview: "interview", offerApproval: "offer", offerReply: "offer", screening: "screen", sourcing: "new" };
function stuckOf(d: JobData, now: Date): StuckJob | null {
  if (d.job.status !== "OPEN") return null;
  const hc = hcOf(d.job);
  const filled = d.states.filter((s) => s.stage === "HIRED" || (s.status === "ACTIVE" && s.offer_status === "ACCEPTED")).length;
  const remaining = Math.max(0, hc - filled);
  if (!remaining) return null;
  const last = Math.max(d.job.approved_date ? new Date(d.job.approved_date).getTime() : 0, ...d.events.map((e) => new Date(e.at).getTime()));
  const idleDays = last ? Math.max(0, Math.floor((now.getTime() - last) / DAY)) : 0;
  const active = d.states.filter((s) => s.status === "ACTIVE" && s.stage !== "HIRED");
  const pick = (): [StuckKind, number] => {
    const fb = active.filter((s) => s.awaiting_feedback);
    if (fb.length) return ["feedback", fb.length];
    const approval = active.filter((s) => s.offer_status === "PENDING" || s.offer_status === "APPROVED");
    if (approval.length) return ["offerApproval", approval.length];
    const reply = active.filter((s) => s.offer_status === "SENT");
    if (reply.length) return ["offerReply", reply.length];
    const iv = active.filter((s) => s.stage === "INTERVIEW" && !s.next_interview_at);
    if (iv.length) return ["noInterview", iv.length];
    const fresh = active.filter((s) => s.stage === "NEW" || s.stage === "SCREENING");
    if (fresh.length) return ["screening", fresh.length];
    return ["sourcing", active.length];
  };
  const [kind, count] = pick();
  const stops = stopCounts(summarizeRange(d.events, new Date(0), now));
  const topReason = [...stops].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const stage = KIND_STAGE[kind];
  return { job: d.job, idleDays, remaining, hc, kind, stage, count, topReason, tags: [stage, ...(topReason ? [reasonTag(topReason)] : []), `job:${d.job.id}`] };
}

/* ---------- HC opened vs hired per bucket (trend) ---------- */
export type TrendBar = { start: Date; kind: "month" | "week"; opened: number; hired: number; current: boolean };

export type Dashboard = {
  range: PeriodRange; report: Report; hasPrev: boolean;
  fill: { now: Rate; before: Rate };
  timeToFill: { now: number | null; before: number | null };
  pipeline: { active: number; jobs: number; newNow: number; newBefore: number };
  offerAccept: { now: Rate; before: Rate };
  funnel: FunnelRow[]; trend: TrendBar[]; opened: { now: number; before: number }; backlog: number;
  stuck: StuckJob[]; stops: StopShare[];
};

export function buildDashboard(data: JobData[], now: Date, period: DashPeriod): Dashboard {
  const report = buildReport(data, now, period);
  const range = report.range;
  const events = data.flatMap((d) => d.events);
  const end = new Date(Math.min(now.getTime(), range.end.getTime()));
  // Yearly view shows months of this year; month view shows the last 6 months, quarter view the last 6 months too, so a trend is visible.
  const months = period === "year" ? 12 : 6;
  const VN = 7 * 3600_000;
  const l = new Date(range.start.getTime() + VN);
  const firstMonth = period === "year" ? 0 : l.getUTCMonth() + (period === "quarter" ? 3 : 1) - months;
  const trend: TrendBar[] = Array.from({ length: months }, (_, i) => {
    const a = new Date(Date.UTC(l.getUTCFullYear(), firstMonth + i, 1) - VN), b = new Date(Date.UTC(l.getUTCFullYear(), firstMonth + i + 1, 1) - VN);
    const opened = data.filter((d) => d.job.approved_date && new Date(d.job.approved_date) >= a && new Date(d.job.approved_date) < b).reduce((n, d) => n + hcOf(d.job), 0);
    return { start: a, kind: "month" as const, opened, hired: summarizeRange(events, a, b).hired, current: a >= range.start && a < range.end };
  }).filter((t) => t.start.getTime() <= now.getTime());
  const openedIn = (a: Date, b: Date) => data.filter((d) => d.job.approved_date && new Date(d.job.approved_date) >= a && new Date(d.job.approved_date) < b).reduce((n, d) => n + hcOf(d.job), 0);
  return {
    range, report, hasPrev: report.previous.events.length > 0,
    fill: { now: fillAt(data, range.start, end), before: fillAt(data, range.prevStart, range.prevEnd) },
    timeToFill: report.timeToHire,
    pipeline: { active: report.activeCandidates, jobs: report.jobs, newNow: report.newApplicants.now, newBefore: report.newApplicants.before },
    offerAccept: { now: offerAcceptIn(events, range.start, range.end), before: offerAcceptIn(events, range.prevStart, range.prevEnd) },
    funnel: funnelRows(report.current, report.previous),
    trend, opened: { now: openedIn(range.start, range.end), before: openedIn(range.prevStart, range.prevEnd) },
    backlog: report.progress.remaining,
    stuck: data.map((d) => stuckOf(d, now)).filter((s): s is StuckJob => s != null).sort((a, b) => b.idleDays - a.idleDays || b.remaining - a.remaining).slice(0, 5),
    stops: stopShares(report.current, report.previous),
  };
}

/** Lowest conversion step this period (ignores the first stage, which has no previous step). */
export function weakestStep(rows: FunnelRow[]): FunnelRow | null {
  const known = rows.filter((r) => r.conv != null);
  return known.length ? known.reduce((a, b) => ((b.conv ?? 101) < (a.conv ?? 101) ? b : a)) : null;
}

