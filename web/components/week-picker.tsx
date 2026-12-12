"use client";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { isoWeek } from "@/lib/application-outcomes";
import styles from "./week-picker.module.css";

const DAY = 86_400_000, VN = 7 * 3600_000;
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Calendar popover that picks a Monday-start week (Vietnam time). Peter, 2026-12-08. */
export default function WeekPicker({ value, max, min, label, en, onChange }: {
  value: Date; max: Date; min?: Date; label: string; en: boolean; onChange: (weekStart: Date) => void;
}) {
  const [open, setOpen] = useState(false);
  const local = (d: Date) => new Date(d.getTime() + VN);
  const [month, setMonth] = useState(() => { const v = local(value); return { y: v.getUTCFullYear(), m: v.getUTCMonth() }; });
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { const v = local(value); setMonth({ y: v.getUTCFullYear(), m: v.getUTCMonth() }); } }, [open, value]);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);

  // Monday (as a UTC midnight in VN-local terms) of the row containing the 1st of the month.
  const first = Date.UTC(month.y, month.m, 1);
  const firstDow = (new Date(first).getUTCDay() + 6) % 7;
  const gridStart = first - firstDow * DAY;
  const rows = Array.from({ length: 6 }, (_, r) => gridStart + r * 7 * DAY).filter((t, r) => r < 5 || new Date(t).getUTCMonth() === month.m);
  const toWeek = (localMonday: number) => new Date(localMonday - VN);
  const selected = value.getTime(), maxT = max.getTime(), minT = min?.getTime() ?? -Infinity;
  const todayLocal = local(new Date());
  const todayKey = Date.UTC(todayLocal.getUTCFullYear(), todayLocal.getUTCMonth(), todayLocal.getUTCDate());
  const shift = (n: number) => setMonth(({ y, m }) => { const d = new Date(Date.UTC(y, m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const nextDisabled = toWeek(Date.UTC(month.y, month.m + 1, 1) - ((new Date(Date.UTC(month.y, month.m + 1, 1)).getUTCDay() + 6) % 7) * DAY).getTime() > maxT;
  const prevDisabled = toWeek(first - firstDow * DAY).getTime() <= minT;
  const dows = en ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] : ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

  return <div className={styles.wrap} ref={wrap}>
    <button type="button" className={styles.trigger} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
      <CalendarDays size={16} aria-hidden="true"/> {label} <ChevronDown size={15} aria-hidden="true"/>
    </button>
    {open && <div className={styles.pop} role="dialog" aria-label={en ? "Choose a week" : "Chọn tuần"}>
      <div className={styles.head}>
        <button type="button" aria-label={en ? "Previous month" : "Tháng trước"} disabled={prevDisabled} onClick={() => shift(-1)}><ChevronLeft size={16}/></button>
        <strong>{en ? `${MONTHS_EN[month.m]} ${month.y}` : `Tháng ${month.m + 1}, ${month.y}`}</strong>
        <button type="button" aria-label={en ? "Next month" : "Tháng sau"} disabled={nextDisabled} onClick={() => shift(1)}><ChevronRight size={16}/></button>
      </div>
      <table className={styles.cal}>
        <thead><tr><th className={styles.wk}>{en ? "Wk" : "Tuần"}</th>{dows.map((d) => <th key={d}>{d}</th>)}</tr></thead>
        <tbody>{rows.map((monday) => {
          const w = toWeek(monday), t = w.getTime(), future = t > maxT || t < minT;
          const cls = [styles.row, t === selected ? styles.sel : "", hover === t && !future ? styles.hov : "", future ? styles.future : ""].join(" ");
          return <tr key={monday} className={cls} onMouseEnter={() => setHover(t)} onMouseLeave={() => setHover(null)}>
            <td className={styles.wk}>
              <button type="button" disabled={future} aria-pressed={t === selected} aria-label={`${en ? "Week" : "Tuần"} ${isoWeek(w).week}`} onClick={() => { onChange(w); setOpen(false); }}>{isoWeek(w).week}</button>
            </td>
            {Array.from({ length: 7 }, (_, i) => { const day = monday + i * DAY, d = new Date(day);
              return <td key={i} className={`${d.getUTCMonth() !== month.m ? styles.out : ""} ${day === todayKey ? styles.today : ""}`}>
                <button type="button" tabIndex={-1} disabled={future} onClick={() => { onChange(w); setOpen(false); }}>{d.getUTCDate()}</button></td>; })}
          </tr>;
        })}</tbody>
      </table>
      <p className={styles.hint}>{en ? "Click any day to open its week" : "Bấm vào ngày bất kỳ để xem tuần đó"}</p>
    </div>}
  </div>;
}
