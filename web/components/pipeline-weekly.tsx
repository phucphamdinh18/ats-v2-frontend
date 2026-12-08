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
  const rounds = cur ? [...cur.rounds.entries()].sort((a, b) => a[0] - b[0]) : [];
  const rejectRows = cur ? [...cur.rejectReasons.entries()].sort((a, b) => b[1] - a[1]) : [];
  const withdrawRows = cur ? [...cur.withdrawReasons.entries()].sort((a, b) => b[1] - a[1]) : [];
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
  const groupOf = (k: string) => ["NEW", "MOVED_SCREEN", "MOVED_INTERVIEW"].includes(k) ? "flow" : k.startsWith("INTERVIEW") ? "interview"
    : ["OFFER", "OFFER_READY"].includes(k) ? "offer" : k === "HIRED" ? "hired" : "stop";
  const filters = [
    { key: "all", label: en ? "All" : "Tất cả" }, { key: "flow", label: en ? "Applications" : "Hồ sơ" },
    { key: "interview", label: en ? "Interviews" : "Phỏng vấn" }, { key: "offer", label: "Offer" },
    { key: "hired", label: en ? "Hired" : "Đã tuyển" }, { key: "stop", label: en ? "Rejected / withdrew" : "Loại / rút" },
  ];
  const logRows = cur ? cur.events.filter((e) => logFilter === "all" || groupOf(e.kind) === logFilter) : [];
  const reasonList = (rows: [string, number][], tone: string, empty: string) => rows.length
    ? <ul className={styles.why}>{rows.map(([k, c]) => <li key={k}><span>{stopKeyLabel(k, en).replace(/^(Bị loại|Rejected|Ứng viên rút|Withdrew) · /, "")}</span><b className={styles[`n_${tone}`]}>{c}</b></li>)}</ul>
    : <p className={styles.empty}>{empty}</p>;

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

    {cur && <div className={styles.grid3}>
      <div className={styles.card}>
        <h3>{en ? "Interviews by round" : "Phỏng vấn theo vòng"}</h3>
        <p className={styles.sub}>{en ? "Interviews held this week" : "Buổi phỏng vấn đã diễn ra trong tuần"}</p>
        {rounds.length ? <table className={styles.table}>
          <thead><tr><th>{en ? "Round" : "Vòng"}</th><th>{en ? "Held" : "Đã PV"}</th><th>{en ? "Passed" : "Đạt"}</th><th>{en ? "Failed" : "Không đạt"}</th><th>{en ? "Awaiting" : "Chờ FB"}</th><th>Hold</th></tr></thead>
          <tbody>{rounds.map(([n, r]) => <tr key={n}><td>{en ? `Round ${n}` : `Vòng ${n}`}</td><td>{r.held}</td><td className={styles.pos}>{r.passed}</td><td className={styles.neg}>{r.failed}</td><td className={styles.wait}>{r.pending}</td><td>{r.hold}</td></tr>)}</tbody>
        </table> : <p className={styles.empty}>{en ? "No interviews this week." : "Không có buổi phỏng vấn nào."}</p>}
        <p className={styles.foot}>{en ? "In interview now:" : "Đang chờ phỏng vấn:"} {nowInRound.length ? nowInRound.map(([n, c]) => `${en ? "Round" : "Vòng"} ${n}: ${c}`).join(" · ") : "—"}</p>
      </div>
      <div className={styles.card}>
        <h3><span className={`${styles.dot} ${styles.n_red}`}/>{en ? "Rejected" : "Bị loại"} <small className={styles.count}>{cur.rejected}</small></h3>
        <p className={styles.sub}>{en ? "Our decision, by reason" : "Do mình loại, theo lý do"}</p>
        {reasonList(rejectRows, "red", en ? "No one rejected this week." : "Không có ai bị loại.")}
      </div>
      <div className={styles.card}>
        <h3><span className={`${styles.dot} ${styles.n_grey}`}/>{en ? "Withdrew" : "Ứng viên rút"} <small className={styles.count}>{cur.withdrew}</small></h3>
        <p className={styles.sub}>{en ? "Candidate's decision, incl. declined offers" : "Do ứng viên, gồm cả từ chối offer"}</p>
        {reasonList(withdrawRows, "grey", en ? "No one withdrew this week." : "Không có ai rút.")}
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
