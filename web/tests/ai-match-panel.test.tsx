import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AiMatchPanel from "../components/ai-match-panel";

const api = vi.hoisted(() => ({ get: vi.fn(), importJd: vi.fn(), evaluate: vi.fn(), saveJd: vi.fn(), lines: vi.fn(), driveCv: vi.fn() }));
vi.mock("../lib/ai-match", () => ({ getAiMatch: api.get, importSrJd: api.importJd, evaluateAiMatch: api.evaluate, saveJobJd: api.saveJd, readDriveCv: api.driveCv }));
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
  it("asks for the JD first when the Job has none", async () => {
    api.get.mockResolvedValue({ context: { ...ctx, has_jd: false, jd_text: "" }, match: null });
    render(<AiMatchPanel applicationId="a1" candidateName="X" jobTitle="Embedded Engineer" en={false} heading="h3" onSessionLost={vi.fn()} />);
    expect(await screen.findByText(/Bước 1: Thêm JD cho Job/)).toBeTruthy();
    expect(screen.queryByLabelText("Chọn CV để đánh giá (PDF)")).toBeNull();
  });
});
