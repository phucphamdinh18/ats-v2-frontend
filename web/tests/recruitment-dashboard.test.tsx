import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import RecruitmentDashboard from "../components/recruitment-dashboard";
import { LanguageProvider } from "../components/language";
import { averageDuration, emptyFilters, groupBy, jobHeadcount, modelKey, remainingPivot, requestedJobs, summarize } from "../lib/recruitment-dashboard";
import type { Job } from "../lib/policy";

const metrics = (hired: number) => ({ total_candidates: 5, new_count: 1, screening_count: 1, interview_count: 2, offer_count: 1, hired_count: hired, rejected_count: 0, source_summary: [] });
const jobs: Job[] = [
  { id: "a", job_code: "A", title: "A", status: "OPEN", section: "MS/ESB", business_unit: "MS/ETA", location: "HCM", level: 51, headcount: 3, talent_supply_model: "HIRING", approved_date: "2026-03-02", metrics: metrics(1) },
  { id: "b", job_code: "B", title: "B", status: "CLOSED", section: "MS/ESB", business_unit: "MS/ETA", location: "Hanoi", level: 52, headcount: 2, talent_supply_model: "HIRING", approved_date: "2026-03-10", closed_date: "2026-04-09", metrics: metrics(1) },
  { id: "c", job_code: "C", title: "C", status: "CANCELLED", section: "SX", business_unit: "SX/BSV", location: "HCM", level: 50, req_date: "2025-11-01", metrics: metrics(0) },
  { id: "d", job_code: "D", title: "D", status: "ON_HOLD", section: "SX", business_unit: "SX/BSV", location: "HCM", level: 50, headcount: 2, talent_supply_model: "INTERN_INTAKE", approved_date: "2026-05-01", metrics: metrics(0) },
  { id: "e", job_code: "E", title: "E", status: "FILLED", business_unit: "BD", location: "HCM", level: 49, headcount: 2, approved_date: "2026-01-01", closed_date: "2026-01-11", metrics: metrics(1) },
  { id: "f", job_code: "F", title: "F", status: "DRAFT", section: "SX", business_unit: "SX/BSV", location: "HCM", level: 50, headcount: 9 },
];
afterEach(cleanup);

it("splits each Job's headcount into recruited, cancelled and remaining", () => {
  expect(jobHeadcount(jobs[0])).toEqual({ requested: 3, recruited: 1, cancelled: 0, remaining: 2, onHold: 0 });
  expect(jobHeadcount(jobs[1])).toMatchObject({ requested: 2, recruited: 1, cancelled: 1, remaining: 0 });
  expect(jobHeadcount(jobs[4])).toMatchObject({ requested: 2, recruited: 2, cancelled: 0 });
  const total = summarize(requestedJobs(jobs, emptyFilters));
  expect(total).toMatchObject({ requested: 10, recruited: 4, cancelled: 2, remaining: 4, onHold: 2, hired: 3, applications: 25 });
});

it("leaves funnel metrics unknown when a Job has no authorized metrics", () => {
  const total = summarize([{ ...jobs[0], metrics: undefined }, jobs[1]]);
  expect(total.applications).toBeNull();
  expect(total.requested).toBe(5);
});

it("groups by section and department, talent supply model and section × level", () => {
  const rows = groupBy(requestedJobs(jobs, emptyFilters), (job) => job.business_unit || "", (job) => job.section || "");
  expect(rows.map((row) => [row.section, row.key, row.requested])).toEqual([["", "BD", 2], ["MS/ESB", "MS/ETA", 5], ["SX", "SX/BSV", 3]]);
  expect(groupBy(requestedJobs(jobs, emptyFilters), modelKey).find((row) => row.key === "INTERN_INTAKE")?.remaining).toBe(2);
  const pivot = remainingPivot(requestedJobs(jobs, emptyFilters));
  expect(pivot.levels).toEqual(["L50", "L51"]);
  expect(pivot.rows).toEqual([{ unit: "MS/ESB", cells: [0, 2], total: 2 }, { unit: "SX", cells: [2, 0], total: 2 }]);
});

it("averages approved-to-closed duration", () => {
  expect(averageDuration(jobs)).toEqual({ days: 20, jobs: 2 });
});

it("renders the dashboard, filters by approved year and shows no SLA", () => {
  render(<LanguageProvider><RecruitmentDashboard jobs={jobs}/></LanguageProvider>);
  const region = () => screen.getByRole("region", { name: "Tiến độ tuyển dụng theo đơn vị" });
  expect(within(region()).getByText("MS/ETA")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Tình trạng tuyển theo mô hình nguồn" }).textContent).toContain("Intern Intake");
  fireEvent.change(screen.getByLabelText("Năm duyệt"), { target: { value: "2025" } });
  expect(within(region()).queryByText("MS/ETA")).toBeNull();
  expect(screen.queryByText(/SLA/)).toBeNull();
});
