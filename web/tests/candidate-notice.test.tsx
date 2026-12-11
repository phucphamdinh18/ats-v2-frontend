import { describe, expect, it } from "vitest";
import { noticeDue, noticeEmail, noticeMailto } from "../lib/candidate-notice";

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
  it("puts one candidate in To and several in BCC", () => {
    expect(noticeMailto("vi", "QA", [{ candidate_name: "A", candidate_email: "a@x.com" }])).toMatch(/^mailto:a%40x\.com\?subject=/);
    const many = noticeMailto("en", "QA", [{ candidate_name: "A", candidate_email: "a@x.com" }, { candidate_name: "B", candidate_email: "b@x.com" }, { candidate_name: "C", candidate_email: null }]);
    expect(many).toMatch(/^mailto:\?bcc=a%40x\.com%2Cb%40x\.com&subject=/);
    expect(decodeURIComponent(many)).toContain("Dear Candidate");
  });
});

import { vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("../lib/candidate-notice", async (orig) => {
  const real = await orig<typeof import("../lib/candidate-notice")>();
  const old = new Date(Date.now() - 9 * 86_400_000).toISOString();
  return { ...real, listCandidateNotices: vi.fn(async () => [
    { application_id: "1", job_id: "j", job_title: "QA", candidate_name: "A", candidate_email: "a@x.com", closed_at: old, sent_at: null, sent_by_name: null },
    { application_id: "2", job_id: "j", job_title: "QA", candidate_name: "B", candidate_email: null, closed_at: old, sent_at: null, sent_by_name: null },
  ]) };
});
import CandidateNoticeBar from "../components/candidate-notice-bar";

it("reminds on the Job pipeline, overdue after 7 days, with a ready email", async () => {
  render(<CandidateNoticeBar jobId="j" jobTitle="QA" en={false}/>);
  expect((await screen.findByText(/Còn 2 ứng viên chưa được báo/)).textContent).toContain("đã quá hạn");
  expect(screen.getByRole("link", { name: "Soạn email (Tiếng Việt)" }).getAttribute("href")).toMatch(/^mailto:a%40x\.com\?subject=/);
  expect(screen.getByText(/1 ứng viên chưa có email/)).toBeTruthy();
});
