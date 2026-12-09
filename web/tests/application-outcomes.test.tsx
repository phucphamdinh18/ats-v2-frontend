import { describe, expect, it } from "vitest";
import { filledCount, interviewResult, statusView, stopCounts, summarizeWeek, weekStart, weekLabel, type ActivityEvent, type ApplicationState } from "../lib/application-outcomes";

const base: ApplicationState = { application_id: "a", status: "ACTIVE", stage: "INTERVIEW", outcome_reason: null, outcome_note: null, closed_from_stage: null,
  closed_round: null, closed_at: null, interview_round: 2, next_interview_at: null, awaiting_feedback: false, last_interview_at: null, offer_status: null, offer_expires_at: null };

describe("application outcomes", () => {
  it("labels candidate status from outcome, offer and interview state", () => {
    const now = new Date("2026-12-10T05:00:00Z");
    expect(statusView({ ...base, awaiting_feedback: true, last_interview_at: "2026-12-08T04:00:00Z" }, false, now)).toMatchObject({ label: "Chờ feedback", sub: "Vòng 2 · 2 ngày trước", tone: "orange" });
    expect(statusView({ ...base, status: "REJECTED", outcome_reason: "FAILED_INTERVIEW", closed_round: 2, closed_at: "2026-12-11T03:00:00Z" }, false)).toMatchObject({ label: "Rớt phỏng vấn", sub: "Vòng 2 · 11/12", tone: "red" });
    expect(statusView({ ...base, status: "WITHDRAWN", outcome_reason: "ACCEPTED_OTHER_OFFER" }, false).label).toBe("Ứng viên rút");
    expect(statusView({ ...base, offer_status: "SENT", offer_expires_at: "2026-12-15T10:00:00Z" }, false)).toMatchObject({ label: "Đã gửi offer", sub: "Hết hạn 15/12" });
    expect(statusView({ ...base, stage: "NEW", interview_round: 0 }, true).label).toBe("To screen");
  });
  it("treats an accepted offer as a filled place awaiting onboarding", () => {
    expect(statusView({ ...base, offer_status: "ACCEPTED" }, false)).toMatchObject({ label: "Chờ onboard", tone: "green" });
    expect(filledCount([{ ...base, offer_status: "ACCEPTED" }, { ...base, application_id: "h", stage: "HIRED", status: "HIRED" },
      { ...base, application_id: "w", status: "WITHDRAWN", offer_status: "ACCEPTED" }, base])).toBe(2);
  });
  it("counts stopped applications by reason group", () => {
    const counts = stopCounts([
      { ...base, status: "REJECTED", outcome_reason: "FAILED_CV" },
      { ...base, application_id: "b", status: "REJECTED", outcome_reason: null },
      { ...base, application_id: "c", status: "WITHDRAWN", outcome_reason: "PERSONAL" },
      { ...base, application_id: "d", offer_status: "DECLINED" },
      base,
    ]);
    expect(counts).toMatchObject({ FAILED_CV: 1, OTHER: 1, WITHDRAWN: 1, OFFER_DECLINED: 1, FAILED_INTERVIEW: 0 });
  });
  it("groups events into Monday weeks in Vietnam time and counts each candidate once", () => {
    // Sunday 2026-12-06 23:30 in Vietnam belongs to the week of 30 Nov.
    expect(weekLabel(weekStart(new Date("2026-12-06T16:30:00Z")))).toBe("30/11 – 6/12");
    expect(weekLabel(weekStart(new Date("2026-12-06T17:30:00Z")))).toBe("7 – 13/12");
    const start = weekStart(new Date("2026-12-09T00:00:00Z"));
    const ev = (kind: ActivityEvent["kind"], id: string, at: string, extra: Partial<ActivityEvent> = {}): ActivityEvent =>
      ({ at, application_id: id, candidate_name: id, kind, round: null, outcome: null, detail: null, ...extra });
    const w = summarizeWeek([
      ev("NEW", "a", "2026-12-08T02:00:00Z"), ev("NEW", "b", "2026-12-09T02:00:00Z"), ev("NEW", "z", "2026-12-01T02:00:00Z"),
      ev("INTERVIEW_HELD", "a", "2026-12-09T02:00:00Z", { round: 1, outcome: "PROCEED" }),
      ev("INTERVIEW_HELD", "a", "2026-12-10T02:00:00Z", { round: 2, outcome: "DECLINE" }),
      ev("REJECTED", "a", "2026-12-10T05:00:00Z", { round: 2, outcome: "FAILED_INTERVIEW" }),
      ev("WITHDRAWN", "b", "2026-12-11T05:00:00Z", { outcome: "ACCEPTED_OTHER_OFFER" }),
    ], start);
    expect(w).toMatchObject({ newApplicants: 2, interviewed: 1, stopped: 2 });
    expect(w.rounds.get(1)).toMatchObject({ held: 1, passed: 1 });
    expect(w.rounds.get(2)).toMatchObject({ held: 1, failed: 1 });
    expect(w.stops.get("REJECTED:FAILED_INTERVIEW:2")).toBe(1);
  });
});

describe("interviewResult (one rule for every view)", () => {
  const ev = (kind: ActivityEvent["kind"], id: string, at: string, extra: Partial<ActivityEvent> = {}): ActivityEvent =>
    ({ at, application_id: id, candidate_name: id, kind, round: null, outcome: null, detail: null, ...extra });
  it("submitted feedback without a formal decision is not 'Chờ feedback'", () => {
    expect(interviewResult("PROCEED", "FEEDBACK", false)).toEqual({ label: "Đã có feedback · Đạt", tone: "green" });
    expect(interviewResult("DECLINE", "FEEDBACK", false).tone).toBe("red");
    expect(interviewResult("MIXED", "FEEDBACK", false).label).toContain("Đã có feedback");
  });
  it("formal decision shows plainly; no feedback and no decision is awaiting", () => {
    expect(interviewResult("PROCEED", "DECISION", false).label).toBe("Đạt");
    expect(interviewResult("PENDING", null, false)).toEqual({ label: "Chờ feedback", tone: "orange" });
    expect(interviewResult("UPCOMING", null, true).label).toBe("In progress");
  });
  it("weekly stats count candidates once but keep the session count", () => {
    const w = summarizeWeek([
      ev("INTERVIEW_HELD", "a", "2026-12-08T02:00:00Z", { round: 1, outcome: "PROCEED", detail: "FEEDBACK" }),
      ev("INTERVIEW_HELD", "a", "2026-12-08T05:00:00Z", { round: 2, outcome: "PROCEED", detail: "FEEDBACK" }),
      ev("INTERVIEW_HELD", "a", "2026-12-10T05:00:00Z", { round: 3, outcome: "PROCEED", detail: "FEEDBACK" }),
    ], weekStart(new Date("2026-12-09T05:00:00Z")));
    expect(w.interviewed).toBe(1);
    expect(w.interviewSessions).toBe(3);
  });
});
