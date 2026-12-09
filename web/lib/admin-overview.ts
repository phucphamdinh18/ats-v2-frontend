/**
 * Admin-only overview (Home "Không gian toàn tổ chức" + Admin part of the recruitment report).
 * One read-only RPC, ats_admin_overview, that only an ADMIN can call (TEST SQL ats-fixes/admin_overview_20261209.sql).
 * Other roles never call it, so their access is unchanged.
 */
import { getClient } from "./supabase";
import type { Job } from "./policy";

export type NudgeKind = "SCREEN_LATE" | "INTERVIEW_UNSCHEDULED" | "FEEDBACK_LATE" | "OFFER_APPROVAL" | "JOB_APPROVAL";
export type Nudge = {
  holder_id: string; holder_name: string | null; holder_role: "TA" | "HM" | "INTERVIEWER" | "APPROVER";
  kind: NudgeKind; job_id: string; job_title: string | null; count: number; oldest_days: number;
};
export type TaRow = {
  user_id: string; name: string | null; primary_jobs: number; jobs: number; gap: number; active: number;
  late_screen: number; interviews: number; offers: number; hired: number; days_to_hire: number | null;
};
export type HmRow = { user_id: string; name: string | null; jobs: number; hc: number; gap: number; waiting: number; late_feedback: number };
export type ApproverRow = {
  user_id: string; name: string | null; kind: "OFFER" | "JOB"; decided: number;
  avg_wait_days: number | null; pending: number; oldest_pending_days: number | null;
};
export type AdminOverview = {
  generated_at: string;
  job_people: { job_id: string; ta: string[]; hm: string[] }[];
  people: Record<string, string>;
  tas: TaRow[];
  hms: HmRow[];
  totals: Omit<TaRow, "user_id" | "name" | "primary_jobs">;
  approvers: ApproverRow[];
  nudges: Nudge[];
  admin: {
    access_requests: number; access_oldest_days: number | null;
    no_primary_ta: { job_id: string; title: string; status: string; tas: number }[];
    drafts_not_sent: { job_id: string; title: string; age_days: number }[];
    failed_emails: number; failed_email_last: string | null;
  };
};

export async function adminOverview(from: Date, to: Date): Promise<AdminOverview> {
  const { data, error } = await getClient().rpc("ats_admin_overview", { p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw new Error(error.message);
  return data as AdminOverview;
}

/** Late work grouped by the person holding it, most overdue first. */
export type HolderGroup = { holder_id: string; name: string; role: Nudge["holder_role"]; items: Nudge[]; count: number; oldest_days: number };
export function groupNudges(nudges: Nudge[], unknown: string): HolderGroup[] {
  const by = new Map<string, HolderGroup>();
  for (const n of nudges) {
    const g = by.get(n.holder_id) ?? { holder_id: n.holder_id, name: n.holder_name || unknown, role: n.holder_role, items: [], count: 0, oldest_days: 0 };
    g.items.push(n); g.count += n.count; g.oldest_days = Math.max(g.oldest_days, n.oldest_days);
    by.set(n.holder_id, g);
  }
  return [...by.values()]
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => b.oldest_days - a.oldest_days) }))
    .sort((a, b) => b.oldest_days - a.oldest_days || b.count - a.count || a.name.localeCompare(b.name));
}

/** HC filled = hired + accepted offers waiting to onboard (same rule as the report and the DB guards). */
export function jobProgress(job: Job) {
  const hc = Math.max(1, job.headcount ?? 1);
  const hired = Math.min(hc, job.metrics?.hired_count ?? 0);
  const waiting = Math.min(hc - hired, job.metrics?.accepted_count ?? 0);
  return { hc, hired, waiting, remaining: hc - hired - waiting };
}

export function orgTiles(jobs: Job[]) {
  const live = jobs.filter((j) => j.status === "OPEN" || j.status === "ON_HOLD");
  const sum = (f: (j: Job) => number) => live.reduce((n, j) => n + f(j), 0);
  return {
    open: jobs.filter((j) => j.status === "OPEN").length,
    onHold: jobs.filter((j) => j.status === "ON_HOLD").length,
    drafts: jobs.filter((j) => j.status === "DRAFT").length,
    hc: sum((j) => jobProgress(j).hc),
    remaining: sum((j) => jobProgress(j).remaining),
    waiting: sum((j) => jobProgress(j).waiting),
    hired: sum((j) => jobProgress(j).hired),
    active: sum((j) => j.metrics?.active_count ?? ((j.metrics?.new_count ?? 0) + (j.metrics?.screening_count ?? 0) + (j.metrics?.interview_count ?? 0))),
    newCount: sum((j) => j.metrics?.new_count ?? 0),
  };
}

/** Jobs a TA or HM filter keeps. "ALL" keeps every Job. */
export function jobsForPerson(overview: AdminOverview | null, ta: string, hm: string): Set<string> | null {
  if (!overview || (ta === "ALL" && hm === "ALL")) return null;
  return new Set(overview.job_people
    .filter((p) => (ta === "ALL" || p.ta.includes(ta)) && (hm === "ALL" || p.hm.includes(hm)))
    .map((p) => p.job_id));
}
