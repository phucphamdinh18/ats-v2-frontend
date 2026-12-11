/**
 * Dashboard tuyển dụng (CEO / Section Head / HRM), Peter 2026-12-10.
 * Replaces the "Báo cáo tuyển dụng" overview. Every number comes from the same ATS data as the report
 * (ats_application_states + ats_job_activity per Job) and the same counting (summarizeRange).
 * The current period is compared with the same elapsed days of the previous period (periodRange).
 */
import type { Job } from "./policy";
import { listApplicationStates, listJobActivity, reasonLabel, summarizeRange, type ActivityEvent, type WeekStats } from "./application-outcomes";
import { ACTIVE_JOB, buildReport, chunks, hcOf, OTHER_SOURCE, periodRange, sourceCompare, topSources, unitOf, UNSET, type JobData, type Period, type PeriodRange, type Report, type SourceRow } from "./recruitment-report";
import { ApiError, getClient } from "./supabase";

const DAY = 86_400_000;
export type DashPeriod = Extract<Period, "month" | "quarter" | "year">;
export const DASH_PERIODS: DashPeriod[] = ["month", "quarter", "year"];
/** A Job is "stuck" when nothing moved for this many days. */
export const STUCK_DAYS = 14;

/** Loads states + activity for each Job, 4 Jobs at a time (ats_job_activity takes at most 400 days per call). */
export async function loadAll(jobs: Job[], from: Date, to: Date, alive: () => boolean): Promise<JobData[]> {
  const out: JobData[] = [];
  let i = 0;
  const worker = async () => {
    while (i < jobs.length && alive()) {
      const job = jobs[i++];
      const [states, ...parts] = await Promise.all([listApplicationStates(job.id), ...chunks(from, to).map(([a, b]) => listJobActivity(job.id, a, b))]);
      out.push({ job, states, events: (parts as ActivityEvent[][]).flat() });
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  return out;
}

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
/** Not a reason to analyse: the seat was filled, or nobody recorded why (Peter 2026-12-10). */
export const NOT_A_REASON = new Set(["POSITION_FILLED", "REJECTED", "WITHDRAWN", ""]);
const realReasons = (m: Map<string, number>) => new Map([...m].filter(([k]) => !NOT_A_REASON.has(k)));
/**
 * Every stopped application falls in exactly one group, so the groups add up to total:
 * notFit (we rejected, with a real reason) + left (candidate withdrew or declined the offer, with a reason)
 * + filled (closed because the Job's HC was filled) + noReason.
 */
export type StopInfo = { total: number; analysed: number; filled: number; noReason: number; notFit: number; left: number; rejected: number; withdrew: number };
function stopInfo(s: WeekStats): StopInfo {
  const all = stopCounts(s), sum = (m: Map<string, number>) => [...m.values()].reduce((x, y) => x + y, 0);
  const real = (m: Map<string, number>) => [...m].filter(([k]) => { const r = k === "OFFER_DECLINED" ? k : k.split(":")[1] || ""; return !NOT_A_REASON.has(r); }).reduce((n, [, c]) => n + c, 0);
  return { total: sum(all), analysed: sum(realReasons(all)), filled: all.get("POSITION_FILLED") ?? 0,
    noReason: (all.get("REJECTED") ?? 0) + (all.get("WITHDRAWN") ?? 0) + (all.get("") ?? 0),
    notFit: real(s.rejectReasons), left: real(s.withdrawReasons), rejected: s.rejected, withdrew: s.withdrew };
}
function stopShares(cur: WeekStats, prev: WeekStats): StopShare[] {
  const a = realReasons(stopCounts(cur)), b = realReasons(stopCounts(prev));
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
  const stops = realReasons(stopCounts(summarizeRange(d.events, new Date(0), now)));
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
  stuck: StuckJob[]; stops: StopShare[]; stopInfo: StopInfo;
  /** Days from Job approval to closing (Jobs closed as filled in the period). */
  timeToClose: { now: number | null; before: number | null; jobs: number };
  channels: ChannelRow[];
};
export type ChannelRow = SourceRow & { conversion: number | null };

const CLOSED_FILLED = new Set(["CLOSED", "FILLED"]);
function closeDays(data: JobData[], a: Date, b: Date): number[] {
  return data.filter((d) => CLOSED_FILLED.has(d.job.status) && d.job.closed_date && d.job.approved_date
    && new Date(d.job.closed_date) >= a && new Date(d.job.closed_date) < b
    && d.events.some((e) => e.kind === "HIRED" || (e.kind === "OFFER" && e.outcome === "ACCEPTED")))
    .map((d) => Math.max(0, Math.round((new Date(d.job.closed_date as string).getTime() - new Date(d.job.approved_date as string).getTime()) / DAY)));
}
const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((x, y) => x + y, 0) / xs.length) : null);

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
    stops: stopShares(report.current, report.previous), stopInfo: stopInfo(report.current),
    timeToClose: { now: mean(closeDays(data, range.start, range.end)), before: mean(closeDays(data, range.prevStart, range.prevEnd)), jobs: closeDays(data, range.start, range.end).length },
    channels: topSources(sourceCompare(data, now, period)).map((r) => ({ ...r, conversion: r.newApplicants.now >= 3 ? Math.round((r.hires.now / r.newApplicants.now) * 100) : null })),
  };
}

/** Lowest conversion step this period (ignores the first stage, which has no previous step). */
export function weakestStep(rows: FunnelRow[]): FunnelRow | null {
  const known = rows.filter((r) => r.conv != null);
  return known.length ? known.reduce((a, b) => ((b.conv ?? 101) < (a.conv ?? 101) ? b : a)) : null;
}


