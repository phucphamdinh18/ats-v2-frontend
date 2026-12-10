import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/supabase";

// Plain function (not vi.fn) so a rejected call is not also tracked as an unhandled rejection.
const api = vi.hoisted(() => ({ calls: [] as unknown[][], impl: (async () => ({ filled: [] })) as (...args: unknown[]) => Promise<unknown> }));
vi.mock("../lib/ai-match", () => ({ fillProfileFromCv: (...args: unknown[]) => { api.calls.push(args); return api.impl(...args); } }));
import { fillNewCandidateProfile } from "../lib/profile-fill";

const cv = `Nguyen Van A\nnguyen.a@example.com · 0901 234 567\n${"Frontend developer, React, TypeScript, 4 years at a software company in Ho Chi Minh City. ".repeat(5)}`;

describe("fillNewCandidateProfile", () => {
  beforeEach(() => { api.calls = []; api.impl = async () => ({ filled: [] }); });

  it("sends the CV without name, email or phone and only fills empty fields", async () => {
    await expect(fillNewCandidateProfile("app-1", cv, "Nguyen Van A")).resolves.toBe("done");
    const [id, sent, overwrite] = api.calls[0] as [string, string, boolean];
    expect(id).toBe("app-1");
    expect(sent).not.toMatch(/Nguyen|example\.com|0901/);
    expect(sent).toContain("React");
    expect(overwrite).toBe(false);
  });

  it("reports quota and skips CVs that are too short", async () => {
    api.impl = async () => { throw new ApiError("quota", 429); };
    await expect(fillNewCandidateProfile("app-2", cv, "Nguyen Van A")).resolves.toBe("quota");
    await expect(fillNewCandidateProfile("app-3", "short", "X")).resolves.toBe("skipped");
    expect(api.calls).toHaveLength(1);
  });
});
