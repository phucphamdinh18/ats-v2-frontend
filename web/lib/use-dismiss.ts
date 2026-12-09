"use client";
import { useEffect, useRef, type RefObject } from "react";

/**
 * Close a popover/panel when the user clicks outside it or presses Escape.
 * Peter 2026-12-09: menus must not need a second click on their own button to close.
 * `refs` are the elements that count as "inside" (the trigger and the panel).
 */
export function useDismiss(
  open: boolean,
  refs: RefObject<HTMLElement | null>[],
  onClose: () => void,
  { outside = true, escape = true }: { outside?: boolean; escape?: boolean } = {},
) {
  const close = useRef(onClose);
  close.current = onClose;
  const targets = useRef(refs);
  targets.current = refs;
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!event.target.isConnected) return;
      if (targets.current.some((ref) => ref.current?.contains(event.target as Node))) return;
      close.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // An open modal dialog handles its own Escape.
      if (document.querySelector("dialog[open], [role='dialog'][aria-modal='true']")) return;
      close.current();
    };
    if (outside) document.addEventListener("pointerdown", onPointer);
    if (escape) document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, outside, escape]);
}
