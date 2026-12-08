import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { Job } from "../lib/policy";
import type { ActivityEvent, ApplicationState } from "../lib/application-outcomes";
import { actions, buildReport, problems, reportCsv, reportRange } from "../lib/recruitment-report";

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

it("uses the Pipeline weekly counting for 8 weeks and compares 4 vs 4 weeks", () => {
  const r = buildReport(data, NOW);
  expect(r.weeks).toHaveLength(8);
  expect(r.weeks[7].start.getTime()).toBe(reportRange(NOW).current.getTime());
  expect(r.newApplicants).toMatchObject({ now: 1, before: 4 });
  expect(r.hires.now).toBe(1);
  expect(r.timeToHire.now).toBe(Math.round((NOW.getTime() - 3 * DAY - new Date("2026-10-01").getTime()) / DAY));
});

it("flags risk Jobs and builds problems and actions from ATS rules", () => {
  const r = buildReport(data, NOW);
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
