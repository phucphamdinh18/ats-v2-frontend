"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, Info, Lock, LockOpen, Link2, ListChecks, Pencil, Printer, RefreshCw, RotateCcw, Search, Sparkles } from "lucide-react";
import type { Job } from "@/lib/policy";
import { outcomeError } from "@/lib/application-outcomes";
import { jobsInScope, OTHER_SOURCE, periodRange, unitOf, UNSET, type JobData, type PeriodRange } from "@/lib/recruitment-report";
import {
  buildDashboard, DASH_PERIODS, filterJobs, generateNarrative, getNarrative, linked, loadAll, lockNarrative, narrativeFacts, narrativeKey,
  reasonTag, saveNarrative, sectionOf, bilingual, missingLang, pickText, translateNarrative, STUCK_DAYS, stopName, weakestStep,
  type Bilingual, type Dashboard, type DashPeriod, type Narrative, type NarrativeText, type Stage, type StuckJob,
} from "@/lib/hiring-dashboard";
import { useLanguage } from "./language";
import { Calc, InfoTip } from "./info-tip";
import styles from "./hiring-dashboard.module.css";

const dash = "—";
const VN = 7 * 3600_000;
const ymd = (d: Date) => { const l = new Date(d.getTime() + VN); return { y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate() }; };
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");
const fmt = (n: number) => n.toLocaleString("vi-VN");
const when = (iso?: string | null) => { if (!iso) return ""; const x = ymd(new Date(iso)); const l = new Date(new Date(iso).getTime() + VN); return `${String(l.getUTCHours()).padStart(2, "0")}:${String(l.getUTCMinutes()).padStart(2, "0")} ${x.d}/${x.m}`; };

type Focus = { id: string; tags: string[]; text: string };