/* ---------- AI / edited text (dashboard_narratives, Edge Function dashboard-ai) ---------- */
export type NarrativeText = { conclusion: string; happening: string; why: string; next: string[]; jobs: { id: string; next: string }[] };
export type Lang = "vi" | "en";
/** Stored text keeps both languages (Peter 2026-12-11: switching VI/EN must switch the summary too). Older rows hold one NarrativeText (Vietnamese). */
export type Bilingual = Partial<Record<Lang, NarrativeText>>;
type Stored = Bilingual | NarrativeText | null | undefined;
export type Narrative = {
  key: string; ai: Stored; ai_model?: string | null; ai_at?: string | null;
  edited: Stored; edited_at?: string | null; edited_by_name?: string | null;
  locked: boolean; locked_at?: string | null; locked_by_name?: string | null;
};
const isText = (x: unknown): x is NarrativeText => !!x && typeof x === "object" && typeof (x as NarrativeText).conclusion === "string";
export function bilingual(x: Stored): Bilingual {
  if (!x) return {};
  if (isText(x)) return { vi: x };
  const out: Bilingual = {};
  if (isText(x.vi)) out.vi = x.vi;
  if (isText(x.en)) out.en = x.en;
  return out;
}
/** Text in the wanted language, else the other language (lang says which one was found). */
export function pickText(x: Stored, want: Lang): { text: NarrativeText; lang: Lang } | null {
  const b = bilingual(x);
  if (b[want]) return { text: b[want]!, lang: want };
  const other: Lang = want === "vi" ? "en" : "vi";
  return b[other] ? { text: b[other]!, lang: other } : null;
}
export const missingLang = (x: Stored) => { const b = bilingual(x); return Object.keys(b).length === 1 ? (b.vi ? "en" : "vi") as Lang : null; };
export const narrativeKey = (period: DashPeriod, start: Date, unit: string, section: string) => `dash:${period}:${start.toISOString().slice(0, 10)}:${unit}:${section}`;
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args);
  if (error) throw new ApiError(error.message, undefined);
  return data as T;
}
export const getNarrative = (key: string) => rpc<Narrative | null>("ats_get_dashboard_narrative", { p_key: key });
export const saveNarrative = (key: string, text: Bilingual | null) => rpc<Narrative>("ats_save_dashboard_narrative", { p_key: key, p_text: text });
export const lockNarrative = (key: string, locked: boolean, text: Bilingual | null) => rpc<Narrative>("ats_lock_dashboard_narrative", { p_key: key, p_locked: locked, p_text: text });
async function invokeAi(body: Record<string, unknown>): Promise<Narrative | null> {
  const { data, error } = await getClient().functions.invoke("dashboard-ai", { body });
  if (error) {
    let message = "Chưa gọi được AI.";
    try { const payload = await error.context?.json(); if (typeof payload?.error === "string") message = payload.error; } catch { /* network */ }
    throw new ApiError(message, error.context?.status);
  }
  return (data as { narrative: Narrative | null }).narrative;
}
/** AI writes Vietnamese and English in one call, from language-neutral facts. */
export const generateNarrative = (key: string, facts: Record<string, unknown>, force = false) => invokeAi({ key, facts, force });
/** Translate the Admin's edited / locked text into the language it is missing (never changes its meaning). */
export const translateNarrative = (key: string) => invokeAi({ key, mode: "translate" });

/** Aggregated numbers only (no candidate names or contact data) for the AI to write from. */
export function narrativeFacts(d: Dashboard, labels: { period: string; previous: string; stage: (s: Stage) => string; reason: (k: string) => string; kind: (s: StuckJob) => string }) {
  return {
    period: labels.period, compared_with: labels.previous, has_previous_data: d.hasPrev,
    hc_fill_rate: { now: d.fill.now, before: d.fill.before },
    time_to_fill_days: d.timeToFill, time_to_close_job_days: { now: d.timeToClose.now, before: d.timeToClose.before, jobs_closed: d.timeToClose.jobs },
    active_candidates: d.pipeline.active, live_jobs: d.pipeline.jobs, new_candidates: { now: d.pipeline.newNow, before: d.pipeline.newBefore },
    offer_accept_rate: d.offerAccept, hc_opened: d.opened, hired: { now: d.report.hires.now, before: d.report.hires.before }, hc_still_open: d.backlog,
    funnel: d.funnel.map((f) => ({ step: labels.stage(f.key), now: f.now, before: f.before, conversion_pct: f.conv, conversion_pct_before: f.convBefore })),
    stop_reasons: d.stops.slice(0, 6).map((s) => ({ reason: labels.reason(s.key), count: s.count, share_pct: s.share, share_pct_before: s.before })),
    stops_without_reason: d.stopInfo.noReason, stops_position_filled: d.stopInfo.filled,
    channels: d.channels.map((c) => ({ source: c.source === UNSET || c.source === OTHER_SOURCE ? "Other / not recorded" : c.source, new_candidates: c.newApplicants.now, hired: c.hires.now, hired_before: c.hires.before, hired_per_new_pct: c.conversion })),
    stuck_jobs: d.stuck.map((s) => ({ id: s.job.id, title: s.job.title, department: s.job.business_unit ?? null, stuck_at: labels.kind(s), idle_days: s.idleDays, candidates_concerned: s.count, hc_filled: s.hc - s.remaining, hc: s.hc, main_stop_reason: s.topReason ? labels.reason(s.topReason) : null })),
  };
}
