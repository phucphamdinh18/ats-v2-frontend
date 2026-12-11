import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Calc, InfoTip } from "@/components/info-tip";

describe("InfoTip", () => {
  it("shows the explanation on hover and hides it on leave", () => {
    render(<p>HC Fill Rate<InfoTip title="HC Fill Rate">Tỷ lệ chỗ đã có người.<Calc label="Cách tính">HC đã lấp ÷ tổng HC</Calc></InfoTip></p>);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseEnter(screen.getByRole("button", { name: "HC Fill Rate" }).parentElement!);
    expect(screen.getByRole("tooltip").textContent).toContain("HC đã lấp ÷ tổng HC");
    fireEvent.mouseLeave(screen.getByRole("button", { name: "HC Fill Rate" }).parentElement!);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("pins on click without clicking the tile behind it, and closes on Escape", () => {
    let tile = 0;
    render(<button type="button" onClick={() => tile++}>KPI<InfoTip title="Offer Accept Rate">x</InfoTip></button>);
    fireEvent.click(screen.getByRole("button", { name: "Offer Accept Rate" }));
    expect(tile).toBe(0);
    expect(screen.getByRole("tooltip")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
