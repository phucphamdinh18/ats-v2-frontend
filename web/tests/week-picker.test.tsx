import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import WeekPicker from "@/components/week-picker";
import { weekStart } from "@/lib/application-outcomes";

describe("WeekPicker", () => {
  it("opens a month calendar and picks the Monday week of the clicked row", () => {
    const value = weekStart(new Date("2026-12-08T05:00:00Z"));
    const onChange = vi.fn();
    render(<WeekPicker value={value} max={value} label="Tuần 50" en={false} onChange={onChange}/>);
    fireEvent.click(screen.getByRole("button", { name: /Tuần 50/ }));
    expect(screen.getByText("Tháng 12, 2026")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Tuần 51" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Tuần 49" }));
    expect(onChange.mock.calls[0][0].toISOString()).toBe("2026-11-29T17:00:00.000Z");
  });
});
