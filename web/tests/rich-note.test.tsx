import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { cleanNoteHtml, noteText, RichNoteView, RICH_NOTE_PREFIX } from "@/components/rich-note";

describe("rich notes", () => {
  it("removes scripts, events, images and unsafe links but keeps formatting", () => {
    const html = cleanNoteHtml('<p style="text-align:center;position:fixed">Hi <strong>A</strong><img src=x onerror=alert(1)><script>x()</script><a href="javascript:alert(1)">bad</a> <a href="https://ok.example/x">ok</a> <span style="color:#c8102e;font-size:18px">red</span></p>');
    expect(html).not.toMatch(/script|onerror|img|javascript|position/);
    expect(html).toContain('text-align: center');
    expect(html).toContain('<strong>A</strong>');
    expect(html).toContain('href="https://ok.example/x"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toMatch(/color: (#c8102e|rgb\(200, 16, 46\))/);
    expect(html).toContain("font-size: 18px");
  });
  it("shows old plain notes as text and rich notes as HTML", () => {
    const { container, rerender } = render(<RichNoteView body={"line1\n<b>not html</b>"} />);
    expect(container.textContent).toContain("<b>not html</b>");
    rerender(<RichNoteView body={`${RICH_NOTE_PREFIX}<p><em>hi</em></p>`} />);
    expect(container.querySelector("em")?.textContent).toBe("hi");
  });
  it("counts visible text only", () => {
    expect(noteText(`${RICH_NOTE_PREFIX}<p><strong>ab</strong></p><ul><li><p>c</p></li></ul>`)).toBe("ab\nc");
  });
});
