import { describe, expect, it } from "vitest";
import { mailStatusLabel, noticeDue, noticeEmail, noticePending, noticeQueueable, noticeState, type CandidateNotice } from "../lib/candidate-notice";

describe("position filled notice", () => {
  it("is due 7 days after closing", () => {
    expect(noticeDue("2026-12-01T03:00:00.000Z")).toBe("2026-12-08T03:00:00.000Z");
  });
  it("is not a rejection email", () => {
    const vi = noticeEmail("vi", "Frontend Developer", "Nguyen Thi B");
    expect(vi.body).toContain("Chào Nguyen Thi B");
    expect(vi.body).toContain("đã tuyển đủ người");
    expect(vi.body).toContain("không phải đánh giá về năng lực");
    expect(noticeEmail("en", "QA").body).toContain("Dear Candidate");
  });
  it("reads the email queue: sent or marked = told, scheduled = no reminder", () => {
    const base: CandidateNotice = { application_id: "1", job_id: "j", job_title: "QA", candidate_name: "A", candidate_email: "a@x.com", closed_at: "2026-12-01T00:00:00Z", sent_at: null, sent_by_name: null, email_allowed: true };
    expect(noticeState({ ...base, mail_status: "SENT" })).toBe("sent");
    expect(noticeState({ ...base, sent_at: "2026-12-02T00:00:00Z" })).toBe("marked");
    expect(noticePending({ ...base, mail_status: "QUEUED" })).toBe(false);
    expect(noticePending({ ...base, mail_status: "FAILED" })).toBe(true);
    expect(noticePending({ ...base, mail_status: "UNCERTAIN" })).toBe(true);
    expect(noticeQueueable(base)).toBe(true);
    expect(noticeQueueable({ ...base, email_allowed: false })).toBe(false);
    expect(noticeQueueable({ ...base, mail_status: "FAILED" })).toBe(false);
    expect(mailStatusLabel("QUEUED", false)).toBe("Đã lên lịch gửi");
    expect(mailStatusLabel("FAILED", true)).toBe("Failed");
  });
});

import { vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("../lib/candidate-notice", async (orig) => {
  const real = await orig<typeof import("../lib/candidate-notice")>();
  const old = new Date(Date.now() - 9 * 86_400_000).toISOString();
  return { ...real, listCandidateNotices: vi.fn(async () => [
    { application_id: "1", job_id: "j", job_title: "QA", candidate_name: "A", candidate_email: "a@x.com", closed_at: old, sent_at: null, sent_by_name: null, email_allowed: true },
    { application_id: "3", job_id: "j", job_title: "QA", candidate_name: "C", candidate_email: "c@x.com", closed_at: old, sent_at: null, sent_by_name: null, email_allowed: true, mail_status: "QUEUED", mail_due_at: old },
    { application_id: "2", job_id: "j", job_title: "QA", candidate_name: "B", candidate_email: null, closed_at: old, sent_at: null, sent_by_name: null },
  ]) };
});
import CandidateNoticeBar from "../components/candidate-notice-bar";

it("one strip, only while someone is left to tell; sends through the queue", async () => {
  render(<CandidateNoticeBar jobId="j" en={false}/>);
  const text = (await screen.findByText(/2 ứng viên chưa được báo/)).textContent;
  expect(text).toContain("đã quá hạn");
  expect(screen.getByRole("button", { name: "Gửi email (1)" })).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
});

import { listCandidateNotices } from "../lib/candidate-notice";
it("hides once everyone is told, but keeps the Job filled line", async () => {
  const at = new Date().toISOString();
  vi.mocked(listCandidateNotices).mockResolvedValueOnce([
    { application_id: "1", job_id: "j", job_title: "QA", candidate_name: "A", candidate_email: "a@x.com", closed_at: at, sent_at: null, sent_by_name: null, mail_status: "SENT", mail_sent_at: at },
  ]);
  const { container } = render(<CandidateNoticeBar jobId="j2" en={false} filledLine={<span>Job đã đủ người</span>}/>);
  expect(await screen.findByText("Job đã đủ người")).toBeTruthy();
  expect(container.textContent).not.toContain("chưa được báo");
});
