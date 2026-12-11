"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Info } from "lucide-react";
import { useDismiss } from "@/lib/use-dismiss";
import styles from "./info-tip.module.css";

/**
 * Small "ⓘ" next to a metric or column header. Hover or focus shows what the number means and how it is
 * calculated; click/Enter pins it; outside click or Esc closes it (Peter 2026-12-09 popup rule).
 * Rendered as a span (not a button) so it can sit inside clickable KPI tiles and table headers.
 * The popover is position:fixed so scroll containers and overflow:hidden cards do not clip it.
 */
export function InfoTip({ title, children, label }: { title: string; children: ReactNode; label?: string }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const open = hover || pinned;
  useDismiss(pinned, [icon, pop], () => setPinned(false));
  useLayoutEffect(() => {
    if (!open || !icon.current) return;
    const r = icon.current.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
    const up = r.bottom + 220 > window.innerHeight && r.top > 240;
    setPos({ top: up ? r.top - 8 : r.bottom + 8, left, up });
  }, [open]);
  const stop = (e: MouseEvent | KeyboardEvent) => { e.stopPropagation(); e.preventDefault(); };
  return <span className={styles.wrap} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
    <span ref={icon} role="button" tabIndex={0} className={styles.icon} aria-label={label ?? title} aria-expanded={open}
      onClick={(e) => { stop(e); setPinned((p) => !p); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { stop(e); setPinned((p) => !p); } }}
      onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
      <Info size={14} aria-hidden="true"/>
    </span>
    {open && pos && <span ref={pop} role="tooltip" className={`${styles.pop} ${pos.up ? styles.up : ""}`} style={{ top: pos.top, left: pos.left }}
      onClick={(e) => e.stopPropagation()}>
      <b>{title}</b>
      {children}
    </span>}
  </span>;
}

/** One "Cách tính / How it is calculated" line inside an InfoTip. */
export function Calc({ label, children }: { label: string; children: ReactNode }) {
  return <span className={styles.calc}><i>{label}</i>{children}</span>;
}
