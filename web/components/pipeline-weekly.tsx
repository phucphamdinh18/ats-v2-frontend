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
const dayMonth = (iso: string) => { const d = new Date(new Date(iso).getTime() + VN); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };

/** Pipeline › "Theo tuần": what happened to this Job's candidates in a week (Peter, 2026-12-08). */
export default function PipelineWeekly({ jobId, en }: { jobId: string; en: boolean }) {
  const thisWeek = useMemo(() => weekStart(new Date()), []);
  const [start, setStart] = useState(thisWeek);
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [states, setStates] = useState<ApplicationState[]>([]);
  const [error, setError] = useState("");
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

  const tiles = cur && prev ? [
    { key: "new", label: en ? "New applicants" : "Hồ sơ mới", v: cur.newApplicants, p: prev.newApplicants },
    { key: "screen", label: en ? "Moved to screening" : "Qua sơ loại", v: cur.screened, p: prev.screened },
    { key: "iv", label: en ? "Interviewed" : "Phỏng vấn", v: cur.interviewed, p: prev.interviewed },
    { key: "offer", label: "Offer", v: cur.offers, p: prev.offers },
    { key: "hired", label: en ? "Hired" : "Đã tuyển", v: cur.hired, p: prev.hired, good: true },
    { key: "stop", label: en ? "Stopped" : "Dừng lại", v: cur.stopped, p: prev.stopped, bad: true },
  ] : [];
  const maxBar = Math.max(1, ...weeks.map((w) => w.newApplicants + w.interviewed + w.offers + w.stopped));
  const rounds = cur ? [...cur.rounds.entries()].sort((a, b) => a[0] - b[0]) : [];
  const stops = cur ? [...cur.stops.entries()].sort((a, b) => b[1] - a[1]) : [];

  return <section className={styles.root} aria-label={en ? "Weekly activity" : "Hoạt động theo tuần"}>
    <div className={styles.card}>
      <div className={styles.head}>
        <div>
          {cur ? <p className={styles.lead}>{en
            ? <>{start.getTime() === thisWeek.getTime() ? "This week" : "That week"}: <b>{cur.newApplicants}</b> new applicants, <b>{cur.interviewed}</b> interviewed, <b>{cur.offers}</b> offers and <b>{cur.stopped}</b> stopped.</>
            : <>{start.getTime() === thisWeek.getTime() ? "Tuần này" : "Tuần đó"} có <b>{cur.newApplicants}</b> hồ sơ mới, <b>{cur.interviewed}</b> ứng viên phỏng vấn, <b>{cur.offers}</b> offer và <b>{cur.stopped}</b> hồ sơ dừng lại.</>}</p>
            : <p className={styles.lead}>{en ? "Weekly activity" : "Hoạt động trong tuần"}</p>}
          <p className={styles.sub}>{weekLabel(start)}/{new Date(start.getTime() + VN + 6 * 86_400_000).getUTCFullYear()} · {en ? "Vietnam time · counted by the date each event happened" : "giờ Việt Nam · đếm theo ngày xảy ra sự kiện"}</p>
        </div>
        <div className={styles.nav}>
          <button type="button" aria-label={en ? "Previous week" : "Tuần trước"} onClick={() => setStart(addWeeks(start, -1))}><ChevronLeft size={16}/></button>
          <span>{weekLabel(start)}</span>
          <button type="button" aria-label={en ? "Next week" : "Tuần sau"} disabled={start.getTime() >= thisWeek.getTime()} onClick={() => setStart(addWeeks(start, 1))}><ChevronRight size={16}/></button>
          {start.getTime() !== thisWeek.getTime() && <button type="button" className={styles.today} onClick={() => setStart(thisWeek)}>{en ? "This week" : "Tuần này"}</button>}
        </div>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!events && !error && <p className={styles.sub} role="status">{en ? "Loading…" : "Đang tải…"}</p>}
      {cur && <div className={styles.tiles}>{tiles.map((t) => {
        const d = t.v - t.p;
        const tone = d === 0 ? styles.eq : (d > 0) !== Boolean(t.bad) ? styles.up : styles.dn;
        return <div key={t.key} className={`${styles.tile} ${t.bad ? styles.tileBad : t.good ? styles.tileGood : ""}`}>
          <span>{t.label}</span><b>{t.v}</b>
          <i className={tone}>{d === 0 ? (en ? "same as last week" : "như tuần trước") : `${d > 0 ? "▲" : "▼"} ${Math.abs(d)} ${en ? "vs last week" : "so với tuần trước"}`}</i>
        </div>;
      })}</div>}
    </div>

    {cur && <div className={styles.grid}>
      <div className={styles.card}>
        <h3>{en ? "Interviews by round" : "Phỏng vấn theo vòng"}</h3>
        <p className={styles.sub}>{en ? "Interviews held this week and their result" : "Buổi đã diễn ra trong tuần và kết quả"}</p>
        {rounds.length ? <table className={styles.table}>
          <thead><tr><th>{en ? "Round" : "Vòng"}</th><th>{en ? "Held" : "Đã PV"}</th><th>{en ? "Passed" : "Đạt"}</th><th>{en ? "Not passed" : "Không đạt"}</th><th>{en ? "Awaiting" : "Chờ feedback"}</th><th>Hold</th></tr></thead>
          <tbody>{rounds.map(([n, r]) => <tr key={n}><td>{en ? `Round ${n}` : `Vòng ${n}`}</td><td>{r.held}</td><td className={styles.pos}>{r.passed}</td><td className={styles.neg}>{r.failed}</td><td className={styles.wait}>{r.pending}</td><td>{r.hold}</td></tr>)}</tbody>
        </table> : <p className={styles.empty}>{en ? "No interviews this week." : "Tuần này chưa có buổi phỏng vấn nào."}</p>}
        <p className={styles.sub}>{en ? "In interview now:" : "Đang ở vòng (hiện tại):"} {nowInRound.length ? nowInRound.map(([n, c]) => `${en ? "R" : "V"}${n} · ${c}`).join(", ") : "—"}</p>
      </div>
      <div className={styles.card}>
        <h3>{en ? "Why applications stopped" : "Vì sao hồ sơ dừng lại"}</h3>
        <p className={styles.sub}>{en ? `${cur.stopped} this week` : `${cur.stopped} hồ sơ trong tuần`}</p>
        {stops.length ? <ul className={styles.why}>{stops.map(([k, c]) => <li key={k}><span>{stopKeyLabel(k, en)}</span><b>{c}</b></li>)}</ul>
          : <p className={styles.empty}>{en ? "Nothing stopped this week." : "Tuần này không có hồ sơ nào dừng lại."}</p>}
      </div>
    </div>}

    {cur && <div className={styles.card}>
      <div className={styles.head}><div><h3>{en ? `Last ${WEEKS} weeks` : `${WEEKS} tuần gần nhất`}</h3><p className={styles.sub}>{en ? "Click a week to open it" : "Bấm một tuần để xem chi tiết"}</p></div>
        <div className={styles.legend}><span><i className={styles.cNew}/>{en ? "New" : "Mới"}</span><span><i className={styles.cIv}/>{en ? "Interviewed" : "Phỏng vấn"}</span><span><i className={styles.cOffer}/>Offer</span><span><i className={styles.cStop}/>{en ? "Stopped" : "Dừng lại"}</span></div></div>
      <div className={styles.trend}>{weeks.map((w, i) => <button type="button" key={w.start.getTime()} className={i === WEEKS - 1 ? styles.trendCur : undefined}
        aria-label={`${weekLabel(w.start)}: ${w.newApplicants} / ${w.interviewed} / ${w.offers} / ${w.stopped}`} onClick={() => setStart(w.start)}>
        <span className={styles.bars}>{([[w.stopped, styles.cStop], [w.offers, styles.cOffer], [w.interviewed, styles.cIv], [w.newApplicants, styles.cNew]] as const).map(([v, c], j) =>
          v ? <i key={j} className={c} style={{ height: `${(v / maxBar) * 100}%` }}/> : null)}</span>
        <small>{weekLabel(w.start).split(" – ")[0]}</small>
      </button>)}</div>
    </div>}

    {cur && <div className={styles.card}>
      <h3>{en ? "This week's log" : "Nhật ký trong tuần"}</h3>
      <p className={styles.sub}>{en ? "Every number above comes from this list" : "Danh sách đứng sau mọi con số ở trên"}</p>
      {cur.events.length ? <div className={styles.scroll}><table className={styles.table}>
        <thead><tr><th>{en ? "Date" : "Ngày"}</th><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Event" : "Sự kiện"}</th><th>{en ? "Details" : "Chi tiết"}</th></tr></thead>
        <tbody>{cur.events.map((e, i) => { const t = eventText(e, en); return <tr key={`${e.application_id}:${e.kind}:${e.at}:${i}`}>
          <td>{dayMonth(e.at)}</td><td>{e.candidate_name}</td><td><span className={`${styles.pill} ${styles[`t_${t.tone}`] ?? ""}`}>{t.label}</span></td><td>{t.detail}</td></tr>; })}</tbody>
      </table></div> : <p className={styles.empty}>{en ? "No activity this week." : "Tuần này chưa có hoạt động nào."}</p>}
      <p className={styles.foot}>{en ? "Each candidate counts once per metric per week. The Recruitment report uses the same event history." : "Mỗi ứng viên được đếm 1 lần cho mỗi chỉ số trong 1 tuần. Báo cáo tuyển dụng dùng cùng lịch sử sự kiện."}</p>
    </div>}
  </section>;
}
