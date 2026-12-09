import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { Job } from "../lib/policy";
import type { ActivityEvent, ApplicationState } from "../lib/application-outcomes";
import { actions, buildReport, chunks, periodRange, problems, reportCsv } from "../lib/recruitment-report";

const NOW = new Date("2026-12-09T03:00:00Z"); // Wed, week 50 in GMT+7
const DAY = 86_400_000;
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
const job = (id: string, extra: Partial<Job> = {}): Job => ({ id, job_code: id, title: `Job ${id}`, status: "OPEN", business_unit: "ENG", headcount: 2, approved_date: "2026-10-01", ...extra });
const state = (id: string, extra: Partial<ApplicationState> = {}): ApplicationState => ({
  application_id: id, status: "ACTIVE", stage: "SCREEN", outcome_reason: null, outcome_note: null, closed_from_stage: null, closed_round: null, closed_at: null,
  interview_round: 0, next_interview_at: null, awaiting_feedback: false, last_interview_at: null, offer_status: null, offer_expires_at: null, ...extra,
});
const ev = (app: string, kind: ActivityEvent["kind"], days: number, outcome: string | null = null): ActivityEvent => ({ at: ago(days), application_id: app, candidate_name: app, kind, round: 1, outcome, detail: null });

const data = [
  { job: job("a"), states: [state("1", { stage: "HIRED" }), state("2", { stage: "INTERVIEW", awaiting_feedback: true, last_interview_at: ago(5) }), state("3", { stage: "INTERVIEW", offer_status: "ACCEPTED" })],
    events: [ev("1", "NEW", 50), ev("1", "MOVED_SCREEN", 45), ev("1", "INTERVIEW_HELD", 40), ev("1", "OFFER", 38, "ACCEPTED"), ev("1", "HIRED", 3),
      ev("2", "NEW", 20), ev("2", "MOVED_SCREEN", 18), ev("2", "INTERVIEW_HELD", 5), ev("4", "NEW", 40), ev("5", "NEW", 45), ev("6", "NEW", 30),
      ev("4", "REJECTED", 2, "SALARY_MISMATCH"), ev("5", "WITHDRAWN", 4, "ACCEPTED_OTHER_OFFER")] },
  { job: job("b", { business_unit: "FIN", headcount: 1 }), states: [], events: [] },
];

afterEach(cleanup);

it("counts filled HC as hired plus accepted offers, capped by headcount", () => {
  const r = buildReport(data, NOW);
  expect(r.progress).toEqual({ hc: 3, hired: 1, waiting: 1, remaining: 1 });
  expect(r.units.map((u) => [u.unit, u.remaining])).toEqual([["FIN", 1], ["ENG", 0]]);
});

it("week view uses the Pipeline weekly counting and compares with the same days last week", () => {
  const r = buildReport(data, NOW, "week");
  expect(r.buckets).toHaveLength(8);
  expect(r.buckets[7].bucket.start.getTime()).toBe(periodRange("week", NOW).start.getTime());
  expect(r.hires.now).toBe(0);
  expect(r.buckets[6].hired).toBe(1); // hired Sun 6/12, last week's column
  expect(r.hires.before).toBe(0); // the comparison only covers Mon 30/11 → Wed 2/12, the same elapsed days
});

it("year view groups by month and compares year-to-date with the same days last year", () => {
  const r = buildReport(data, NOW, "year");
  expect(r.buckets.map((b) => b.bucket.kind)).toEqual(Array(12).fill("month"));
  const range = periodRange("year", NOW);
  expect(range.start.toISOString()).toBe("2025-12-31T17:00:00.000Z");
  expect(range.prevEnd.getTime() - range.prevStart.getTime()).toBe(NOW.getTime() - range.start.getTime());
  expect(r.hires.now).toBe(1);
  expect(r.newApplicants.now).toBe(5);
  expect(r.timeToHire.now).toBe(Math.round((NOW.getTime() - 3 * DAY - new Date("2026-10-01").getTime()) / DAY));
});

it("splits long ranges into calls the activity RPC accepts", () => {
  const range = periodRange("year", NOW);
  const parts = chunks(range.from, range.to);
  expect(parts.length).toBe(3);
  expect(parts.every(([a, b]) => b.getTime() - a.getTime() <= 360 * DAY)).toBe(true);
  expect(parts[parts.length - 1][1].getTime()).toBe(range.to.getTime());
});

it("flags risk Jobs and builds problems and actions from ATS rules", () => {
  const r = buildReport(data, NOW, "week");
  expect(r.lateFeedback).toBe(1);
  expect(r.risks.map((x) => [x.job.id, x.kinds])).toEqual([["b", ["noNew"]]]);
  const kinds = problems(r).map((p) => p.kind);
  expect(kinds).not.toContain("newDrop"); // 4 → 1 is too small a sample for a % alert
  expect(kinds).toContain("feedback");
  expect(r.stops.every((s) => s.market)).toBe(true);
  expect(actions(r).map((a) => a.kind)).toEqual(["noNew"]);
});

