import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AiMatchPanel from "../components/ai-match-panel";

const api = vi.hoisted(() => ({ get: vi.fn(), importJd: vi.fn(), evaluate: vi.fn(), saveJd: vi.fn(), lines: vi.fn(), driveCv: vi.fn() }));
vi.mock("../lib/ai-match", async (original) => ({ localizeAiMatch: (await original<typeof import("../lib/ai-match")>()).localizeAiMatch, getAiMatch: api.get, importSrJd: api.importJd, evaluateAiMatch: api.evaluate, saveJobJd: api.saveJd, readDriveCv: api.driveCv, translateAiMatch: () => new Promise(() => {}) }));
vi.mock("../lib/cv-autofill", async (original) => ({ ...(await original<typeof import("../lib/cv-autofill")>()), extractPdfLines: api.lines }));
vi.mock("../lib/supabase", () => ({ ApiError: class ApiError extends Error { constructor(message: string, public status?: number, public field?: string) { super(message); } } }));
const ctx = { job_id: "j", job_title: "Embedded Engineer", can_run: true, has_jd: true, jd_text: "JD", jd_hash: "h", providers_ready: 1 };
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("AI match panel", () => {
  it("removes personal details before sending the CV and shows the score", async () => {
    api.get.mockResolvedValue({ context: ctx, match: null });
    api.lines.mockResolvedValue(["Hoàng Mai Trang", "Email: trang@example.com", "Phone: 0909 123 456", "Address: 1 Le Loi", ...Array(20).fill("Embedded C++ AUTOSAR developer with CAN and unit testing experience")]);
    api.evaluate.mockResolvedValue({ context: ctx, match: { score: 82, verdict: "GOOD", summary: "Good fit.", strengths: ["C++"], gaps: ["No ISO 26262"], provider: "groq", model: "openai/gpt-oss-120b", cv_hash: "c", jd_hash: "h", created_at: "2026-12-09T10:00:00Z", created_by: "Peter" } });
    const onScored = vi.fn();
    render(<AiMatchPanel applicationId="a1" candidateName="Hoàng Mai Trang" jobTitle="Embedded Engineer" en={false} heading="h3" onSessionLost={vi.fn()} onScored={onScored} />);
    fireEvent.change(await screen.findByLabelText("Chọn CV để đánh giá (PDF)"), { target: { files: [new File(["%PDF"], "cv.pdf", { type: "application/pdf" })] } });
    fireEvent.click(await screen.findByRole("button", { name: "Gửi đánh giá" }));
    await waitFor(() => expect(api.evaluate).toHaveBeenCalledTimes(1));
    const sent = api.evaluate.mock.calls[0][1] as string;
    for (const leaked of ["trang@example.com", "0909", "Le Loi", "Hoàng", "Trang"]) expect(sent).not.toContain(leaked);
    expect(await screen.findByText("82%")).toBeTruthy();
    expect(screen.getByText("No ISO 26262")).toBeTruthy();
    expect(onScored).toHaveBeenCalledWith("a1", 82);
  });
  it("reads the JD from the SR link automatically", async () => {
    api.get.mockResolvedValue({ context: { ...ctx, has_jd: false, jd_text: "", has_sr_link: true }, match: null });
    api.importJd.mockResolvedValue({ context: { ...ctx, has_sr_link: true }, match: null });
    render(<AiMatchPanel applicationId="a1" candidateName="X" jobTitle="Embedded Engineer" en={false} heading="h3" onSessionLost={vi.fn()} />);
    await waitFor(() => expect(api.importJd).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Đã lấy JD từ SR link của Job.")).toBeTruthy();
    expect(screen.getByLabelText("Chọn CV để đánh giá (PDF)")).toBeTruthy();
  });
  it("uses the CV stored in ATS and still shows it before sending", async () => {
    api.get.mockResolvedValue({ context: { ...ctx, has_drive_cv: true }, match: null });
    api.driveCv.mockResolvedValue({ cv_text: "[name]\n" + "Content marketing, SEO, social media campaigns, copywriting. ".repeat(6), file_name: "cv.pdf" });
    render(<AiMatchPanel applicationId="a1" candidateName="X" jobTitle="Content Marketing" en={false} heading="h3" onSessionLost={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Dùng CV đã lưu trong ATS" }));
    expect(await screen.findByText(/Đã đọc cv.pdf/)).toBeTruthy();
    expect(api.driveCv).toHaveBeenCalledWith("a1");
    expect(api.evaluate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Gửi đánh giá" }));
    await waitFor(() => expect(api.evaluate).toHaveBeenCalledTimes(1));
  });
  it("shows the detailed breakdown a Hiring Manager reads", async () => {
    const details = { version: 2, categories: [{ key: "skills", label: "Kỹ năng chuyên môn", weight: 35, score: 80, note: "SEO, content" }, { key: "experience", label: "Kinh nghiệm & cấp độ", weight: 30, score: 60, note: "1 năm" }],
      requirements: [{ requirement: "2 năm content marketing", priority: "MUST", status: "MISSING", evidence: "CV chỉ có 1 năm" }, { requirement: "SEO", priority: "NICE", status: "MET", evidence: "Dự án SEO blog" }],
      relevant_years: 1, recommendation: "CONSIDER", recommendation_reason: "Thiếu năm kinh nghiệm.", interview_questions: ["Kể về chiến dịch SEO gần nhất?"], verify: ["Thời gian làm việc 2023"], must_missing: 1, capped: true };
    api.get.mockResolvedValue({ context: { ...ctx, can_run: false }, match: { score: 69, verdict: "PARTIAL", summary: "Khá phù hợp.", strengths: [], gaps: [], provider: "groq", model: "m", cv_hash: "c", jd_hash: "h", created_at: "2026-12-09T10:00:00Z", created_by: "Peter", details } });
    render(<AiMatchPanel applicationId="a1" candidateName="X" jobTitle="Content Marketing" en={false} heading="h3" onSessionLost={vi.fn()} />);
    expect(await screen.findByText("Cân nhắc: gọi sàng lọc để làm rõ")).toBeTruthy();
    expect(screen.getByText("2 năm content marketing")).toBeTruthy();
    expect(screen.getByText(/bắt buộc đáp ứng 0\/1/)).toBeTruthy();
    expect(screen.getByText(/giới hạn ở 69%/)).toBeTruthy();
    expect(screen.getByText("Kể về chiến dịch SEO gần nhất?")).toBeTruthy();
  });
  it("shows the v3 Senior Recruiter assessment (overview, score table, JD vs CV, TA recommendation)", async () => {
    const details = { version: 3, level: "POTENTIAL",
      overview: { current_company: "Acme", current_title: "Firmware Engineer", total_years: 6, relevant_years: 3, technical_domain: "Embedded Software", recommended_position: "Embedded Engineer" },
      categories: [{ key: "core_skills", label: "Kỹ năng chuyên môn cốt lõi", weight: 40, max: 40, points: 30, score: 75, note: "C, RTOS" }],
      requirements: [{ requirement: "AUTOSAR", priority: "MUST", status: "CLARIFY", candidate: "Không rõ", evidence: "CV không đề cập" }],
      must_unproven: ["AUTOSAR"], strengths: [{ point: "C/C++ 6 năm", why: "Cốt lõi của vị trí" }], gaps: [{ type: "DOMAIN", point: "Chưa có Automotive" }],
      alternatives: [], screening_questions: [{ question: "Bạn đã dùng AUTOSAR chưa?", purpose: "Xác minh Must-have" }],
      ta_recommendation: "FURTHER_SCREENING", ta_reason: "Cần làm rõ AUTOSAR.", english_summary: "Six years of embedded C experience." };
    api.get.mockResolvedValue({ context: { ...ctx, can_run: false }, match: { score: 72, verdict: "PARTIAL", summary: "Có tiềm năng.", strengths: ["C/C++ 6 năm"], gaps: [], provider: "groq", model: "m", cv_hash: "c", jd_hash: "h", created_at: "2026-12-10T10:00:00Z", created_by: "Peter", details } });
    render(<AiMatchPanel applicationId="a1" candidateName="Nguyen Van A" jobTitle="Embedded Engineer" en={false} heading="h3" onSessionLost={vi.fn()} />);
    expect(await screen.findByText("Potential Match · Có tiềm năng")).toBeTruthy();
    expect(screen.getByText("Recommended for Further Screening")).toBeTruthy();
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.getByText("Need to Clarify")).toBeTruthy();
    expect(screen.getByText("Domain Gap")).toBeTruthy();
    expect(screen.getByText("Six years of embedded C experience.")).toBeTruthy();
    expect(screen.getAllByText("AUTOSAR").length).toBeGreaterThan(0);
  });
  it("asks for the JD first when the Job has none", async () => {
    api.get.mockResolvedValue({ context: { ...ctx, has_jd: false, jd_text: "" }, match: null });
    render(<AiMatchPanel applicationId="a1" candidateName="X" jobTitle="Embedded Engineer" en={false} heading="h3" onSessionLost={vi.fn()} />);
    expect(await screen.findByText(/Bước 1: Thêm JD cho Job/)).toBeTruthy();
    expect(screen.queryByLabelText("Chọn CV để đánh giá (PDF)")).toBeNull();
  });
});
