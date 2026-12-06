import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import RecruitmentDashboard from "../components/recruitment-dashboard";
import { LanguageProvider } from "../components/language";
import { remainingPivot, requestedJobs, summarize, ALL } from "../lib/recruitment-dashboard";
import type { Job } from "../lib/policy";

const metrics = (hired: number, extra = 0) => ({ total_candidates: 5 + extra, new_count: 1, screening_count: 1, interview_count: 2, offer_count: 1, hired_count: hired, rejected_count: 0, source_summary: [] });
const jobs: Job[] = [
  { id: "a", job_code: "A", title: "A", status: "OPEN", business_unit: "MS/ETA", location: "HCM", level: 51, req_date: "2026-03-02", metrics: metrics(0) },
  { id: "b", job_code: "B", title: "B", status: "OPEN", business_unit: "MS/ETA", location: "Hanoi", level: 52, req_date: "2026-03-10", metrics: metrics(1) },
  { id: "c", job_code: "C", title: "C", status: "CANCELLED", business_unit: "SX", location: "HCM", level: 50, req_date: "2025-11-01", metrics: metrics(0) },
  { id: "d", job_code: "D", title: "D", status: "ON_HOLD", business_unit: "SX", location: "HCM", level: 50, req_date: "2026-05-01", metrics: metrics(0) },
  { id: "e", job_code: "E", title: "E", status: "DRAFT", business_unit: "SX", location: "HCM", level: 50, req_date: "2026-05-01" },
];
const all = { location: ALL, unit: ALL, year: ALL };
afterEach(cleanup);

it("counts one HC per non-draft Job and keeps requested = recruited + cancelled + remaining", () => {
  const total = summarize(requestedJobs(jobs, all));
  expect(total).toMatchObject({ requested: 4, recruited: 1, cancelled: 1, remaining: 2, onHold: 1, hired: 1, applications: 20 });
});

it("leaves funnel metrics unknown when a Job has no authorized metrics", () => {
  const total = summarize([{ ...jobs[0], metrics: undefined }, jobs[1]]);
  expect(total.applications).toBeNull();
  expect(total.requested).toBe(2);
});

it("pivots remaining HC by department and level", () => {
  const pivot = remainingPivot(requestedJobs(jobs, all));
  expect(pivot.levels).toEqual(["L50", "L51"]);
  expect(pivot.rows).toEqual([{ unit: "MS/ETA", cells: [0, 1], total: 1 }, { unit: "SX", cells: [1, 0], total: 1 }]);
});

it("renders the dashboard and filters by year", () => {
  render(<LanguageProvider><RecruitmentDashboard jobs={jobs}/></LanguageProvider>);
  const table = screen.getByRole("region", { name: "Tiến độ tuyển dụng theo đơn vị" });
  expect(within(table).getByText("MS/ETA")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Năm yêu cầu"), { target: { value: "2025" } });
  expect(within(screen.getByRole("region", { name: "Tiến độ tuyển dụng theo đơn vị" })).queryByText("MS/ETA")).toBeNull();
  expect(screen.getByText("Có trong file Excel nhưng ATS chưa có dữ liệu")).toBeTruthy();
});