it("neutralises formulas in the CSV", () => {
  const r = buildReport([{ job: job("x", { title: "=HYPERLINK()" }), states: [], events: [] }], NOW);
  expect(reportCsv(r, false)).toContain("'=HYPERLINK()");
});

it("renders a conclusion-first report", async () => {
  vi.resetModules();
  vi.doMock("../lib/application-outcomes", async (orig) => ({
    ...(await orig<typeof import("../lib/application-outcomes")>()),
    listApplicationStates: vi.fn(async (id: string) => data.find((d) => d.job.id === id)?.states ?? []),
    listJobActivity: vi.fn(async (id: string) => data.find((d) => d.job.id === id)?.events ?? []),
  }));
  const { default: RecruitmentReport } = await import("../components/recruitment-report");
  const { LanguageProvider } = await import("../components/language");
  render(<LanguageProvider><RecruitmentReport jobs={data.map((d) => d.job)}/></LanguageProvider>);
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/HC trên 2 Job đang tuyển/));
  expect(screen.getByText("Bối cảnh")).toBeTruthy();
  expect(screen.queryByText(/Excel/)).toBeNull();
});

it("shows the Admin section and filters the report by TA only for Admin", async () => {
  vi.resetModules();
  vi.doMock("../lib/application-outcomes", async (orig) => ({
    ...(await orig<typeof import("../lib/application-outcomes")>()),
    listApplicationStates: vi.fn(async (id: string) => data.find((d) => d.job.id === id)?.states ?? []),
    listJobActivity: vi.fn(async (id: string) => data.find((d) => d.job.id === id)?.events ?? []),
  }));
  const overview = vi.fn(async () => ({
    generated_at: NOW.toISOString(), people: { t1: "TA One", t2: "TA Two" },
    job_people: [{ job_id: "a", ta: ["t1"], hm: [] }, { job_id: "b", ta: ["t2"], hm: [] }],
    tas: [{ user_id: "t1", name: "TA One", primary_jobs: 1, jobs: 1, gap: 0, active: 1, late_screen: 4, interviews: 1, offers: 1, hired: 1, days_to_hire: 47 },
      { user_id: "t2", name: "TA Two", primary_jobs: 1, jobs: 1, gap: 1, active: 0, late_screen: 0, interviews: 0, offers: 0, hired: 0, days_to_hire: null }],
    hms: [], totals: { jobs: 2, gap: 1, active: 1, late_screen: 4, interviews: 1, offers: 1, hired: 1, days_to_hire: 47 },
    approvers: [{ user_id: "ap", name: "Approver A", kind: "OFFER", decided: 2, avg_wait_days: 4.5, pending: 0, oldest_pending_days: null }],
    nudges: [], admin: { access_requests: 0, access_oldest_days: null, no_primary_ta: [], drafts_not_sent: [], failed_emails: 0, failed_email_last: null },
  }));
  vi.doMock("../lib/admin-overview", async (orig) => ({ ...(await orig<typeof import("../lib/admin-overview")>()), adminOverview: overview }));
  const { default: RecruitmentReport } = await import("../components/recruitment-report");
  const { LanguageProvider } = await import("../components/language");
  const { fireEvent, within } = await import("@testing-library/react");
  const view = render(<LanguageProvider><RecruitmentReport jobs={data.map((d) => d.job)}/></LanguageProvider>);
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeTruthy());
  expect(screen.queryByText("Theo người phụ trách")).toBeNull();
  expect(overview).not.toHaveBeenCalled();
  view.unmount();
  render(<LanguageProvider><RecruitmentReport jobs={data.map((d) => d.job)} admin/></LanguageProvider>);
  const section = await screen.findByRole("region", { name: "Theo người phụ trách" });
  expect(within(section).getByText("TA One")).toBeTruthy();
  expect(screen.queryByText("Thời gian chờ duyệt")).toBeNull();
  expect(screen.getByRole("button", { name: "Xuất PDF" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("TA"), { target: { value: "t2" } });
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Theo người phụ trách" })).queryByText("TA One")).toBeNull());
});

it("lists every department in the report, closed Jobs included", async () => {
  vi.resetModules();
  vi.doMock("../lib/application-outcomes", async (orig) => ({
    ...(await orig<typeof import("../lib/application-outcomes")>()),
    listApplicationStates: vi.fn(async () => []),
    listJobActivity: vi.fn(async () => []),
  }));
  const { default: RecruitmentReport } = await import("../components/recruitment-report");
  const { LanguageProvider } = await import("../components/language");
  const closed = job("c", { status: "CLOSED", business_unit: "OPS", closed_date: new Date().toISOString().slice(0, 10) });
  render(<LanguageProvider><RecruitmentReport jobs={[job("a"), closed]}/></LanguageProvider>);
  await waitFor(() => expect(screen.getByRole("option", { name: "OPS" })).toBeTruthy());
  expect(screen.getByRole("option", { name: "ENG" })).toBeTruthy();
});