export default function HiringDashboard({ jobs, onRefresh, admin = false, onOpenJob }: {
  jobs: Job[]; onRefresh?: () => Promise<unknown> | void; admin?: boolean; onOpenJob?: (job: Job) => void;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [period, setPeriod] = useState<DashPeriod>("quarter");
  const [unit, setUnit] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [data, setData] = useState<JobData[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [hover, setHover] = useState<Focus | null>(null);
  const [pinned, setPinned] = useState<Focus | null>(null);
  const [narrative, setNarrative] = useState<Narrative | null>(null);
  const [aiState, setAiState] = useState<{ busy: boolean; error: string; sqlMissing: boolean }>({ busy: false, error: "", sqlMissing: false });
  const [draft, setDraft] = useState<NarrativeText | null>(null);
  const [saving, setSaving] = useState(false);
  const ticket = useRef(0);
  const loadRange = useMemo(() => periodRange("year", now), [now]);
  const scope = useMemo(() => jobsInScope(jobs, loadRange.from, loadRange.to), [jobs, loadRange]);
  const load = useCallback(async () => {
    const mine = ++ticket.current;
    setBusy(true); setError("");
    try {
      const result = await loadAll(scope, loadRange.from, loadRange.to, () => mine === ticket.current);
      if (mine === ticket.current) setData(result);
    } catch (cause) {
      if (mine === ticket.current) setError(outcomeError(cause, en));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }, [scope, loadRange, en]);
  useEffect(() => { void load(); return () => { ticket.current++; }; }, [load]);

  const units = useMemo(() => [...new Set(scope.map(unitOf))].sort(), [scope]);
  const sections = useMemo(() => [...new Set(scope.filter((j) => unit === "ALL" || unitOf(j) === unit).map(sectionOf))].sort(), [scope, unit]);
  const label = (k: string) => (k === UNSET ? tr("Chưa có", "Not set") : k);
  const d = useMemo(() => (data ? buildDashboard(filterJobs(data, unit, section), now, period) : null), [data, unit, section, now, period]);

  const periodTab = (p: DashPeriod) => ({ month: tr("Tháng", "Month"), quarter: tr("Quý", "Quarter"), year: tr("Năm", "Year") })[p];
  const periodName = (r: PeriodRange, e = en) => {
    const tr = (vi: string, x: string) => (e ? x : vi);
    const s = ymd(r.start);
    if (r.period === "year") return `${tr("Năm", "Year")} ${s.y}`;
    if (r.period === "quarter") return `Q${Math.floor((s.m - 1) / 3) + 1}/${s.y}`;
    return `${tr("Tháng", "Month")} ${s.m}/${s.y}`;
  };
  const prevName = (r: PeriodRange, e = en) => {
    const tr = (vi: string, x: string) => (e ? x : vi);
    const s = ymd(r.prevStart);
    if (r.period === "year") return String(s.y);
    if (r.period === "quarter") return `Q${Math.floor((s.m - 1) / 3) + 1}/${s.y}`;
    return `${tr("T", "M")}${s.m}/${s.y}`;
  };
  const stageVi: Record<Stage, string> = { new: "Ứng tuyển", screen: "Sơ loại đạt", interview: "Phỏng vấn", offer: "Offer", hire: "Hired" };
  const stageName: Record<Stage, string> = en ? { new: "Applied", screen: "Screened", interview: "Interviewed", offer: "Offer", hire: "Hired" } : stageVi;
  const kindName = (s: StuckJob, e = en) => { const tr = (vi: string, x: string) => (e ? x : vi); return ({
    feedback: tr("Phỏng vấn · chờ feedback", "Interview · awaiting feedback"),
    noInterview: tr("Phỏng vấn · chưa có lịch", "Interview · not booked"),
    offerApproval: tr("Offer · chờ duyệt / gửi", "Offer · approval or sending"),
    offerReply: tr("Offer · chờ ứng viên trả lời", "Offer · awaiting reply"),
    screening: tr("Sơ loại", "Screening"),
    sourcing: tr("Thiếu ứng viên", "Not enough candidates"),
  })[s.kind]; };
  const ruleStep = (s: StuckJob) => ({
    feedback: tr(`HM chốt feedback ${s.count} ứng viên`, `HM to close feedback on ${s.count}`),
    noInterview: tr(`Đặt lịch PV cho ${s.count} ứng viên`, `Book interviews for ${s.count}`),
    offerApproval: tr("Người duyệt xử lý offer", "Approver to decide the offer"),
    offerReply: tr("Nhắc ứng viên trả lời offer", "Remind candidate to reply"),
    screening: tr(`Sơ loại ${s.count} hồ sơ`, `Screen ${s.count} applications`),
    sourcing: tr("Thêm nguồn / xem lại JD", "Add sourcing / review JD"),
  })[s.kind];
  const sourceName = (s: string) => (s === OTHER_SOURCE ? tr("Khác / chưa ghi nguồn", "Other / not recorded") : label(s));

  /* ---------- AI / edited text ---------- */
  const key = d ? narrativeKey(period, d.range.start, unit, section) : null;
  // Facts always use Vietnamese labels: the AI writes both languages from them, so switching VI/EN reuses the same text.
  const facts = useMemo(() => (d ? narrativeFacts(d, { period: periodName(d.range, false), previous: prevName(d.range, false), stage: (s) => stageVi[s], reason: (k) => stopName(k, false), kind: (s) => kindName(s, false) }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d]);
  const factsJson = facts ? JSON.stringify(facts) : "";
  const asked = useRef(new Set<string>());
  const lang = en ? "en" : "vi";
  // Admin only: fill the language an edited / locked text is missing, then reload (keeps editor / locker names).
  const translate = useCallback(async (k: string) => {
    setAiState((s) => ({ ...s, busy: true, error: "" }));
    try { await translateNarrative(k); const n = await getNarrative(k); setNarrative(n); setAiState((s) => ({ ...s, busy: false })); }
    catch (e) { setAiState((s) => ({ ...s, busy: false, error: e instanceof Error ? e.message : String(e) })); }
  }, []);
  useEffect(() => {
    if (!key || !facts) return;
    let alive = true;
    setNarrative(null); setDraft(null);
    (async () => {
      let n: Narrative | null = null;
      try { n = await getNarrative(key); if (alive) { setNarrative(n); setAiState((s) => ({ ...s, sqlMissing: false, error: "" })); } }
      catch { if (alive) setAiState({ busy: false, error: "", sqlMissing: true }); return; }
      if (!admin || !alive) return;
      if (n?.edited && missingLang(n.edited) && !asked.current.has(`tr|${key}`)) { asked.current.add(`tr|${key}`); await translate(key); }
      const ask = `${key}|${factsJson}`;
      if (n?.locked || asked.current.has(ask)) return;
      asked.current.add(ask);
      if (alive) setAiState((s) => ({ ...s, busy: true, error: "" }));
      try { const g = await generateNarrative(key, facts); if (alive && g) setNarrative((p) => ({ ...g, edited_by_name: p?.edited_by_name, locked_by_name: p?.locked_by_name })); if (alive) setAiState((s) => ({ ...s, busy: false })); }
      catch (e) { if (alive) setAiState((s) => ({ ...s, busy: false, error: e instanceof Error ? e.message : String(e) })); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, factsJson, admin]);
  const regenerate = async () => {
    if (!key || !facts) return;
    setAiState((s) => ({ ...s, busy: true, error: "" }));
    try { const g = await generateNarrative(key, facts, true); if (g) setNarrative((p) => ({ ...g, edited_by_name: p?.edited_by_name, locked_by_name: p?.locked_by_name })); setAiState((s) => ({ ...s, busy: false })); }
    catch (e) { setAiState((s) => ({ ...s, busy: false, error: e instanceof Error ? e.message : String(e) })); }
  };

  const focus = pinned ?? hover;
  const lk = (id: string, tags: string[]) => (!focus ? "" : focus.id === id || linked(tags, focus.tags) ? styles.lit : styles.dim);
  const bind = (id: string, tags: string[], text: string) => ({
    onMouseEnter: () => setHover({ id, tags, text }),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover({ id, tags, text }),
    onBlur: () => setHover(null),
    onClick: () => setPinned((p) => (p?.id === id ? null : { id, tags, text })),
  });

  return <section className={styles.root} aria-label={tr("Dashboard tuyển dụng", "Hiring dashboard")} data-print-root="">
    <header className={styles.top}>
      <div>
        <div className={styles.crumb}>{tr("Dành cho CEO · Section Head · HRM · các Job bạn được xem", "For CEO · Section Head · HRM · Jobs you can see")}</div>
        <h1 className={styles.title}>{tr("Dashboard tuyển dụng", "Hiring dashboard")}</h1>
      </div>
    </header>
    <div className={styles.bar}>
      <div className={styles.tabs} role="tablist" aria-label={tr("Kỳ", "Period")}>
        {DASH_PERIODS.map((p) => <button key={p} type="button" role="tab" aria-selected={p === period} className={p === period ? styles.tabOn : undefined} onClick={() => setPeriod(p)}>{periodTab(p)}</button>)}
      </div>
      {d && <span className={styles.chip}><b>{periodName(d.range)}</b> · {tr("so với cùng số ngày", "vs the same days of")} {prevName(d.range)}</span>}
      <label className={styles.select}><span>Department</span>
        <select value={unit} onChange={(e) => { setUnit(e.target.value); setSection("ALL"); }}>
          <option value="ALL">{tr("Tất cả", "All")}</option>
          {units.map((u) => <option key={u} value={u}>{label(u)}</option>)}
        </select>
      </label>
      <label className={styles.select}><span>Section</span>
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="ALL">{tr("Tất cả", "All")}</option>
          {sections.map((u) => <option key={u} value={u}>{label(u)}</option>)}
        </select>
      </label>
      <span className={styles.grow}/>
      {admin && <button type="button" className={styles.action} data-no-print="" onClick={() => window.print()}><Printer size={14} aria-hidden="true"/>{tr("Xuất PDF", "Export PDF")}</button>}
      <button type="button" className={styles.action} disabled={busy} data-no-print="" onClick={async () => { setNow(new Date()); await onRefresh?.(); }}>
        <RefreshCw size={14} aria-hidden="true"/>{tr("Cập nhật số liệu", "Refresh")}
      </button>
    </div>

    <div className={styles.legend} aria-label={tr("Cách đọc ký hiệu", "How to read the symbols")}>
      <b>{tr("Cách đọc", "How to read")}</b>
      <span><i className={styles.lgNow}/>{tr("Kỳ đang xem", "Selected period")}</span>
      <span><i className={styles.lgPrev}/>{tr("Kỳ so sánh (viền hoặc vạch xám)", "Comparison period (outline or grey tick)")}</span>
      <span><em className={styles.good}>▲▼</em>{tr("xanh = tốt hơn", "green = better")}</span>
      <span><em className={styles.bad}>▲▼</em>{tr("đỏ = xấu hơn", "red = worse")}</span>
      <span><em>±</em>{tr("chênh lệch so với kỳ so sánh", "change vs the comparison period")}</span>
      <span><em>{tr("điểm", "pts")}</em>{tr("chênh lệch giữa hai tỷ lệ %, ví dụ 65% → 74% = +9 điểm", "difference between two percentages, e.g. 65% → 74% = +9 pts")}</span>
      <span><em>{dash}</em>{tr("chưa có số để tính hoặc để so", "no data to calculate or compare yet")}</span>
      <span><Info size={14} aria-hidden="true"/>{tr("rê chuột hoặc bấm để xem cách tính", "hover or click for the formula")}</span>
    </div>

    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!d && !error && <p className={styles.muted}>{tr("Đang tải hoạt động từ ATS…", "Loading ATS activity…")}</p>}
    {d && body(d)}
  </section>;

  function body(d: Dashboard) {
    const prev = prevName(d.range);
    const fillDiff = d.fill.now.pct != null && d.fill.before.pct != null ? d.fill.now.pct - d.fill.before.pct : null;
    const ttfDiff = d.timeToFill.now != null && d.timeToFill.before != null ? d.timeToFill.now - d.timeToFill.before : null;
    const ttcDiff = d.timeToClose.now != null && d.timeToClose.before != null ? d.timeToClose.now - d.timeToClose.before : null;
    const oaDiff = d.offerAccept.now.pct != null && d.offerAccept.before.pct != null ? d.offerAccept.now.pct - d.offerAccept.before.pct : null;
    const newDiff = d.pipeline.newNow - d.pipeline.newBefore;
    const weak = weakestStep(d.funnel);
    const stuckLong = d.stuck.filter((s) => s.idleDays >= STUCK_DAYS);
    const enoughReasons = d.stopInfo.analysed >= 3;
    const topStop = enoughReasons ? d.stops[0] : undefined;
    const offerTags = ["offer", "hire", ...["SALARY_MISMATCH", "COMPENSATION", "ACCEPTED_OTHER_OFFER", "OFFER_DECLINED"].map(reasonTag)];

    /* ---- Rule-based text (fallback when there is no AI or edited text) ---- */
    const rule: NarrativeText = (() => {
      const lead = d.fill.now.den
        ? tr(`${periodName(d.range)}: đã lấp ${d.fill.now.num}/${d.fill.now.den} HC (${d.fill.now.pct}%${fillDiff != null && d.hasPrev ? `, ${signed(fillDiff)} điểm so với ${prev}` : ""})`,
          `${periodName(d.range)}: ${d.fill.now.num} of ${d.fill.now.den} HC filled (${d.fill.now.pct}%${fillDiff != null && d.hasPrev ? `, ${signed(fillDiff)} pts vs ${prev}` : ""})`)
        : tr(`${periodName(d.range)}: chưa có Job đang tuyển`, `${periodName(d.range)}: no live Jobs`);
      const conclusion = stuckLong.length
        ? tr(`${lead}, nhưng ${stuckLong.length} Job đứng yên từ ${STUCK_DAYS} ngày trở lên (${[...new Set(stuckLong.map((s) => stageName[s.stage]))].join(", ")}).`, `${lead}, but ${stuckLong.length} Job(s) idle for ${STUCK_DAYS}+ days (${[...new Set(stuckLong.map((s) => stageName[s.stage]))].join(", ")}).`)
        : tr(`${lead}, không có Job đứng yên quá ${STUCK_DAYS} ngày.`, `${lead}, no Job idle for over ${STUCK_DAYS} days.`);
      const happening = tr(
        `Mở mới ${d.opened.now} HC, tuyển được ${d.report.hires.now} người${d.hasPrev ? ` (${prev}: ${d.opened.before} HC mở, ${d.report.hires.before} người)` : ""}. Còn thiếu ${d.backlog} HC trên ${d.pipeline.jobs} Job đang tuyển${d.timeToClose.now != null ? `; Job đóng trung bình sau ${d.timeToClose.now} ngày` : ""}.`,
        `${d.opened.now} HC opened, ${d.report.hires.now} hired${d.hasPrev ? ` (${prev}: ${d.opened.before} opened, ${d.report.hires.before} hired)` : ""}. ${d.backlog} HC still open on ${d.pipeline.jobs} live Jobs${d.timeToClose.now != null ? `; Jobs close after ${d.timeToClose.now} days on average` : ""}.`);
      const why = [
        weak ? tr(`Tỷ lệ thấp nhất ở bước → ${stageName[weak.key]}: ${weak.conv}%${weak.convBefore != null ? ` (${prev}: ${weak.convBefore}%)` : ""}.`, `Lowest step → ${stageName[weak.key]}: ${weak.conv}%${weak.convBefore != null ? ` (${prev}: ${weak.convBefore}%)` : ""}.`) : "",
        topStop ? tr(`${topStop.share}% hồ sơ dừng vì "${stopName(topStop.key, en)}".`, `${topStop.share}% of stops: "${stopName(topStop.key, en)}".`) : "",
      ].filter(Boolean).join(" ") || tr("Chưa đủ dữ liệu để chỉ ra nguyên nhân.", "Not enough data to point to a cause yet.");
      const next = d.stuck.slice(0, 3).map((s) => `${s.job.title}: ${ruleStep(s)}`);
      return { conclusion, happening, why, next: next.length ? next : [tr("Không có việc khẩn theo quy tắc ATS.", "No urgent action from the ATS rules.")], jobs: [] };
    })();
    const picked = pickText(narrative?.edited, lang) ?? pickText(narrative?.ai, lang);
    const shown: NarrativeText = picked?.text ?? rule;
    const otherLang = picked != null && picked.lang !== lang;
    const source: "locked" | "edited" | "ai" | "rule" = narrative?.locked ? "locked" : narrative?.edited ? "edited" : narrative?.ai ? "ai" : "rule";
    const jobStep = (s: StuckJob) => shown.jobs?.find((j) => j.id === s.job.id)?.next || ruleStep(s);
    const startEdit = () => setDraft({ ...shown, next: [...shown.next], jobs: d.stuck.map((s) => ({ id: s.job.id, next: jobStep(s) })) });
    const run = async (fn: () => Promise<Narrative>) => {
      setSaving(true); setAiState((s) => ({ ...s, error: "" }));
      try { const n = await fn(); setNarrative(n); setDraft(null); if (key && n?.edited && missingLang(n.edited)) void translate(key); }
      catch (e) { setAiState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) })); } finally { setSaving(false); }
    };
    const current = (): NarrativeText => ({ ...shown, jobs: d.stuck.map((s) => ({ id: s.job.id, next: jobStep(s) })) });
    // Lock keeps both languages: the shown text in this language plus the other language when the AI / edit already has it.
    const lockText = (): Bilingual => (otherLang ? bilingual(narrative?.edited ?? narrative?.ai) : { ...bilingual(source === "edited" ? narrative?.edited : source === "ai" ? narrative?.ai : null), [lang]: current() });

    /* ---- KPI tiles ---- */
    type Kpi = { id: string; tags: string[]; label: string; tip: [string, ReactNode]; value: string; sub: string; diff: string | null; good: boolean | null; now: number; before: number | null; max: number; text: string };
    const kpis: Kpi[] = [
      { id: "k_fill", tags: ["hire", "trend"], label: "HC Fill Rate", tip: [tr("Tỷ lệ chỗ cần tuyển đã có người.", "Share of headcount that already has a person."), tr("HC đã lấp ÷ tổng HC của các Job đang xem. HC đã lấp = ứng viên Hired + ứng viên đã nhận offer (chờ onboard), không vượt quá HC của từng Job.", "Filled HC ÷ total HC of the Jobs in view. Filled = hired + offer accepted (waiting to onboard), capped at each Job's HC.")], value: d.fill.now.pct == null ? dash : `${d.fill.now.pct}%`,
        sub: tr(`${d.fill.now.num}/${d.fill.now.den} HC đã lấp`, `${d.fill.now.num}/${d.fill.now.den} HC filled`),
        diff: fillDiff == null || !d.hasPrev ? null : `${signed(fillDiff)} ${tr("điểm", "pts")}`, good: fillDiff == null || !fillDiff ? null : fillDiff > 0,
        now: d.fill.now.pct ?? 0, before: d.hasPrev ? d.fill.before.pct : null, max: 100,
        text: tr(`HC Fill Rate: ${d.fill.now.num}/${d.fill.now.den} HC đã lấp (hired hoặc đã nhận offer). Liên quan: bước Hired và xu hướng HC.`, `HC fill rate: ${d.fill.now.num}/${d.fill.now.den} HC filled. Linked: Hired step and the HC trend.`) },
      { id: "k_ttc", tags: ["hire", "trend", "close"], label: tr("Số ngày để đóng Job", "Avg Time-to-Close Job"), tip: [tr("Trung bình mất bao lâu để tuyển đủ và đóng một Job.", "How long it takes on average to fill and close a Job."), tr("Trung bình (ngày đóng Job − ngày duyệt Job). Chỉ tính Job đóng trong kỳ và đã tuyển được người; Job hủy không tính. Càng thấp càng tốt.", "Average of (close date − approval date). Only Jobs closed in the period with a hire; cancelled Jobs excluded. Lower is better.")], value: d.timeToClose.now == null ? dash : tr(`${d.timeToClose.now} ngày`, `${d.timeToClose.now} d`),
        sub: tr(`Từ duyệt Job đến đóng · ${d.timeToClose.jobs} Job đã đóng trong kỳ`, `Approval to close · ${d.timeToClose.jobs} Jobs closed`),
        diff: ttcDiff == null ? null : `${signed(ttcDiff)} ${tr("ngày", "d")}`, good: ttcDiff == null || !ttcDiff ? null : ttcDiff < 0,
        now: d.timeToClose.now ?? 0, before: d.timeToClose.before, max: Math.max(1, d.timeToClose.now ?? 0, d.timeToClose.before ?? 0),
        text: tr(`Job tuyển đủ người được đóng trung bình sau ${d.timeToClose.now ?? dash} ngày kể từ ngày duyệt (${prev}: ${d.timeToClose.before ?? dash}).`, `Filled Jobs close ${d.timeToClose.now ?? dash} days after approval on average (${prev}: ${d.timeToClose.before ?? dash}).`) },
      { id: "k_ttf", tags: ["interview", "offer"], label: "Avg Time-to-Fill", tip: [tr("Trung bình mất bao lâu để có một người cho Job.", "How long it takes on average to get one person for a Job."), tr("Với mỗi người hired trong kỳ: ngày hired − ngày duyệt Job; rồi lấy trung bình. Càng thấp càng tốt.", "For each person hired in the period: hire date − Job approval date; then averaged. Lower is better.")], value: d.timeToFill.now == null ? dash : tr(`${d.timeToFill.now} ngày`, `${d.timeToFill.now} d`),
        sub: tr("Từ duyệt Job đến từng người hired", "Job approval to each hire"),
        diff: ttfDiff == null ? null : `${signed(ttfDiff)} ${tr("ngày", "d")}`, good: ttfDiff == null || !ttfDiff ? null : ttfDiff < 0,
        now: d.timeToFill.now ?? 0, before: d.timeToFill.before, max: Math.max(1, d.timeToFill.now ?? 0, d.timeToFill.before ?? 0),
        text: tr("Time-to-Fill bị kéo dài chủ yếu ở Phỏng vấn và Offer: xem các Job đang kẹt ở hai bước này.", "Time to fill grows mostly at Interview and Offer: see the Jobs stuck there.") },
      { id: "k_pipe", tags: ["new", "screen", "interview"], label: "Active Pipeline", tip: [tr("Số ứng viên đang được xử lý ngay lúc này.", "Candidates being processed right now."), tr("Ứng viên còn hoạt động (chưa hired, chưa bị loại, chưa rút) ở các Job đang xem. Số ± so sánh số ứng viên MỚI trong kỳ với kỳ so sánh.", "Candidates still active (not hired, rejected or withdrawn) on the Jobs in view. The ± compares NEW candidates in the period with the comparison period.")], value: fmt(d.pipeline.active),
        sub: tr(`ứng viên đang xử lý · ${d.pipeline.jobs} Job · ${d.pipeline.newNow} mới`, `active · ${d.pipeline.jobs} Jobs · ${d.pipeline.newNow} new`),
        diff: d.hasPrev ? `${signed(newDiff)} ${tr("mới", "new")}` : null, good: !d.hasPrev || !newDiff ? null : newDiff > 0,
        now: d.pipeline.newNow, before: d.hasPrev ? d.pipeline.newBefore : null, max: Math.max(1, d.pipeline.newNow, d.pipeline.newBefore),
        text: tr(`${d.pipeline.active} ứng viên đang xử lý; ${d.pipeline.newNow} ứng viên mới trong kỳ (${prev}: ${d.pipeline.newBefore}).`, `${d.pipeline.active} active candidates; ${d.pipeline.newNow} new this period (${prev}: ${d.pipeline.newBefore}).`) },
      { id: "k_offer", tags: offerTags, label: "Offer Accept Rate", tip: [tr("Trong các offer đã có kết quả, bao nhiêu % được ứng viên nhận.", "Of the offers with an answer, the share candidates accepted."), tr("Offer được nhận ÷ (nhận + từ chối + hết hạn). Chỉ tính offer gửi trong kỳ; offer chưa có trả lời không tính.", "Accepted ÷ (accepted + declined + expired). Offers sent in the period only; unanswered offers are not counted.")], value: d.offerAccept.now.pct == null ? dash : `${d.offerAccept.now.pct}%`,
        sub: tr(`${d.offerAccept.now.num}/${d.offerAccept.now.den} offer được nhận`, `${d.offerAccept.now.num}/${d.offerAccept.now.den} accepted`),
        diff: oaDiff == null ? null : `${signed(oaDiff)} ${tr("điểm", "pts")}`, good: oaDiff == null || !oaDiff ? null : oaDiff > 0,
        now: d.offerAccept.now.pct ?? 0, before: d.offerAccept.before.pct, max: 100,
        text: tr("Offer Accept Rate: offer bị từ chối thường do lương hoặc nhận offer khác. Xem các lý do dừng ở bước Offer.", "Offer accept rate: declines are usually pay or another offer. See the Offer stop reasons.") },
    ];

    const maxFunnel = Math.max(1, ...d.funnel.flatMap((f) => [f.now, f.before]));
    const maxTrend = Math.max(1, ...d.trend.flatMap((t) => [t.opened, t.hired]));
    const best = [...d.channels].filter((c) => c.source !== OTHER_SOURCE && c.hires.now > 0).sort((a, b) => b.hires.now - a.hires.now || (b.conversion ?? 0) - (a.conversion ?? 0))[0];
    const maxConv = Math.max(1, ...d.channels.map((c) => c.conversion ?? 0));

    return <>
      <section className={styles.summary} aria-label={tr("Kết luận", "Conclusion")}>
        <div className={styles.summaryHead}>
          <span>{tr(`Kết luận ${periodName(d.range)}`, `Conclusion ${periodName(d.range)}`)}</span>
          <span className={styles.auto}>
            {source === "locked" ? <><Lock size={12} aria-hidden="true"/>{tr(`Đã chốt${narrative?.locked_by_name ? ` bởi ${narrative.locked_by_name}` : ""} · ${when(narrative?.locked_at)}`, `Locked${narrative?.locked_by_name ? ` by ${narrative.locked_by_name}` : ""} · ${when(narrative?.locked_at)}`)}</>
              : source === "edited" ? <><Pencil size={12} aria-hidden="true"/>{tr(`Đã chỉnh${narrative?.edited_by_name ? ` bởi ${narrative.edited_by_name}` : ""} · ${when(narrative?.edited_at)}`, `Edited${narrative?.edited_by_name ? ` by ${narrative.edited_by_name}` : ""} · ${when(narrative?.edited_at)}`)}</>
              : source === "ai" ? <><Sparkles size={12} aria-hidden="true"/>{tr(`AI viết từ số liệu ATS · ${when(narrative?.ai_at)}`, `Written by AI from ATS numbers · ${when(narrative?.ai_at)}`)}</>
              : <><Sparkles size={12} aria-hidden="true"/>{aiState.busy ? tr("AI đang viết…", "AI is writing…") : tr("Tự động từ số liệu ATS", "Generated from ATS numbers")}</>}
          </span>
          {admin && !draft && <span className={styles.tools} data-no-print="">
            {!narrative?.locked && <button type="button" onClick={startEdit} disabled={aiState.sqlMissing}><Pencil size={13} aria-hidden="true"/>{tr("Chỉnh sửa", "Edit")}</button>}
            {!narrative?.locked && !narrative?.edited && <button type="button" onClick={regenerate} disabled={aiState.busy || aiState.sqlMissing}><Sparkles size={13} aria-hidden="true"/>{tr("AI viết lại", "Rewrite with AI")}</button>}
            {!narrative?.locked && narrative?.edited && <button type="button" disabled={saving} onClick={() => key && run(() => saveNarrative(key, null))}><RotateCcw size={13} aria-hidden="true"/>{tr("Khôi phục bản AI", "Restore AI text")}</button>}
            {narrative?.locked
              ? <button type="button" disabled={saving} onClick={() => key && run(() => lockNarrative(key, false, null))}><LockOpen size={13} aria-hidden="true"/>{tr("Mở chốt", "Unlock")}</button>
              : <button type="button" className={styles.primary} disabled={saving || aiState.sqlMissing} onClick={() => key && run(() => lockNarrative(key, true, lockText()))}><Lock size={13} aria-hidden="true"/>{tr("Chốt báo cáo", "Lock report")}</button>}
          </span>}
        </div>
        {draft ? <form className={styles.editor} onSubmit={(e) => { e.preventDefault(); if (key) void run(() => saveNarrative(key, { [lang]: { ...draft, next: draft.next.map((x) => x.trim()).filter(Boolean) } })); }}>
          <label>{tr("Kết luận", "Conclusion")}<textarea rows={2} maxLength={400} value={draft.conclusion} onChange={(e) => setDraft({ ...draft, conclusion: e.target.value })}/></label>
          <div className={styles.editGrid}>
            <label>{tr("Đang xảy ra gì", "What is happening")}<textarea rows={4} maxLength={500} value={draft.happening} onChange={(e) => setDraft({ ...draft, happening: e.target.value })}/></label>
            <label>{tr("Vì sao", "Why")}<textarea rows={4} maxLength={500} value={draft.why} onChange={(e) => setDraft({ ...draft, why: e.target.value })}/></label>
            <label>{tr("Việc tiếp theo (mỗi dòng một việc)", "Next steps (one per line)")}<textarea rows={4} maxLength={700} value={draft.next.join("\n")} onChange={(e) => setDraft({ ...draft, next: e.target.value.split("\n").slice(0, 3) })}/></label>
          </div>
          {d.stuck.length > 0 && <fieldset><legend>{tr("Việc tiếp theo cho từng Job kẹt", "Next step per stuck Job")}</legend>
            {d.stuck.map((s) => <label key={s.job.id} className={styles.jobEdit}><span>{s.job.title}</span>
              <input maxLength={160} value={draft.jobs.find((j) => j.id === s.job.id)?.next ?? ""} onChange={(e) => setDraft({ ...draft, jobs: d.stuck.map((x) => ({ id: x.job.id, next: x.job.id === s.job.id ? e.target.value : draft.jobs.find((j) => j.id === x.job.id)?.next ?? "" })) })}/>
            </label>)}
          </fieldset>}
          <div className={styles.editActions}>
            <button type="button" onClick={() => setDraft(null)} disabled={saving}>{tr("Hủy", "Cancel")}</button>
            <button type="submit" className={styles.primary} disabled={saving || !draft.conclusion.trim()}>{tr("Lưu", "Save")}</button>
          </div>
        </form> : <>
          <h2>{shown.conclusion}</h2>
          <div className={styles.scr}>
            <div className={styles.scrS}><b><Activity size={18} aria-hidden="true"/>{tr("Đang xảy ra gì", "What is happening")}</b><p>{shown.happening}</p></div>
            <div className={styles.scrC}><b><Search size={18} aria-hidden="true"/>{tr("Vì sao", "Why")}</b><p>{shown.why}</p></div>
            <div className={styles.scrR}><b><ListChecks size={18} aria-hidden="true"/>{tr("Việc tiếp theo", "Next steps")}</b><ol>{shown.next.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
          </div>
        </>}
        {aiState.sqlMissing && admin && <p className={styles.hint}>{tr("Để AI viết, sửa và chốt báo cáo, cần chạy SQL dashboard_narratives_20261210.sql trên database. Hiện đang dùng lời viết tự động theo quy tắc.", "Run dashboard_narratives_20261210.sql to enable AI text, editing and locking. Showing rule-based text for now.")}</p>}
        {otherLang && !draft && <p className={styles.hint} role="status">{aiState.busy
          ? tr("Đang dịch phần kết luận sang tiếng Việt…", "Translating the summary into English…")
          : picked?.lang === "vi" ? tr("", "This summary is only available in Vietnamese so far. An Admin opening the dashboard in English adds the translation.")
          : tr("Phần kết luận này mới có tiếng Anh. Admin mở dashboard bằng tiếng Việt sẽ bổ sung bản dịch.", "")}</p>}
        {aiState.error && <p className={styles.hint} role="status">{aiState.error}</p>}
      </section>

      <div className={`${styles.context} ${focus ? styles.contextOn : ""}`} aria-live="polite" data-no-print="">
        <Link2 size={16} aria-hidden="true"/>
        <span>{focus ? focus.text : tr("Rê chuột (hoặc bấm để giữ) vào một ô KPI, một bước trong phễu, một Job, một lý do dừng hoặc một kênh: các số liên quan sẽ sáng lên.", "Hover (or click to pin) a KPI, a funnel step, a Job, a stop reason or a channel: related numbers light up.")}</span>
        {pinned && <button type="button" className={styles.unpin} onClick={() => setPinned(null)}>{tr("Bỏ chọn", "Clear")}</button>}
      </div>

      <div className={styles.kpis}>
        {kpis.map((k) => <button type="button" key={k.id} {...bind(k.id, k.tags, k.text)} aria-pressed={pinned?.id === k.id} className={`${styles.kpi} ${lk(k.id, k.tags)}`}>
          <span className={styles.kpiLabel}>{k.label}<InfoTip title={k.label}>{k.tip[0]}<Calc label={tr("Cách tính", "How it is calculated")}>{k.tip[1]}</Calc></InfoTip></span>
          <span className={styles.kpiValue}><strong>{k.value}</strong>{k.diff && <em className={k.good == null ? styles.muted : k.good ? styles.good : styles.bad}>{k.diff.startsWith("+") ? "▲ " : k.diff.startsWith("−") ? "▼ " : ""}{k.diff}</em>}</span>
          <small>{k.sub}</small>
          <span className={styles.mini} aria-hidden="true">
            {k.before != null && <span><i>{prev}</i><b className={styles.py} style={{ width: `${Math.min(100, (k.before / k.max) * 100)}%` }}/></span>}
            <span><i>{tr("Kỳ này", "Now")}</i><b className={styles.ac} style={{ width: `${Math.min(100, (k.now / k.max) * 100)}%` }}/></span>
          </span>
        </button>)}
      </div>

      <div className={styles.grid2}>
        <section className={styles.panel} aria-label={tr("Phễu tuyển dụng", "Hiring funnel")}>
          <h2>{weak ? tr(`Phễu tuyển dụng: rơi nhiều nhất ở bước → ${stageName[weak.key]} (${weak.conv}%)`, `Funnel: biggest drop at → ${stageName[weak.key]} (${weak.conv}%)`) : tr("Phễu tuyển dụng", "Hiring funnel")}<InfoTip title={tr("Phễu tuyển dụng", "Hiring funnel")}>{tr("Bao nhiêu ứng viên đi tới từng bước trong kỳ, và bước nào rơi nhiều nhất.", "How many candidates reached each step in the period, and where most drop out.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Mỗi ứng viên được đếm 1 lần ở mỗi bước họ đạt tới trong kỳ. % = số ở bước này ÷ số ở bước trước (chỉ hiện khi bước trước có ≥ 3 ứng viên). Bước có % thấp nhất là chỗ rơi nhiều nhất; ▼ đỏ khi % giảm từ 5 điểm trở lên so với kỳ so sánh.", "Each candidate counts once per step reached in the period. % = this step ÷ previous step (shown when the previous step has ≥ 3). The lowest % is the biggest drop; red ▼ when it fell 5+ pts vs the comparison period.")}</Calc></InfoTip></h2>
          <p className={styles.panelSub}>{tr(`Số ứng viên tới từng bước trong kỳ · thanh đậm = ${periodName(d.range)}, vạch xám = ${prev} · % = tỉ lệ chuyển từ bước trước (cần ≥ 3 ứng viên)`, `Candidates reaching each step · solid = ${periodName(d.range)}, grey tick = ${prev} · % = conversion from the previous step (needs ≥ 3)`)}</p>
          <div className={styles.funnel}>
            {d.funnel.map((f) => {
              const tags = [f.key, ...(f.key === "hire" ? ["trend"] : [])];
              const text = tr(`${stageName[f.key]}: ${f.now} ứng viên (${prev}: ${f.before})${f.conv != null ? `, chuyển đổi ${f.conv}%` : ""}. Các Job, lý do dừng và kênh liên quan sáng lên.`, `${stageName[f.key]}: ${f.now} candidates (${prev}: ${f.before})${f.conv != null ? `, ${f.conv}% conversion` : ""}. Related Jobs, stop reasons and channels light up.`);
              const worse = f.conv != null && f.convBefore != null && f.conv - f.convBefore <= -5;
              return <button type="button" key={f.key} {...bind(`f_${f.key}`, tags, text)} aria-pressed={pinned?.id === `f_${f.key}`} className={`${styles.fRow} ${lk(`f_${f.key}`, tags)}`}>
                <span className={worse ? styles.bad : undefined}>{stageName[f.key]}</span>
                <span className={styles.fTrack}>
                  <b className={worse ? styles.fBad : styles.fNow} style={{ width: `${(f.now / maxFunnel) * 100}%` }}/>
                  {d.hasPrev && <i style={{ left: `calc(${(f.before / maxFunnel) * 100}% - 1px)` }}/>}
                </span>
                <span className={styles.fNum}><strong>{fmt(f.now)}</strong>{f.conv != null && <em className={worse ? styles.bad : undefined}> · {f.conv}%{worse ? " ▼" : ""}</em>}<small>{prev}: {fmt(f.before)}</small></span>
              </button>;
            })}
          </div>
        </section>

        <section {...bind("trend", ["trend", "hire", "close"], tr(`HC mở mới và số người hired theo tháng. Còn thiếu ${d.backlog} HC.`, `HC opened and hires per month. ${d.backlog} HC still open.`))} className={`${styles.panel} ${styles.clickPanel} ${lk("trend", ["trend", "hire", "close"])}`} aria-label={tr("HC mở và tuyển theo tháng", "HC opened and hired per month")} tabIndex={0}>
          <h2>{d.report.hires.now >= d.opened.now && d.opened.now + d.report.hires.now > 0
            ? tr(`Tuyển được ${d.report.hires.now} người, bằng hoặc hơn ${d.opened.now} HC mở mới · còn thiếu ${d.backlog} HC`, `${d.report.hires.now} hired vs ${d.opened.now} HC opened · ${d.backlog} HC still open`)
            : tr(`HC mở mới (${d.opened.now}) nhiều hơn số người tuyển được (${d.report.hires.now}) · còn thiếu ${d.backlog} HC`, `More HC opened (${d.opened.now}) than hired (${d.report.hires.now}) · ${d.backlog} HC still open`)}<InfoTip title={tr("HC mở và tuyển theo tháng", "HC opened and hired per month")}>{tr("So sánh nhu cầu tuyển mới với số người tuyển được mỗi tháng.", "Compares new hiring demand with people hired each month.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("HC mở mới = tổng HC của các Job, xếp vào tháng Job được duyệt. Hired = số người hired trong tháng. Còn thiếu = HC chưa có người của các Job đang tuyển, tính tại thời điểm hiện tại.", "HC opened = total HC of Jobs, by the month they were approved. Hired = people hired in the month. Still open = HC without a person on live Jobs, as of now.")}</Calc></InfoTip></h2>
          <p className={styles.panelSub}><i className={`${styles.sw} ${styles.swOpen}`}/>{tr("HC mở mới (theo ngày duyệt Job)", "HC opened (by Job approval date)")} <i className={`${styles.sw} ${styles.swHire}`}/>Hired · {tr("nền xám = kỳ đang xem", "grey band = selected period")}</p>
          <div className={styles.cols} style={{ gridTemplateColumns: `repeat(${d.trend.length},minmax(0,1fr))` }} role="img" aria-label={tr("HC mở mới và hired theo tháng", "HC opened and hired per month")}>
            {d.trend.map((t) => <div key={t.start.getTime()} className={`${styles.col} ${t.current ? styles.colCur : ""}`}>
              <div className={styles.colBars}>
                <div className={styles.colBar}>{t.opened > 0 && <span>{t.opened}</span>}<i className={styles.swOpen} style={{ height: `${(t.opened / maxTrend) * 100}%` }}/></div>
                <div className={styles.colBar}>{t.hired > 0 && <span>{t.hired}</span>}<i className={styles.swHire} style={{ height: `${(t.hired / maxTrend) * 100}%` }}/></div>
              </div>
              <small>{tr("T", "M")}{ymd(t.start).m}</small>
            </div>)}
          </div>
          <div className={styles.facts}>
            <div><span>{tr("HC mở mới", "HC opened")}</span><b>{d.opened.now}</b>{d.hasPrev && <small>{prev}: {d.opened.before}</small>}</div>
            <div><span>Hired</span><b>{d.report.hires.now}</b>{d.hasPrev && <small>{prev}: {d.report.hires.before}</small>}</div>
            <div><span>{tr("Còn thiếu (hiện tại)", "Still open (now)")}</span><b>{d.backlog}</b><small>{d.pipeline.jobs} Job</small></div>
          </div>
        </section>
      </div>

      <div className={styles.grid3}>
        <section className={`${styles.panel} ${styles.span2}`} aria-label={tr("Job kẹt lâu nhất", "Most stuck Jobs")}>
          <h2>{d.stuck.length
            ? tr(`Job kẹt lâu nhất: ${d.stuck[0].job.title} đứng yên ${d.stuck[0].idleDays} ngày`, `Most stuck: ${d.stuck[0].job.title}, idle ${d.stuck[0].idleDays} days`)
            : tr("Không có Job đang tuyển còn thiếu HC", "No live Job with open HC")}<InfoTip title={tr("Job kẹt lâu nhất", "Most stuck Jobs")}>{tr("5 Job đang tuyển, còn thiếu người, lâu nhất không có tiến triển.", "The 5 live Jobs with open HC that have gone longest without progress.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr(`Ngày đứng yên = số ngày từ hoạt động gần nhất của Job (ứng viên mới, chuyển bước, phỏng vấn, offer), hoặc từ ngày duyệt nếu chưa có hoạt động. Đỏ khi từ ${STUCK_DAYS} ngày. "Kẹt ở" = bước đang có ứng viên chờ. HC = đã lấp / tổng HC.`, `Idle days = days since the Job's last activity (new candidate, stage move, interview, offer), or since approval if none. Red from ${STUCK_DAYS} days. "Stuck at" = the step where candidates are waiting. HC = filled / total HC.`)}</Calc></InfoTip></h2>
          <p className={styles.panelSub}>{tr(`Job đang tuyển còn thiếu HC, xếp theo số ngày không có tiến triển (ứng viên mới, chuyển bước, phỏng vấn, offer) · đỏ khi từ ${STUCK_DAYS} ngày`, `Live Jobs with open HC, by days without any movement · red from ${STUCK_DAYS} days`)}</p>
          {d.stuck.length ? <div className={styles.scroll}><table className={styles.table}>
            <thead><tr>
              <th scope="col" style={{ width: "28%" }}>Job</th>
              <th scope="col" style={{ width: "16%" }}>Department · Section</th>
              <th scope="col" style={{ width: "18%" }}>{tr("Kẹt ở", "Stuck at")}</th>
              <th scope="col" className={styles.numCell} style={{ width: "9%" }}>{tr("Ngày đứng yên", "Idle days")}<InfoTip title={tr("Ngày đứng yên", "Idle days")}>{tr("Job đã bao lâu không có gì thay đổi.", "How long nothing has changed on the Job.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr(`Hôm nay − ngày của hoạt động gần nhất (ứng viên mới, chuyển bước, phỏng vấn, offer). Đỏ khi từ ${STUCK_DAYS} ngày.`, `Today − date of the last activity (new candidate, stage move, interview, offer). Red from ${STUCK_DAYS} days.`)}</Calc></InfoTip></th>
              <th scope="col" className={styles.numCell} style={{ width: "7%" }}>HC<InfoTip title={"HC"}>{tr("Headcount: số người Job cần tuyển.", "Headcount: how many people the Job needs.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Đã lấp / tổng HC. Đã lấp = hired + đã nhận offer.", "Filled / total HC. Filled = hired + offer accepted.")}</Calc></InfoTip></th>
              <th scope="col" style={{ width: "22%" }}>{tr("Việc tiếp theo", "Next step")}{source !== "rule" && <Sparkles size={12} aria-label="AI" className={styles.aiMark}/>}</th>
            </tr></thead>
            <tbody>{d.stuck.map((s) => {
              const id = `job:${s.job.id}`;
              const text = tr(`${s.job.title}: kẹt ở ${kindName(s)} ${s.idleDays} ngày${s.topReason ? `, lý do dừng chính: ${stopName(s.topReason, en)}` : ""}.`, `${s.job.title}: stuck at ${kindName(s)} for ${s.idleDays} days${s.topReason ? `, main stop reason: ${stopName(s.topReason, en)}` : ""}.`);
              const b = bind(id, s.tags, text);
              return <tr key={s.job.id} onMouseEnter={b.onMouseEnter} onMouseLeave={b.onMouseLeave} className={lk(id, s.tags)}>
                <th scope="row"><button type="button" className={styles.jobLink} onFocus={b.onFocus} onBlur={b.onBlur} onClick={() => onOpenJob?.(s.job)}>{s.job.title}</button>
                  {(s.job.hiring_manager_name || s.job.hrl_ta_partner) && <small>{[s.job.hiring_manager_name && `HM: ${s.job.hiring_manager_name}`, s.job.hrl_ta_partner && `TA: ${s.job.hrl_ta_partner}`].filter(Boolean).join(" · ")}</small>}</th>
                <td>{[label(unitOf(s.job)), s.job.section].filter(Boolean).join(" · ")}</td>
                <td>{kindName(s)}</td>
                <td className={`${styles.numCell} ${s.idleDays >= STUCK_DAYS ? styles.bad : ""}`}><b>{s.idleDays}</b></td>
                <td className={styles.numCell}>{s.hc - s.remaining}/{s.hc}</td>
                <td>{jobStep(s)}</td>
              </tr>;
            })}</tbody>
          </table></div> : <p className={styles.muted}>{tr("Không có Job nào cần chú ý.", "No Job needs attention.")}</p>}
        </section>

        <section className={styles.panel} aria-label={tr("Lý do dừng", "Stop reasons")}>
          {(() => {
            const si = d.stopInfo, list = (xs: string[]) => xs.join(", ");
            const named = d.stops.slice(0, 2).map((s) => `${stopName(s.key, en)} ${s.count}`);
            const title = !si.total ? tr("Chưa có hồ sơ dừng trong kỳ", "No stopped candidates this period")
              : si.filled * 2 >= si.total ? tr(`${si.filled}/${si.total} hồ sơ dừng vì Job đã tuyển đủ, ${si.analysed} dừng vì lý do khác${si.analysed ? ` (${list(named)})` : ""}`, `${si.filled} of ${si.total} stops were seats already filled, ${si.analysed} for other reasons${si.analysed ? ` (${list(named)})` : ""}`)
              : si.noReason * 2 >= si.total ? tr(`${si.noReason}/${si.total} hồ sơ dừng chưa ghi lý do`, `${si.noReason} of ${si.total} stops have no reason recorded`)
              : enoughReasons ? tr(`"${stopName(d.stops[0].key, en)}" là lý do dừng số 1 (${d.stops[0].share}%)`, `"${stopName(d.stops[0].key, en)}" is the top stop reason (${d.stops[0].share}%)`)
              : tr(`${si.total} hồ sơ dừng: ${list(named)}`, `${si.total} stops: ${list(named)}`);
            const groups: [string, number, string][] = [
              [tr("Không phù hợp", "Not a fit"), si.notFit, styles.segFit],
              [tr("Ứng viên rút / từ chối offer", "Withdrew / declined"), si.left, styles.segLeft],
              [tr("Job đã tuyển đủ", "Seat filled"), si.filled, styles.segFilled],
              [tr("Chưa ghi lý do", "No reason"), si.noReason, styles.segNone],
            ];
            return <>
              <h2>{title}<InfoTip title={tr("Lý do dừng", "Stop reasons")}>{tr("Vì sao hồ sơ dừng trong kỳ. Mỗi hồ sơ thuộc đúng một nhóm nên các nhóm cộng lại bằng tổng.", "Why applications stopped this period. Each one is in exactly one group, so the groups add up to the total.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Tổng = Không phù hợp + Ứng viên rút / từ chối offer + Job đã tuyển đủ + Chưa ghi lý do. Tỷ trọng % và ▲▼ chỉ hiện khi có từ 3 hồ sơ có lý do thật (không tính Job đã tuyển đủ và chưa ghi lý do); dưới mức đó chỉ hiện số hồ sơ.", "Total = not a fit + withdrew/declined + seat filled + no reason. Shares and ▲▼ only show with at least 3 stops that have a real reason (seat filled and no reason excluded); below that only counts show.")}</Calc></InfoTip></h2>
              <p className={styles.panelSub}>{si.total ? tr(`${si.total} hồ sơ dừng trong kỳ = ${groups.map(([n, c]) => `${c} ${n.toLowerCase()}`).join(" + ")}`, `${si.total} stops this period = ${groups.map(([n, c]) => `${c} ${n.toLowerCase()}`).join(" + ")}`) : tr("Không có hồ sơ bị loại, rút hoặc từ chối offer trong kỳ.", "No application was rejected, withdrawn or declined this period.")}</p>
              {si.total > 0 && <>
                <div className={styles.stopBar} role="img" aria-label={groups.map(([n, c]) => `${n} ${c}`).join(", ")}>
                  {groups.filter(([, c]) => c > 0).map(([n, c, cls]) => <i key={n} className={cls} style={{ width: `${(c / si.total) * 100}%` }} title={`${n}: ${c}`}/>)}
                </div>
                <div className={styles.stopLegend}>{groups.map(([n, c, cls]) => <span key={n}><i className={cls}/>{n} <b>{c}</b></span>)}</div>
              </>}
              {d.stops.length > 0 && <>
                <h3 className={styles.stopHead}>{tr("Chi tiết lý do (không tính Job đã tuyển đủ, chưa ghi lý do)", "Reasons in detail (excluding seat filled and no reason)")}</h3>
                <div className={styles.stops}>{d.stops.slice(0, 6).map((s) => {
                  const id = reasonTag(s.key), tags = [id, ...(s.stage ? [s.stage] : [])];
                  const diff = s.before == null ? null : s.share - s.before;
                  const text = tr(`${stopName(s.key, en)}: ${s.count} hồ sơ${enoughReasons ? ` (${s.share}%)` : ""}${s.stage ? `, thuộc bước ${stageName[s.stage]}` : ""}. Các Job có lý do này sáng lên.`, `${stopName(s.key, en)}: ${s.count}${enoughReasons ? ` (${s.share}%)` : ""}${s.stage ? `, at ${stageName[s.stage]}` : ""}. Jobs with this reason light up.`);
                  return <button type="button" key={s.key} {...bind(id, tags, text)} aria-pressed={pinned?.id === id} className={`${styles.stop} ${lk(id, tags)}`}>
                    <span className={styles.stopTop}><span>{stopName(s.key, en)}</span><span><b>{s.count}</b>{enoughReasons && <> · {s.share}% {diff != null && d.hasPrev && <em className={diff > 0 ? styles.bad : diff < 0 ? styles.good : styles.muted}>{diff > 0 ? "▲ " : diff < 0 ? "▼ " : ""}{signed(diff)}</em>}</>}</span></span>
                    <span className={styles.stopTrack}><b style={{ width: `${(s.count / d.stops[0].count) * 100}%` }}/></span>
                  </button>;
                })}</div>
              </>}
              {si.total > 0 && !enoughReasons && <p className={styles.note}>{tr("Dưới 3 hồ sơ có lý do thật nên chỉ hiện số hồ sơ, chưa tính tỷ trọng hay xu hướng.", "Fewer than 3 stops with a real reason, so only counts show, no shares or trend.")}</p>}
              {si.noReason > 0 && <p className={styles.note}>{tr(`Hãy ghi lý do cho ${si.noReason} hồ sơ còn thiếu.`, `Record a reason for the ${si.noReason} applications missing one.`)}</p>}
            </>;
          })()}
        </section>
      </div>

      <section className={styles.panel} aria-label={tr("Kênh tuyển dụng", "Hiring channels")}>
        <h2>{best ? tr(`Kênh hiệu quả nhất: ${sourceName(best.source)}, ${best.hires.now} người được tuyển${best.conversion != null ? ` (${best.conversion}% ứng viên mới thành hired)` : ""}`, `Most effective channel: ${sourceName(best.source)}, ${best.hires.now} hired${best.conversion != null ? ` (${best.conversion}% of new candidates hired)` : ""}`) : tr("Kênh tuyển dụng: chưa có người được tuyển trong kỳ", "Hiring channels: no hires this period")}<InfoTip title={tr("Kênh tuyển dụng", "Hiring channels")}>{tr("Ứng viên đến từ đâu và kênh nào ra người nhiều nhất.", "Where candidates come from and which channel produces the most hires.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Nguồn lấy theo trường Nguồn trên hồ sơ ứng viên. Hiệu quả nhất = kênh có nhiều người hired nhất (bằng nhau thì xét % hiệu quả); không tính nhóm Khác / chưa ghi nguồn.", "Source is the Source field on the application. Most effective = channel with the most hires (ties broken by effectiveness %); Other / not recorded is excluded.")}</Calc></InfoTip></h2>
        <p className={styles.panelSub}>{tr(`Nguồn ghi trên hồ sơ · Hiệu quả = hired ÷ ứng viên mới trong kỳ (cần ≥ 3 ứng viên) · cột ± = chênh lệch so với ${prev}`, `Source recorded on the application · Effectiveness = hired ÷ new candidates (needs ≥ 3) · ± column = change vs ${prev}`)}</p>
        {d.channels.length ? <div className={styles.scroll}><table className={styles.table}>
          <thead><tr>
            <th scope="col" style={{ width: "28%" }}>{tr("Kênh / nguồn", "Channel / source")}</th>
            <th scope="col" className={styles.numCell} style={{ width: "13%" }}>{tr("Ứng viên mới", "New")}<InfoTip title={tr("Ứng viên mới", "New candidates")}>{tr("Số hồ sơ mới vào từ kênh này trong kỳ.", "New applications from this channel in the period.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Đếm hồ sơ có ngày tạo nằm trong kỳ, theo Nguồn trên hồ sơ.", "Applications created in the period, by their Source.")}</Calc></InfoTip></th>
            <th scope="col" className={styles.numCell} style={{ width: "9%" }}>{tr(`± ${prev}`, `± ${prev}`)}<InfoTip title={tr("Cột ±", "± column")}>{tr("Chênh lệch so với kỳ so sánh, ví dụ +12 = nhiều hơn 12.", "Change vs the comparison period, e.g. +12 = 12 more.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr(`Số kỳ này − số của ${prev} (cùng số ngày). Hiện "—" khi ${prev} chưa có dữ liệu để so.`, `This period − ${prev} (same number of days). Shows "—" when ${prev} has no data to compare.`)}</Calc></InfoTip></th>
            <th scope="col" className={styles.numCell} style={{ width: "10%" }}>Hired<InfoTip title={"Hired"}>{tr("Số người được tuyển từ kênh này trong kỳ.", "People hired from this channel in the period.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Đếm ứng viên chuyển sang Hired trong kỳ, theo Nguồn trên hồ sơ.", "Candidates moved to Hired in the period, by their Source.")}</Calc></InfoTip></th>
            <th scope="col" className={styles.numCell} style={{ width: "9%" }}>{tr(`± ${prev}`, `± ${prev}`)}</th>
            <th scope="col" style={{ width: "31%" }}>{tr("Hiệu quả (hired / mới)", "Effectiveness (hired / new)")}<InfoTip title={tr("Hiệu quả", "Effectiveness")}>{tr("Cứ 100 ứng viên mới từ kênh này thì có bao nhiêu người được tuyển.", "Out of 100 new candidates from this channel, how many got hired.")}<Calc label={tr("Cách tính", "How it is calculated")}>{tr("Hired ÷ ứng viên mới × 100%. Chỉ tính khi kênh có từ 3 ứng viên mới; ít hơn thì hiện \"—\" vì số quá nhỏ để kết luận.", "Hired ÷ new candidates × 100%. Only when the channel has 3+ new candidates; otherwise \"—\" because the sample is too small.")}</Calc></InfoTip></th>
          </tr></thead>
          <tbody>{d.channels.map((c) => {
            const id = `src:${c.source}`, tags = ["new", "hire", id];
            const text = tr(`${sourceName(c.source)}: ${c.newApplicants.now} ứng viên mới (${c.share}% tổng), ${c.hires.now} hired${c.conversion != null ? `, hiệu quả ${c.conversion}%` : ""}.`, `${sourceName(c.source)}: ${c.newApplicants.now} new (${c.share}%), ${c.hires.now} hired${c.conversion != null ? `, ${c.conversion}% effective` : ""}.`);
            const b = bind(id, tags, text);
            const delta = (x: { diff: number }) => (d.hasPrev ? <span className={x.diff > 0 ? styles.good : x.diff < 0 ? styles.bad : styles.muted}>{signed(x.diff)}</span> : <span className={styles.muted} title={tr(`${prev} chưa có dữ liệu để so`, `No ${prev} data to compare`)}>{dash}</span>);
            return <tr key={c.source} onMouseEnter={b.onMouseEnter} onMouseLeave={b.onMouseLeave} onClick={b.onClick} className={`${styles.clickRow} ${lk(id, tags)}`}>
              <th scope="row">{sourceName(c.source)}{best?.source === c.source && <span className={styles.badge}>{tr("Hiệu quả nhất", "Best")}</span>}</th>
              <td className={styles.numCell}>{c.newApplicants.now}</td>
              <td className={styles.numCell}>{delta(c.newApplicants)}</td>
              <td className={styles.numCell}><b>{c.hires.now}</b></td>
              <td className={styles.numCell}>{delta(c.hires)}</td>
              <td><span className={styles.convCell}><span className={styles.stopTrack}><b style={{ width: `${((c.conversion ?? 0) / maxConv) * 100}%` }}/></span><span>{c.conversion == null ? dash : `${c.conversion}%`}</span></span></td>
            </tr>;
          })}</tbody>
        </table></div> : <p className={styles.muted}>{tr("Chưa có ứng viên mới trong kỳ.", "No new candidates this period.")}</p>}
      </section>

      <p className={styles.note}>{tr(
        `Kỳ so sánh ${prev} luôn lấy cùng số ngày đã trôi qua để so công bằng. Cách đếm giống Pipeline › Theo tuần. Số liệu luôn do ATS tính; AI chỉ viết lời. Bấm biểu tượng ⓘ cạnh mỗi chỉ số để xem cách tính.`,
        `${prev} always covers the same number of elapsed days, for a fair comparison. Same counting as Pipeline › Weekly. Numbers are always computed by the ATS; AI only writes the words. Click the ⓘ next to each metric for its formula.`)}</p>
    </>;
  }
}
