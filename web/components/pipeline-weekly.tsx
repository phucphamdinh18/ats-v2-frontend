"use client";
import { useEffect, useMemo, useState } from "react";
import {
  addWeeks, dayLabel, eventText, isoWeek, weekdayIndex, listApplicationStates, listJobActivity, outcomeError, stopKeyLabel, summarizeWeek, weekStart,
  type ActivityEvent, type ApplicationState,
} from "@/lib/application-outcomes";
import styles from "./pipeline-weekly.module.css";

const WEEKS = 2; // selected week + the week before (for ▲▼ deltas)
const PICKER_WEEKS = 52;
const VN = 7 * 3600_000;
const p2 = (n: number) => String(n).padStart(2, "0");
const dayTime = (iso: string) => { const d = new Date(new Date(iso).getTime() + VN); return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };

/** Pipeline › "Theo tuần": what happened to this Job's candidates in a week (Peter, 2026-12-08). */
export default function PipelineWeekly({ jobId, en }: { jobId: string; en: boolean }) {
  const thisWeek = useMemo(() => weekStart(new Date()), []);
  const [start, setStart] = useState(thisWeek);
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [states, setStates] = useState<ApplicationState[]>([]);
  const [error, setError] = useState("");
  const [logFilter, setLogFilter] = useState("all");
  const rangeStart = addWeeks(start, -(WEEKS - 1)), rangeEnd = addWeeks(start, 1);

  useEffect(() => {
    let live = true;
    setEvents(null); setError("");
    Promise.all([listJobActivity(jobId, rangeStart, rangeEnd), listApplicationStates(jobId).catch(() => [] as ApplicationState[])])
      .then(([rows, st]) => { if (live) { setEvents(rows); setStates(st); } })
      .catch((cause) => { if (live) setError(outcomeError(cause, en)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, start.getTime(), en]);

  const weeks = useMemo(() => events ? Array.from({ length: WEEKS }, (_, i) => summarizeWeek(events, addWeeks(rangeStart, i))) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, start.getTime()]);
  const cur = weeks[WEEKS - 1], prev = weeks[WEEKS - 2];
  const nowInRound = useMemo(() => {
    const m = new Map<number, number>();
    for (const s of states) if (s.status === "ACTIVE" && s.stage === "INTERVIEW" && s.interview_round > 0 && !s.offer_status) m.set(s.interview_round, (m.get(s.interview_round) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [states]);

  const isThisWeek = start.getTime() === thisWeek.getTime();
  const tiles = cur && prev ? [
    { key: "new", label: en ? "New applicants" : "Hồ sơ mới", v: cur.newApplicants, p: prev.newApplicants, tone: "blue" },
    { key: "iv", label: en ? "Interviewed" : "Đã phỏng vấn", v: cur.interviewed, p: prev.interviewed, tone: "blue" },
    { key: "offer", label: "Offer", v: cur.offers, p: prev.offers, tone: "purple" },
    { key: "hired", label: en ? "Hired" : "Đã tuyển", v: cur.hired, p: prev.hired, tone: "green" },
    { key: "rej", label: en ? "Rejected" : "Bị loại", v: cur.rejected, p: prev.rejected, tone: "red", bad: true },
    { key: "wd", label: en ? "Withdrew" : "Ứng viên rút", v: cur.withdrew, p: prev.withdrew, tone: "grey", bad: true },
  ] : [];
  const weekName = (w: Date) => { const { week, year } = isoWeek(w); return `${en ? "Week" : "Tuần"} ${week} · ${dayLabel(w)} – ${dayLabel(new Date(w.getTime() + 6 * 86_400_000))} ${year}`; };
  const pickerWeeks = Array.from({ length: PICKER_WEEKS }, (_, i) => addWeeks(thisWeek, -i));
  if (!pickerWeeks.some((w) => w.getTime() === start.getTime())) pickerWeeks.push(start);
  const todayIdx = isThisWeek ? weekdayIndex(new Date().toISOString()) : -1;
  const hasWeekend = !!cur?.events.some((e) => weekdayIndex(e.at) >= 5);
  const dayNames = en ? ["Mon", "Tue", "Wed", "Thu", "Fri"] : ["T2", "T3", "T4", "T5", "T6"];
  const days = [...dayNames.map((name, i) => ({ i, name, label: dayLabel(new Date(start.getTime() + i * 86_400_000)), today: i === todayIdx })),
    ...(hasWeekend ? [{ i: 5, name: en ? "Weekend" : "T7–CN", label: `${dayLabel(new Date(start.getTime() + 5 * 86_400_000))}–${dayLabel(new Date(start.getTime() + 6 * 86_400_000)).slice(0, 2)}`, today: todayIdx >= 5 }] : [])];
  const dayRows = cur ? ([
    { key: "new", label: en ? "New applicants" : "Hồ sơ mới", tone: "blue", kinds: ["NEW"], total: cur.newApplicants },
    { key: "iv", label: en ? "Interviewed" : "Đã phỏng vấn", tone: "blue", kinds: ["INTERVIEW_HELD"], total: cur.interviewed },
    { key: "offer", label: "Offer", tone: "purple", kinds: ["OFFER"], total: cur.offers },
    { key: "hired", label: en ? "Hired" : "Đã tuyển", tone: "green", kinds: ["HIRED"], total: cur.hired },
    { key: "rej", label: en ? "Rejected" : "Bị loại", tone: "red", kinds: ["REJECTED"], total: cur.rejected },
    { key: "wd", label: en ? "Withdrew" : "Ứng viên rút", tone: "grey", kinds: ["WITHDRAWN", "OFFER_DECLINED"], total: cur.withdrew },
  ] as const).map((r) => {
    const byDay: string[][] = Array.from({ length: 6 }, () => []);
    for (const e of cur.events) {
      if (!(r.kinds as readonly string[]).includes(e.kind) || (e.kind === "OFFER" && e.outcome === "WITHDRAWN")) continue;
      const i = Math.min(5, weekdayIndex(e.at));
      if (!byDay[i].includes(e.candidate_name)) byDay[i].push(e.candidate_name);
    }
    return { ...r, byDay };
  }) : [];
  const ivRows = cur ? cur.events.filter((e) => e.kind === "INTERVIEW_HELD").sort((x, y) => x.at.localeCompare(y.at)) : [];
  const stopRows = cur ? cur.events.filter((e) => e.kind === "REJECTED" || e.kind === "WITHDRAWN" || e.kind === "OFFER_DECLINED").sort((x, y) => x.at.localeCompare(y.at)) : [];
  const ivResult = (o: string | null) => o === "PROCEED" ? (en ? "Passed" : "Đạt") : o === "DECLINE" ? (en ? "Not passed" : "Không đạt") : o === "HOLD" ? (en ? "On hold" : "Giữ lại") : o === "UPCOMING" ? (en ? "In progress" : "Đang diễn ra") : (en ? "Awaiting feedback" : "Chờ feedback");
  const ivTone = (o: string | null) => o === "PROCEED" ? "green" : o === "DECLINE" ? "red" : o === "PENDING" || !o ? "orange" : "blue";
  const groupOf = (k: string) => ["NEW", "MOVED_SCREEN", "MOVED_INTERVIEW"].includes(k) ? "flow" : k.startsWith("INTERVIEW") ? "interview"
    : ["OFFER", "OFFER_READY"].includes(k) ? "offer" : k === "HIRED" ? "hired" : "stop";
  const filters = [
    { key: "all", label: en ? "All" : "Tất cả" }, { key: "flow", label: en ? "Applications" : "Hồ sơ" },
    { key: "interview", label: en ? "Interviews" : "Phỏng vấn" }, { key: "offer", label: "Offer" },
    { key: "hired", label: en ? "Hired" : "Đã tuyển" }, { key: "stop", label: en ? "Rejected / withdrew" : "Loại / rút" },
  ];
  const logRows = cur ? cur.events.filter((e) => logFilter === "all" || groupOf(e.kind) === logFilter) : [];

  return <section className={styles.root} aria-label={en ? "Weekly activity" : "Hoạt động theo tuần"}>
    <div className={styles.card}>
      <div className={styles.head}>
        <div>
          <h3 className={styles.title}>{en ? "Weekly report" : "Báo cáo tuần"} · {weekName(start)}</h3>
          {cur && <p className={styles.lead}>{en
            ? <>{isThisWeek ? "This week" : "That week"}: <b>{cur.newApplicants}</b> new, <b>{cur.interviewed}</b> interviewed, <b>{cur.offers}</b> offers, <b>{cur.hired}</b> hired · <b>{cur.rejected}</b> rejected, <b>{cur.withdrew}</b> withdrew.</>
            : <>{isThisWeek ? "Tuần này" : "Tuần đó"}: <b>{cur.newApplicants}</b> hồ sơ mới, <b>{cur.interviewed}</b> phỏng vấn, <b>{cur.offers}</b> offer, <b>{cur.hired}</b> tuyển · <b>{cur.rejected}</b> bị loại, <b>{cur.withdrew}</b> rút.</>}</p>}
          <p className={styles.sub}>{en ? "Vietnam time · counted by the date each event happened · each candidate once per metric" : "Giờ Việt Nam · đếm theo ngày xảy ra · mỗi ứng viên tính 1 lần cho mỗi chỉ số"}</p>
        </div>
        <div className={styles.nav}>
          <label className={styles.srOnly} htmlFor={`${jobId}-week`}>{en ? "Week" : "Tuần"}</label>
          <select id={`${jobId}-week`} className={styles.weekSelect} value={start.getTime()} onChange={(e) => setStart(new Date(Number(e.target.value)))}>
            {pickerWeeks.map((w) => <option key={w.getTime()} value={w.getTime()}>{weekName(w)}</option>)}
          </select>
          <button type="button" className={styles.today} disabled={isThisWeek} onClick={() => setStart(thisWeek)}>{en ? "This week" : "Tuần này"}</button>
        </div>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!events && !error && <p className={styles.sub} role="status">{en ? "Loading…" : "Đang tải…"}</p>}
      {cur && <div className={styles.tiles}>{tiles.map((t) => {
        const d = t.v - t.p;
        const tone = d === 0 ? styles.eq : (d > 0) !== Boolean(t.bad) ? styles.up : styles.dn;
        return <div key={t.key} className={`${styles.tile} ${styles[`k_${t.tone}`] ?? ""}`}>
          <span>{t.label}</span><b>{t.v}</b>
          <i className={tone}>{d === 0 ? (en ? "= last week" : "= tuần trước") : `${d > 0 ? "▲" : "▼"} ${Math.abs(d)} ${en ? "vs last week" : "so với tuần trước"}`}</i>
        </div>;
      })}</div>}
    </div>

    {cur && <div className={styles.grid2}>
      <div className={styles.card}>
        <h3>{en ? "Interviews this week" : "Phỏng vấn trong tuần"} <small className={styles.count}>{ivRows.length}</small></h3>
        <p className={styles.sub}>{en ? "Each interview held, with its result" : "Từng buổi phỏng vấn đã diễn ra và kết quả"}</p>
        {ivRows.length ? <table className={styles.table}>
          <thead><tr><th>{en ? "Time" : "Thời gian"}</th><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Round" : "Vòng"}</th><th>{en ? "Result" : "Kết quả"}</th></tr></thead>
          <tbody>{ivRows.map((e, i) => <tr key={`${e.application_id}:${e.at}:${i}`}>
            <td className={styles.when}>{dayTime(e.at)}</td><td><b className={styles.who}>{e.candidate_name}</b></td>
            <td>{en ? `Round ${e.round ?? 1}` : `Vòng ${e.round ?? 1}`}</td>
            <td><span className={`${styles.pill} ${styles[`t_${ivTone(e.outcome)}`] ?? ""}`}>{ivResult(e.outcome)}</span></td></tr>)}</tbody>
        </table> : <p className={styles.empty}>{en ? "No interviews this week." : "Tuần này không có buổi phỏng vấn nào."}</p>}
        {nowInRound.length > 0 && <p className={styles.foot}>{en ? "Still in interview:" : "Đang trong vòng phỏng vấn:"} {nowInRound.map(([n, c]) => `${en ? "Round" : "Vòng"} ${n}: ${c} ${en ? "candidate(s)" : "người"}`).join(" · ")}</p>}
      </div>
      <div className={styles.card}>
        <h3>{en ? "Rejected & withdrew" : "Bị loại & ứng viên rút"} <small className={styles.count}>{stopRows.length}</small></h3>
        <p className={styles.sub}>{en ? "Who stopped this week and why" : "Ai dừng lại trong tuần và vì sao"}</p>
        {stopRows.length ? <table className={styles.table}>
          <thead><tr><th>{en ? "Date" : "Ngày"}</th><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Type" : "Loại"}</th><th>{en ? "Reason" : "Lý do"}</th></tr></thead>
          <tbody>{stopRows.map((e, i) => { const rej = e.kind === "REJECTED"; return <tr key={`${e.application_id}:${e.at}:${i}`}>
            <td className={styles.when}>{dayTime(e.at)}</td><td><b className={styles.who}>{e.candidate_name}</b></td>
            <td><span className={`${styles.pill} ${rej ? styles.t_red : styles.t_grey}`}>{rej ? (en ? "Rejected" : "Bị loại") : e.kind === "OFFER_DECLINED" ? (en ? "Declined offer" : "Từ chối offer") : (en ? "Withdrew" : "Ứng viên rút")}</span></td>
            <td>{e.kind === "OFFER_DECLINED" ? (e.detail ?? "") : stopKeyLabel(rej ? `REJECTED:${e.outcome ?? ""}:${e.round ?? ""}` : `WITHDRAWN:${e.outcome ?? ""}`, en).replace(/^(Bị loại|Rejected|Ứng viên rút|Withdrew)( · )?/, "") || "—"}</td></tr>; })}</tbody>
        </table> : <p className={styles.empty}>{en ? "No one rejected or withdrew this week." : "Tuần này không có ai bị loại hay rút."}</p>}
      </div>
    </div>}

    {cur && <div className={styles.card}>
      <h3>{en ? "Day by day" : "Theo từng ngày"}</h3>
      <p className={styles.sub}>{en ? "Who moved on which working day of this week" : "Ứng viên nào, ngày nào trong tuần làm việc"}</p>
      <div className={styles.scroll}><table className={`${styles.table} ${styles.dayTable}`}>
        <thead><tr><th>{en ? "Metric" : "Chỉ số"}</th>{days.map((d) => <th key={d.i} className={d.today ? styles.curCol : undefined}>
          <span className={styles.dow}>{d.name}</span><span className={styles.date}>{d.label}</span></th>)}<th>{en ? "Total" : "Tổng"}</th></tr></thead>
        <tbody>{dayRows.map((r) => <tr key={r.key}>
          <td className={styles.metric}><span className={`${styles.dot} ${styles[`n_${r.tone}`]}`}/>{r.label}</td>
          {days.map((d) => { const names = r.byDay[d.i]; return <td key={d.i} className={d.today ? styles.curCol : undefined}>
            {names.length ? <div className={styles.names}>{names.map((n) => <span key={n} className={`${styles.name} ${styles[`h_${r.tone}`]}`}>{n}</span>)}</div> : <span className={styles.zero}>–</span>}</td>; })}
          <td className={styles.totalCell}>{r.total}</td>
        </tr>)}</tbody>
      </table></div>
    </div>}

    {cur && <details className={`${styles.card} ${styles.logCard}`}>
      <summary><b>{en ? "Detailed activity log" : "Nhật ký chi tiết"}</b> <small>{cur.events.length}</small></summary>
      <div className={styles.head}><p className={styles.sub}>{en ? "Every number above comes from this list" : "Mọi con số ở trên đều lấy từ danh sách này"}</p>
        <div className={styles.chips} role="group" aria-label={en ? "Filter log" : "Lọc nhật ký"}>{filters.map((f) => {
          const n = f.key === "all" ? cur.events.length : cur.events.filter((e) => groupOf(e.kind) === f.key).length;
          return <button key={f.key} type="button" aria-pressed={logFilter === f.key} className={logFilter === f.key ? styles.chipOn : undefined} onClick={() => setLogFilter(f.key)}>{f.label} <small>{n}</small></button>;
        })}</div></div>
      {logRows.length ? <div className={styles.scroll}><table className={styles.table}>
        <thead><tr><th>{en ? "Time" : "Thời gian"}</th><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Event" : "Sự kiện"}</th><th>{en ? "Details" : "Chi tiết"}</th></tr></thead>
        <tbody>{logRows.map((e, i) => { const t = eventText(e, en); return <tr key={`${e.application_id}:${e.kind}:${e.at}:${i}`}>
          <td className={styles.when}>{dayTime(e.at)}</td><td><b className={styles.who}>{e.candidate_name}</b></td><td><span className={`${styles.pill} ${styles[`t_${t.tone}`] ?? ""}`}>{t.label}</span></td><td>{t.detail}</td></tr>; })}</tbody>
      </table></div> : <p className={styles.empty}>{en ? "No activity for this filter." : "Không có hoạt động nào."}</p>}
    </details>}
  </section>;
}
