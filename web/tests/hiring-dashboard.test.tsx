import { afterEach, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import type { Job } from "../lib/policy";
import type { ActivityEvent, ApplicationState } from "../lib/application-outcomes";
import { buildDashboard, filterJobs, linked, reasonTag, weakestStep } from "../lib/hiring-dashboard";

const NOW = new Date("2026-12-09T03:00:00Z");
const DAY = 86_400_000;
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
const job = (id: string, extra: Partial<Job> = {}): Job => ({ id, job_code: id, title: `Job ${id}`, status: "OPEN", business_unit: "ENG", section: "S1", headcount: 2, approved_date: "2026-10-01", ...extra });
const state = (id: string, extra: Partial<ApplicationState> = {}): ApplicationState => ({
  application_id: id, status: "ACTIVE", stage: "SCREEN", outcome_reason: null, outcome_note: null, closed_from_stage: null, closed_round: null, closed_at: null,
  interview_round: 0, next_interview_at: null, awaiting_feedback: false, last_interview_at: null, offer_status: null, offer_expires_at: null, ...extra,
});
const ev = (app: string, kind: ActivityEvent["kind"], days: number, outcome: string | null = null): ActivityEvent => ({ at: ago(days), application_id: app, candidate_name: app, kind, round: 1, outcome, detail: null });

const data = [
  { job: job("a"), states: [state("1", { stage: "HIRED" }), state("2", { stage: "INTERVIEW", awaiting_feedback: true, last_interview_at: ago(20) })],
    events: [ev("1", "NEW", 60), ev("1", "MOVED_SCREEN", 55), ev("1", "INTERVIEW_HELD", 50), ev("1", "OFFER", 45, "ACCEPTED"), ev("1", "HIRED", 30),
      ev("2", "NEW", 40), ev("2", "MOVED_SCREEN", 35), ev("2", "INTERVIEW_HELD", 20), ev("4", "NEW", 40), ev("4", "REJECTED", 25, "SALARY_MISMATCH")] },
  { job: job("b", { business_unit: "FIN", section: "S2", headcount: 1 }), states: [], events: [] },
];

afterEach(cleanup);

it("fills HC from hires and accepted offers and finds the stuck Job", () => {
  const d = buildDashboard(data, NOW, "quarter");
  expect(d.fill.now).toEqual({ num: 1, den: 3, pct: 33 });
  expect(d.offerAccept.now).toEqual({ num: 1, den: 1, pct: 100 });
  expect(d.funnel.map((f) => [f.key, f.now])).toEqual([["new", 3], ["screen", 2], ["interview", 2], ["offer", 1], ["hire", 1]]);
  const a = d.stuck.find((s) => s.job.id === "a")!;
  expect(a.kind).toBe("feedback");
  expect(a.idleDays).toBe(20);
  expect(a.tags).toContain("interview");
  expect(a.tags).toContain(reasonTag("SALARY_MISMATCH"));
  expect(d.stuck.find((s) => s.job.id === "b")?.kind).toBe("sourcing");
  expect(d.stops[0]).toMatchObject({ key: "SALARY_MISMATCH", share: 100, stage: "offer" });
  expect(weakestStep(d.funnel)?.key).toBe("screen"); // later steps have < 3 candidates, so no rate
});

it("leaves 'position filled' and missing reasons out of the stop analysis, and times closed Jobs", () => {
  const closed = { job: job("c", { status: "CLOSED", headcount: 1, approved_date: ago(50), closed_date: ago(10) }), states: [state("9", { stage: "HIRED" })],
    events: [ev("9", "NEW", 45), ev("9", "HIRED", 12), ev("7", "NEW", 40), ev("7", "REJECTED", 11, "POSITION_FILLED"), ev("8", "NEW", 40), ev("8", "WITHDRAWN", 11, null)] };
  const d = buildDashboard([...data, closed], NOW, "quarter");
  expect(d.stops.map((s) => s.key)).toEqual(["SALARY_MISMATCH"]);
  expect(d.stopInfo).toMatchObject({ analysed: 1, filled: 1, noReason: 1, notFit: 1, left: 0 });
  const s = d.stopInfo;
  expect(s.notFit + s.left + s.filled + s.noReason).toBe(s.total); // groups never overlap
  expect(d.timeToClose).toMatchObject({ now: 40, jobs: 1 });
  expect(d.channels.length).toBeGreaterThan(0);
});

it("filters by department and section and links blocks by shared tags", () => {
  expect(filterJobs(data, "FIN", "ALL").map((d) => d.job.id)).toEqual(["b"]);
  expect(filterJobs(data, "ALL", "S1").map((d) => d.job.id)).toEqual(["a"]);
  expect(linked(["interview", "r:X"], ["offer", "interview"])).toBe(true);
  expect(linked(["new"], ["offer"])).toBe(false);
});

it("reads bilingual and older single-language summaries (Peter 2026-12-11: VI/EN switch)", async () => {
  const { bilingual, missingLang, pickText } = await import("../lib/hiring-dashboard");
  const t = (c: string) => ({ conclusion: c, happening: "h", why: "w", next: ["n"], jobs: [] });
  expect(pickText(t("cũ"), "en")).toMatchObject({ lang: "vi", text: { conclusion: "cũ" } });
  expect(pickText({ vi: t("vi"), en: t("en") }, "en")?.text.conclusion).toBe("en");
  expect(missingLang({ vi: t("vi") })).toBe("en");
  expect(missingLang({ vi: t("vi"), en: t("en") })).toBeNull();
  expect(bilingual(null)).toEqual({});
});
