"use client";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addWeeks, eventText, listApplicationStates, listJobActivity, outcomeError, stopKeyLabel, summarizeWeek, weekLabel, weekStart,
  type ActivityEvent, type ApplicationState,
} from "@/lib/application-outcomes";
import styles from "./pipeline-weekly.module.css";

const WEEKS = 8;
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
  const trendRows: { label: string; get: (w: (typeof weeks)[number]) => number; tone: string }[] = [
    { label: en ? "New applicants" : "Hồ sơ mới", get: (w) => w.newApplicants, tone: "blue" },
    { label: en ? "Interviewed" : "Đã phỏng vấn", get: (w) => w.interviewed, tone: "blue" },
    { label: "Offer", get: (w) => w.offers, tone: "purple" },
    { label: en ? "Hired" : "Đã tuyển", get: (w) => w.hired, tone: "green" },
    { label: en ? "Rejected" : "Bị loại", get: (w) => w.rejected, tone: "red" },
    { label: en ? "Withdrew" : "Ứng viên rút", get: (w) => w.withdrew, tone: "grey" },
  ];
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
          <h3 className={styles.title}>{en ? "Weekly report" : "Báo cáo tuần"} · {weekLabel(start)}/{new Date(start.getTime() + VN + 6 * 86_400_000).getUTCFullYear()}</h3>
          {cur && <p className={styles.lead}>{en
            ? <>{isThisWeek ? "This week" : "That week"}: <b>{cur.newApplicants}</b> new, <b>{cur.interviewed}</b> interviewed, <b>{cur.offers}</b> offers, <b>{cur.hired}</b> hired · <b>{cur.rejected}</b> rejected, <b>{cur.withdrew}</b> withdrew.</>
            : <>{isThisWeek ? "Tuần này" : "Tuần đó"}: <b>{cur.newApplicants}</b> hồ sơ mới, <b>{cur.interviewed}</b> phỏng vấn, <b>{cur.offers}</b> offer, <b>{cur.hired}</b> tuyển · <b>{cur.rejected}</b> bị loại, <b>{cur.withdrew}</b> rút.</>}</p>}
          <p className={styles.sub}>{en ? "Vietnam time · counted by the date each event happened · each candidate once per metric" : "Giờ Việt Nam · đếm theo ngày xảy ra · mỗi ứng viên tính 1 lần cho mỗi chỉ số"}</p>
        </div>
        <div className={styles.nav}>
          <button type="button" aria-label={en ? "Previous week" : "Tuần trước"} onClick={() => setStart(addWeeks(start, -1))}><ChevronLeft size={16}/></button>
          <span>{weekLabel(start)}</span>
          <button type="button" aria-label={en ? "Next week" : "Tuần sau"} disabled={isThisWeek} onClick={() => setStart(addWeeks(start, 1))}><ChevronRight size={16}/></button>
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
      <h3>{en ? `Last ${WEEKS} weeks` : `${WEEKS} tuần gần nhất`}</h3>
      <p className={styles.sub}>{en ? "Click a week to open it" : "Bấm vào tuần để xem chi tiết tuần đó"}</p>
      <div className={styles.scroll}><table className={`${styles.table} ${styles.trendTable}`}>
        <thead><tr><th>{en ? "Metric" : "Chỉ số"}</th>{weeks.map((w, i) => <th key={w.start.getTime()} className={i === WEEKS - 1 ? styles.curCol : undefined}>
          <button type="button" className={styles.weekBtn} onClick={() => setStart(w.start)}>{weekLabel(w.start).split(" – ")[0]}</button></th>)}<th>{en ? "Total" : "Tổng"}</th></tr></thead>
        <tbody>{trendRows.map((r) => { const vals = weeks.map(r.get); const max = Math.max(1, ...vals); return <tr key={r.label}>
          <td><span className={`${styles.dot} ${styles[`n_${r.tone}`]}`}/>{r.label}</td>
          {vals.map((v, i) => <td key={i} className={`${styles.num} ${i === WEEKS - 1 ? styles.curCol : ""}`}>
            {v ? <span className={`${styles.heat} ${styles[`h_${r.tone}`]}`} style={{ opacity: 0.35 + 0.65 * (v / max) }}>{v}</span> : <span className={styles.zero}>·</span>}</td>)}
          <td className={styles.num}><b>{vals.reduce((a, b) => a + b, 0)}</b></td>
        </tr>; })}</tbody>
      </table></div>
    </div>}

    {cur && <div className={styles.card}>
      <div className={styles.head}><div><h3>{en ? "Activity log" : "Nhật ký hoạt động"}</h3><p className={styles.sub}>{en ? "Every number above comes from this list" : "Mọi con số ở trên đều lấy từ danh sách này"}</p></div>
        <div className={styles.chips} role="group" aria-label={en ? "Filter log" : "Lọc nhật ký"}>{filters.map((f) => {
          const n = f.key === "all" ? cur.events.length : cur.events.filter((e) => groupOf(e.kind) === f.key).length;
          return <button key={f.key} type="button" aria-pressed={logFilter === f.key} className={logFilter === f.key ? styles.chipOn : undefined} onClick={() => setLogFilter(f.key)}>{f.label} <small>{n}</small></button>;
        })}</div></div>
      {logRows.length ? <div className={styles.scroll}><table className={styles.table}>
        <thead><tr><th>{en ? "Time" : "Thời gian"}</th><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Event" : "Sự kiện"}</th><th>{en ? "Details" : "Chi tiết"}</th></tr></thead>
        <tbody>{logRows.map((e, i) => { const t = eventText(e, en); return <tr key={`${e.application_id}:${e.kind}:${e.at}:${i}`}>
          <td className={styles.when}>{dayTime(e.at)}</td><td><b className={styles.who}>{e.candidate_name}</b></td><td><span className={`${styles.pill} ${styles[`t_${t.tone}`] ?? ""}`}>{t.label}</span></td><td>{t.detail}</td></tr>; })}</tbody>
      </table></div> : <p className={styles.empty}>{en ? "No activity for this filter." : "Không có hoạt động nào."}</p>}
    </div>}
  </section>;
}
