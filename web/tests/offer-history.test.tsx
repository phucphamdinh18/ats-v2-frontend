import { describe, expect, it } from "vitest";
import { offerHistoryText } from "../lib/offer-history";
import { statusView, type ApplicationState } from "../lib/application-outcomes";

describe("previously offered (Peter 11/12)", () => {
  it("names the Job and how it ended, never salary or level", () => {
    const t = offerHistoryText({ application_id: "a", job_id: "j", job_title: "Frontend Developer", offer_status: "WITHDRAWN", approved_at: "2026-12-05T07:00:00Z", ended_at: "2026-12-11T17:19:00Z" }, false);
    expect(t).toBe("Frontend Developer · rút 12/12/2026");
    expect(t).not.toMatch(/L\d|VND|tr\b/);
  });
  it("an active candidate whose offer was withdrawn reads 'Offer đã rút'", () => {
    const s = { application_id: "a", status: "ACTIVE", stage: "INTERVIEW", offer_status: "WITHDRAWN", interview_round: 2 } as unknown as ApplicationState;
    expect(statusView(s, false)).toMatchObject({ label: "Offer đã rút", sub: "Chờ quyết định" });
  });
});
