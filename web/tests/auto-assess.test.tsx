import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/supabase";

const api = vi.hoisted(() => ({ evaluate: vi.fn(), importJd: vi.fn() }));
vi.mock("../lib/ai-match", () => ({ evaluateAiMatch: api.evaluate, importSrJd: api.importJd }));
import { autoAssessCandidate } from "../lib/auto-assess";

const cv = `Nguyen Van A\nnguyen.a@example.com · 0901 234 567\n${"Embedded C engineer, AUTOSAR, CAN, 5 years at an automotive supplier. ".repeat(6)}`;

describe("autoAssessCandidate", () => {
  beforeEach(() => { api.evaluate.mockReset(); api.importJd.mockReset(); });

  it("sends the CV without name, email or phone", async () => {
    api.evaluate.mockResolvedValue({});
    await expect(autoAssessCandidate("app-1", cv, "Nguyen Van A", "vi")).resolves.toBe("done");
    const sent = api.evaluate.mock.calls[0][1] as string;
    expect(sent).not.toMatch(/Nguyen|example\.com|0901/);
    expect(sent).toContain("AUTOSAR");
  });

  it("imports the JD from the SR link once when the Job has none", async () => {
    api.evaluate.mockRejectedValueOnce(new ApiError("no jd", 409, "jd")).mockResolvedValueOnce({});
    api.importJd.mockResolvedValue({});
    await expect(autoAssessCandidate("app-2", cv, "Nguyen Van A", "vi")).resolves.toBe("done");
    expect(api.importJd).toHaveBeenCalledWith("app-2");
  });

  it("reports quota and skips CVs that are too short", async () => {
    api.evaluate.mockRejectedValue(new ApiError("quota", 429));
    await expect(autoAssessCandidate("app-3", cv, "Nguyen Van A", "en")).resolves.toBe("quota");
    await expect(autoAssessCandidate("app-4", "short", "X", "vi")).resolves.toBe("skipped");
  });
});
