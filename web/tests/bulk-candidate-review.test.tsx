import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ManualCandidateForm from "../components/manual-candidate-form";

const api = vi.hoisted(() => ({ create: vi.fn(), read: vi.fn() }));
vi.mock("../lib/candidates", () => ({ createManualCandidateApplication: api.create }));
vi.mock("../lib/cv-autofill", async (original) => ({ ...(await original<typeof import("../lib/cv-autofill")>()), readCvPdf: api.read }));
vi.mock("../lib/supabase", () => ({ ApiError: class ApiError extends Error { constructor(message: string, public status?: number, public field?: string) { super(message); } }, getClient: () => ({ from: () => { const query = { select: () => query, order: () => query, then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data: [{ sub_source: "Linkedin TA", source: "TA Hunting", source_ownership: "Recruiter's Source" }], error: null }).then(resolve) }; return query; } }) }));
const job = { id: "00ff2943-6fb8-448d-9bf0-07546b08331d", title: "Pilot Job", job_code: "PILOT-1", status: "OPEN" };
const pdf = (name: string) => new File(["%PDF"], name, { type: "application/pdf" });

let uuid = 0;
beforeEach(() => {
  api.create.mockReset(); api.read.mockReset(); uuid = 0;
  api.read.mockImplementation(async (file: File) => file.name.startsWith("A")
    ? { fullName: "Nguyen Van A", email: "a@example.invalid", phone: "0909123456", currentTitle: "Engineer", documentName: file.name }
    : { fullName: "Tran Thi B", email: "a@example.invalid", documentName: file.name });
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("crypto", { randomUUID: vi.fn(() => `11111111-1111-4111-8111-${String(++uuid).padStart(12, "0")}`) });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function pickTwo() {
  render(<ManualCandidateForm job={job} onCreated={vi.fn(async () => {})} onSessionLost={vi.fn()} />);
  await screen.findByRole("option", { name: /Linkedin TA/ });
  fireEvent.change(screen.getByLabelText(/Tự điền từ CV/), { target: { files: [pdf("A_CV.pdf"), pdf("B_CV.pdf")] } });
  await waitFor(() => expect((screen.getByLabelText("Họ và tên ứng viên (CV 2)") as HTMLInputElement).value).toBe("Tran Thi B"));
}

describe("bulk add from several CVs", () => {
  it("shows one editable card per CV, filled from each PDF", async () => {
    await pickTwo();
    expect((screen.getByLabelText("Họ và tên ứng viên (CV 1)") as HTMLInputElement).value).toBe("Nguyen Van A");
    expect((screen.getByLabelText("Tên tệp CV (CV 2)") as HTMLInputElement).value).toBe("B_CV.pdf");
  });
  it("marks missing links, sources and duplicate emails inside the list before saving", async () => {
    await pickTwo();
    fireEvent.click(screen.getByRole("button", { name: "Lưu tất cả (2)" }));
    expect((await screen.findAllByText("Link CV Google Drive: chưa nhập.")).length).toBe(2);
    expect(screen.getAllByText("Nguồn ứng viên: chưa chọn.").length).toBe(2);
    expect(screen.getByText(/trùng với một CV khác trong danh sách/)).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });
  it("saves all valid cards, one request each", async () => {
    api.create.mockResolvedValue({ created: true });
    await pickTwo();
    fireEvent.change(screen.getByLabelText("Nguồn cho các thẻ chưa chọn"), { target: { value: "Linkedin TA" } });
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    fireEvent.change(screen.getByLabelText("Email ứng viên (CV 2)"), { target: { value: "b@example.invalid" } });
    fireEvent.change(screen.getByLabelText("Link CV Google Drive (CV 1)"), { target: { value: "https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAA/view" } });
    fireEvent.change(screen.getByLabelText("Link CV Google Drive (CV 2)"), { target: { value: "https://drive.google.com/file/d/BBBBBBBBBBBBBBBBBBBB/view?usp=sharing" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu tất cả (2)" }));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
    expect(api.create.mock.calls[0][0].requestId).not.toBe(api.create.mock.calls[1][0].requestId);
    expect(api.create.mock.calls[1][0].driveUrl).toBe("https://drive.google.com/file/d/BBBBBBBBBBBBBBBBBBBB/view");
    expect(api.create.mock.calls[0][0].subSource).toBe("Linkedin TA");
    expect(await screen.findByText("Đã lưu 2 ứng viên.")).toBeTruthy();
  });
  it("saves a single card on its own", async () => {
    api.create.mockResolvedValue({ created: true });
    await pickTwo();
    fireEvent.change(screen.getByLabelText("Nguồn ứng viên (CV 1)"), { target: { value: "Linkedin TA" } });
    fireEvent.change(screen.getByLabelText("Link CV Google Drive (CV 1)"), { target: { value: "https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAA/view" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Lưu ứng viên này" })[0]);
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Đã lưu vào vòng Mới ứng tuyển.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lưu tất cả (1)" })).toBeTruthy();
  });
});
