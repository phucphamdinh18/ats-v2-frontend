// The report screen was replaced by Dashboard tuyển dụng (2026-12-10); these tests cover the shared calculations it still uses.
import { afterEach, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import type { Job } from "../lib/policy";
import type { ActivityEvent, ApplicationState } from "../lib/application-outcomes";
import { actions, buildReport, chunks, departmentCompare, periodRange, scarcityCompare, problems, reportCsv, sourceCompare, topSources, OTHER_SOURCE, UNSET } from "../lib/recruitment-report";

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

it("departmentCompare counts each department's period against the previous one", () => {
  const rows = departmentCompare(data, NOW, "year");
  const eng = rows.find((r) => r.unit === "ENG")!;
  expect(eng.hires.now).toBe(1);
  expect(eng.newApplicants.now).toBeGreaterThan(0);
  expect(rows.find((r) => r.unit === "FIN")!.remaining).toBe(1);
  expect(eng.aging).toBe(Math.floor((NOW.getTime() - new Date("2026-10-01").getTime()) / DAY));
});

it("sourceCompare counts new candidates and hires per source, with the previous period", () => {
  const withSource = data.map((d) => ({ ...d, events: d.events.map((e) => (e.kind === "NEW" ? { ...e, detail: e.application_id === "1" ? "LinkedIn" : null } : e)) }));
  const rows = sourceCompare(withSource, NOW, "year");
  const linked = rows.find((r) => r.source === "LinkedIn")!;
  expect(linked.newApplicants.now).toBe(1);
  expect(linked.hires.now).toBe(1);
  expect(rows[0].source).toBe("LinkedIn");
  expect(rows.find((r) => r.source === UNSET)!.newApplicants.now).toBe(4);
});

it("departmentCompare adds plan attainment, offer acceptance and time to fill", () => {
  const eng = departmentCompare(data, NOW, "year").find((r) => r.unit === "ENG")!;
  expect(eng.offerAccept).toBe(100);
  expect(eng.timeToFill).not.toBeNull();
  const reqJob = { ...data[0], job: { ...data[0].job, approved_date: "2026-03-01" } };
  const r = departmentCompare([reqJob], NOW, "year")[0];
  expect(r.requested).toBe(2);
  expect(r.attainment).toBe(50);
});

it("topSources keeps five sources and folds the rest and unknown into Other", () => {
  const d = (now: number) => ({ now, before: 0, diff: now, pct: null });
  const rows = ["A", "B", "C", "D", "E", "F", UNSET].map((source, i) => ({ source, newApplicants: d(10 - i), hires: d(0), share: 10 }));
  const top = topSources(rows);
  expect(top).toHaveLength(6);
  expect(top[5].source).toBe(OTHER_SOURCE);
  expect(top[5].newApplicants.now).toBe(5 + 4);
  expect(top[5].share).toBe(20);
});

it("explains this period's hires and the open Jobs' filled HC from one source", () => {
  const closed = { job: job("z", { status: "CLOSED", closed_date: ago(1).slice(0, 10) }), states: [state("9", { stage: "HIRED" })], events: [ev("9", "NEW", 30), ev("9", "HIRED", 2)] };
  const r = buildReport([...data, closed], NOW, "year");
  expect(r.hires.now).toBe(2);
  expect(r.hiresClosedJobs).toBe(1);
});

it("scarcityCompare groups by talent scarcity, Niche first and unclassified last", () => {
  const niche = { ...data[0], job: { ...data[0].job, id: "n", talent_scarcity: "Niche" } };
  const plain = { ...data[0], job: { ...data[0].job, id: "c", talent_scarcity: "Common" } };
  const none = { ...data[0], job: { ...data[0].job, id: "u", talent_scarcity: null } };
  const rows = scarcityCompare([none, plain, niche], NOW, "year");
  expect(rows.map((r) => r.unit)).toEqual(["Niche", "Common", UNSET]);
  expect(rows[0].hc).toBe(niche.job.headcount);
});
