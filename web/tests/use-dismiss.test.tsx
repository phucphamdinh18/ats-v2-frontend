import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { useDismiss } from "@/lib/use-dismiss";

function Popover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(open, [root], () => setOpen(false));
  return <div><div ref={root}>
    <button type="button" onClick={() => setOpen((x) => !x)}>Toggle</button>
    {open && <div role="menu"><button type="button">Inside</button></div>}
  </div><button type="button">Elsewhere</button></div>;
}

afterEach(cleanup);
describe("useDismiss", () => {
  it("closes on an outside click but not on a click inside", () => {
    render(<Popover/>);
    fireEvent.click(screen.getByText("Toggle"));
    fireEvent.pointerDown(screen.getByText("Inside"));
    expect(screen.queryByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(screen.getByText("Elsewhere"));
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("closes on Escape", () => {
    render(<Popover/>);
    fireEvent.click(screen.getByText("Toggle"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
