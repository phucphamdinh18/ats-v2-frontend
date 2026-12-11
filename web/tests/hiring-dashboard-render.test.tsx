import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Job } from "../lib/policy";

const job: Job = { id: "a", job_code: "a", title: "Job a", status: "OPEN", business_unit: "ENG", section: "S1", headcount: 2, approved_date: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10) };

vi.mock("../lib/hiring-dashboard", async (orig) => {
  const real = await orig<typeof import("../lib/hiring-dashboard")>();
  return { ...real, loadAll: vi.fn(async () => [{ job, states: [], events: [] }]), getNarrative: vi.fn(async () => null) };
});

import HiringDashboard from "../components/hiring-dashboard";
import { LanguageProvider } from "../components/language";

afterEach(cleanup);

it("explains every KPI and the symbols for readers (Peter 2026-12-11)", async () => {
  render(<LanguageProvider><HiringDashboard jobs={[job]}/></LanguageProvider>);
  expect(await screen.findByLabelText(/Cách đọc ký hiệu|How to read the symbols/)).toBeTruthy();
  for (const name of ["HC Fill Rate", "Avg Time-to-Fill", "Active Pipeline", "Offer Accept Rate"]) {
    const icon = await screen.findByRole("button", { name });
    fireEvent.mouseEnter(icon.parentElement!);
    expect(screen.getByRole("tooltip").textContent).toMatch(/Cách tính|How it is calculated/);
    fireEvent.mouseLeave(icon.parentElement!);
  }
});
