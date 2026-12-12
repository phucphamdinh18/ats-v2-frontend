"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { isoWeek, dayLabel } from "@/lib/application-outcomes";
import WeekPicker from "./week-picker";
import { ApiError } from "@/lib/supabase";
import {
  getJobInterviewFeedbackReport,
  type InterviewOutcome,
  type InterviewReportAppointment,
  type InterviewReportBucket,
  type InterviewReportPeriod,
  type JobInterviewFeedbackReport,
} from "@/lib/interviews";
import { useLanguage } from "./language";
import HomeWorkDialog, { type DialogInterview, type FeedbackChange } from "./home-work-dialog";
import FeedbackSummary from "./feedback-summary";
import { feedbackRecommendations } from "./interview-feedback-labels";
import styles from "./bosch-v2-interview-report.module.css";

type Locale = "vi" | "en";
type Props = {
  jobId: string;
  jobTitle?: string;
  viewerId?: string;
  view: "feedback" | "analysis";
  onAccessLost: () => void;
};
type Feedback = JobInterviewFeedbackReport["feedback"][number];

const outcomes = [
  { key: "PASSED", metric: "pass_count", en: "Passed", vi: "Đạt" },
  { key: "FAILED", metric: "failed_count", en: "Failed", vi: "Không đạt" },
  { key: "MIXED", metric: "mixed_count", en: "Mixed feedback", vi: "Trái chiều" },
  { key: "AWAITING", metric: "awaiting_feedback_count", en: "Awaiting feedback", vi: "Chờ feedback" },
] as const;

const funnel = [
  { metric: "new_cv_count", en: "New CVs", vi: "CV mới" },
  { metric: "screened_cv_count", en: "CVs screened", vi: "CV vào Screening" },
  { metric: "interview_count", en: "Candidates interviewed", vi: "Ứng viên đã phỏng vấn" },
  { metric: "offer_count", en: "With offer proposals", vi: "Có đề xuất offer" },
] as const;

function periodLabel(start: string, period: InterviewReportPeriod, locale: Locale, long: boolean) {
  const startDate = new Date(start + "T00:00:00Z");
  const language = locale === "en" ? "en-GB" : "vi-VN";
  if (period === "MONTH") {
    return new Intl.DateTimeFormat(language, { month: long ? "long" : "short", year: "numeric", timeZone: "UTC" }).format(startDate);
  }
  const endDate = new Date(startDate);
  endDate.setUTCDate(endDate.getUTCDate() + 6);
  return new Intl.DateTimeFormat(language, {
    day: "numeric", month: "short", year: long ? "numeric" : undefined, timeZone: "UTC",
  }).formatRange(startDate, endDate);
}

// API bucket dates are Vietnam-local Mondays, not UTC instants.
const bucketDate = (start: string) => new Date(start + "T00:00:00+07:00");
const bucketKey = (date: Date) => new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

function roundLabel(interview: InterviewReportAppointment, locale: Locale) {
  const type = {
    PHONE_SCREEN: locale === "en" ? "Phone screen" : "Sàng lọc qua điện thoại",
    INTERVIEW: locale === "en" ? "Interview" : "Phỏng vấn",
    FINAL: locale === "en" ? "Final interview" : "Phỏng vấn cuối",
  }[interview.interview_type] ?? interview.interview_type;
  return interview.round_number ? `${locale === "en" ? "Round" : "Vòng"} ${interview.round_number} · ${type}` : type;
}

function searchText(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();
}

function OutcomeBadge({ outcome, locale }: { outcome: InterviewOutcome; locale: Locale }) {
  const label = outcomes.find((item) => item.key === outcome)![locale];
  return <span className={styles.badge} data-outcome={outcome}>{label}</span>;
}

function FeedbackDetails({
  interview, feedback, locale, onClose, onView, onWrite, refreshing,
}: {
  interview: InterviewReportAppointment; feedback: Feedback[]; locale: Locale; onClose: () => void;
  onView: () => void; onWrite?: () => void; refreshing: boolean;
}) {
  const en = locale === "en";
  return <aside className={styles.details} aria-label={en ? "Feedback details" : "Chi tiết feedback"}>
    <div className={styles.detailHeader}>
      <h3>{en ? "Feedback details" : "Chi tiết feedback"}</h3>
      <button type="button" className={styles.iconButton} aria-label={en ? "Close feedback details" : "Đóng chi tiết feedback"} onClick={onClose}><X size={19}/></button>
    </div>
    <div className={styles.detailCandidate}>
      <div><h4>{interview.candidate_name}</h4><p>{roundLabel(interview, locale)}</p></div>
      <OutcomeBadge outcome={interview.outcome} locale={locale}/>
    </div>
    <div className={styles.feedbackActions}>
      <button type="button" className={styles.viewFeedback} onClick={onView} disabled={refreshing}>
        {en ? "View feedback" : "Xem feedback"}
      </button>
      {onWrite && <button type="button" className={styles.writeFeedback} onClick={onWrite} disabled={refreshing}>
        {en ? "Write feedback" : "Viết feedback"}
      </button>}
    </div>
    {feedback.length === 0 && <p className={styles.empty}>{en ? "No feedback has been submitted for this interview." : "Chưa có feedback cho buổi phỏng vấn này."}</p>}
    {feedback.map((row) => <article className={styles.review} key={row.id}>
      <dl>
        <div><dt>{en ? "Reviewer" : "Người đánh giá"}</dt><dd>{row.interviewer_name}</dd></div>
        <div><dt>{en ? "Score" : "Điểm"}</dt><dd>{row.score}/5</dd></div>
        <div><dt>{en ? "Recommendation" : "Đề xuất"}</dt><dd>{feedbackRecommendations[row.recommendation][locale]}</dd></div>
      </dl>
      {row.summary && <div className={styles.reviewText}>
        <h5>{en ? "Summary" : "Nhận xét"}</h5><FeedbackSummary value={row.summary}/>
      </div>}
      {([
        [en ? "Strengths" : "Điểm mạnh", row.strengths],
        [en ? "Concerns" : "Điểm cần cân nhắc", row.concerns],
      ] as const).filter(([, value]) => value).map(([label, value]) => <div className={styles.reviewText} key={label}><h5>{label}</h5><p>{value}</p></div>)}
    </article>)}
  </aside>;
}

function FeedbackView({ report, selected, locale, jobTitle, viewerId, refreshing, onSubmitted, onAccessLost }: {
  report: JobInterviewFeedbackReport;
  selected: InterviewReportBucket;
  locale: Locale;
  jobTitle?: string;
  viewerId?: string;
  refreshing: boolean;
  onSubmitted: (change?: FeedbackChange) => void;
  onAccessLost: () => void;
}) {
  const en = locale === "en";
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState<InterviewOutcome | "">("");
  const [selectedId, setSelectedId] = useState<string | null>();
  const [dialogSelection, setDialogSelection] = useState<{ interview: DialogInterview; reviews?: Feedback[] }>();
  const feedbackByInterview = new Map<string, Feedback[]>();
  for (const feedback of report.feedback) {
    const rows = feedbackByInterview.get(feedback.interview_id) ?? [];
    rows.push(feedback);
    feedbackByInterview.set(feedback.interview_id, rows);
  }
  const needle = searchText(query);
  const visible = report.interviews.filter((interview) => {
    if (interview.period_start !== selected.period_start || (outcome && interview.outcome !== outcome)) return false;
    const reviewers = feedbackByInterview.get(interview.id)?.map((row) => row.interviewer_name) ?? [];
    return !needle || searchText([interview.candidate_name, ...interview.interviewers.map((person) => person.name), ...reviewers].join(" ")).includes(needle);
  });
  const active = selectedId === undefined ? visible[0] : visible.find((interview) => interview.id === selectedId);
  const activeFeedback = active ? feedbackByInterview.get(active.id) ?? [] : [];
  const canWrite = viewerId && active?.interviewers.some((person) => person.id === viewerId)
    && !activeFeedback.some((row) => row.interviewer_id === viewerId);
  const date = new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });

  function openFeedback(interview: InterviewReportAppointment, reviews?: Feedback[]) {
    setDialogSelection({
      interview: {
        id: interview.id,
        candidate_name: interview.candidate_name,
        job_title: jobTitle ?? reviews?.[0]?.job_title,
        interview_type: interview.interview_type,
        starts_at: interview.starts_at,
        status: "COMPLETED",
        is_participant: interview.interviewers.some(({ id }) => id === viewerId),
        feedback_submitted: false,
        participants: interview.interviewers.map(({ id, name }) => ({ id, display_name: name })),
      },
      reviews,
    });
  }

  return <>
    <div className={styles.feedbackFilters}>
      <label className={styles.search}>
        <Search size={18} aria-hidden="true"/>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          aria-label={en ? "Search candidate or interviewer" : "Tìm ứng viên hoặc người phỏng vấn"}
          placeholder={en ? "Search candidate or interviewer" : "Tìm ứng viên hoặc người phỏng vấn"}/>
      </label>
      <select aria-label={en ? "Filter by result" : "Lọc theo kết quả"} value={outcome} onChange={(event) => setOutcome(event.target.value as InterviewOutcome | "")}>
        <option value="">{en ? "All results" : "Tất cả kết quả"}</option>
        {outcomes.map((item) => <option key={item.key} value={item.key}>{item[locale]}</option>)}
      </select>
    </div>
    <div className={active ? styles.feedbackGrid : undefined}>
      <div className={styles.tableScroll}>
        <table aria-label={en ? "Completed interviews" : "Phỏng vấn hoàn tất"}>
          <thead><tr>{(en
            ? ["Candidate", "Interview date", "Interviewer", "Score", "Result"]
            : ["Ứng viên", "Ngày phỏng vấn", "Người phỏng vấn", "Điểm", "Kết quả"]
          ).map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>
            {visible.map((interview) => {
              const rows = feedbackByInterview.get(interview.id) ?? [];
              const people = new Map(interview.interviewers.map((person) => [person.id, person.name]));
              for (const row of rows) people.set(row.interviewer_id, row.interviewer_name);
              const names = [...people.values()];
              const showDetails = () => setSelectedId(interview.id);
              return <tr key={interview.id} data-selected={active?.id === interview.id} onClick={showDetails}>
                <td><button type="button" className={styles.rowButton} aria-expanded={active?.id === interview.id}>
                  <strong>{interview.candidate_name}</strong><small>{roundLabel(interview, locale)}</small>
                </button></td>
                <td>{date.format(new Date(interview.starts_at))}</td>
                <td title={names.join(", ")}>{names.length > 1 ? (en ? `${names.length} interviewers` : `${names.length} người phỏng vấn`) : names[0] || "—"}</td>
                <td>{rows.length === 1 ? `${rows[0].score}/5` : "—"}</td>
                <td><OutcomeBadge outcome={interview.outcome} locale={locale}/></td>
              </tr>;
            })}
            {visible.length === 0 && <tr><td colSpan={5} className={styles.empty}>{query || outcome
              ? (en ? "No interviews match these filters." : "Không có buổi phỏng vấn khớp bộ lọc.")
              : (en ? "No completed interviews in this period." : "Kỳ này chưa có buổi phỏng vấn hoàn tất.")}</td></tr>}
          </tbody>
        </table>
      </div>
      {active && <FeedbackDetails interview={active} feedback={activeFeedback} locale={locale}
        onClose={() => setSelectedId(null)} onView={() => openFeedback(active, activeFeedback)}
        onWrite={canWrite ? () => openFeedback(active) : undefined} refreshing={refreshing}/>}
    </div>
    {dialogSelection && <HomeWorkDialog interview={dialogSelection.interview} userId={viewerId ?? ""} en={en}
      readOnly={dialogSelection.reviews !== undefined} reportedFeedback={dialogSelection.reviews}
      onClose={() => setDialogSelection(undefined)} onChanged={onSubmitted} onAccessLost={onAccessLost}/>}
  </>;
}

function AnalysisView({ buckets, selected, period, locale }: {
  buckets: InterviewReportBucket[]; selected: InterviewReportBucket; period: InterviewReportPeriod; locale: Locale;
}) {
  const en = locale === "en";
  const counts = selected.candidate_analysis;
  if (!counts) return <p className={styles.error} role="alert">{en
    ? "Candidate counts are unavailable in this environment."
    : "Số liệu theo ứng viên chưa khả dụng trong môi trường này."}</p>;
  const max = Math.max(1, ...funnel.map(({ metric }) => counts[metric] ?? 0));
  const comparison = buckets
    .filter((bucket) => bucket.period_start <= selected.period_start)
    .slice(-3).reverse();

  return <>
    <div className={styles.analysisGrid}>
      <section className={styles.card} aria-labelledby="recruitment-funnel-heading">
        <h3 id="recruitment-funnel-heading">{en ? "Recruitment funnel" : "Phễu tuyển dụng"}</h3>
        <dl className={styles.funnel}>
          {funnel.map((item) => {
            const count = counts[item.metric];
            return <div key={item.metric}><dt>{item[locale]}</dt><dd>
              <span className={styles.barTrack} aria-hidden="true"><span style={{ width: `${(count ?? 0) / max * 100}%` }}/></span>
              <strong>{count ?? "—"}</strong>
            </dd></div>;
          })}
        </dl>
      </section>
      <section className={styles.card} aria-labelledby="interview-outcomes-heading">
        <h3 id="interview-outcomes-heading">{en ? "Interview outcomes" : "Kết quả phỏng vấn"}</h3>
        <dl className={styles.outcomes}>
          {outcomes.map((item) => <div key={item.key} data-outcome={item.key}>
            <dt>{item[locale]}</dt><dd>{counts[item.metric]}</dd>
          </div>)}
        </dl>
      </section>
    </div>
    <section className={styles.card} aria-labelledby="recruitment-breakdown-heading">
      <h3 id="recruitment-breakdown-heading">{period === "WEEK" ? (en ? "Weekly breakdown" : "Chi tiết theo tuần") : (en ? "Monthly breakdown" : "Chi tiết theo tháng")}</h3>
      <div className={`${styles.tableScroll} ${styles.breakdown}`}>
        <table>
          <thead><tr>{[
            period === "WEEK" ? (en ? "Week" : "Tuần") : (en ? "Month" : "Tháng"),
            en ? "New CVs" : "CV mới", en ? "Screened" : "Screening", en ? "Interviewed" : "Đã phỏng vấn",
            en ? "Passed" : "Đạt", en ? "Failed" : "Không đạt", en ? "With offer proposals" : "Có đề xuất offer",
          ].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{comparison.map(({ period_start, candidate_analysis: row }) => <tr key={period_start} data-selected={selected.period_start === period_start}>
            <th scope="row">{periodLabel(period_start, period, locale, false)}</th>
            <td>{row?.new_cv_count ?? "—"}</td><td>{row?.screened_cv_count ?? "—"}</td><td>{row?.interview_count ?? "—"}</td>
            <td>{row?.pass_count ?? "—"}</td><td>{row?.failed_count ?? "—"}</td>
            <td>{row?.offer_count ? <span className={styles.offer}>{row.offer_count}</span> : row?.offer_count ?? "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className={styles.note}>{en
        ? "Each candidate counts once per metric in each period. Interview outcomes use the latest completed round in that period."
        : "Mỗi ứng viên được tính một lần cho mỗi chỉ số trong kỳ. Kết quả dựa trên vòng phỏng vấn hoàn tất gần nhất trong kỳ."}</p>
    </section>
  </>;
}

export default function BoschJobInterviewReport({ jobId, jobTitle, viewerId, view, onAccessLost }: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [period, setPeriod] = useState<InterviewReportPeriod>("WEEK");
  const [selectedStart, setSelectedStart] = useState("");
  const [report, setReport] = useState<JobInterviewFeedbackReport | null>(null);
  const [requested, setRequested] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [feedbackSaved, setFeedbackSaved] = useState<FeedbackChange>();
  const feedback = view === "feedback";
  const reportPeriod: InterviewReportPeriod = feedback ? "WEEK" : period;
  const heading = feedback ? (en ? "Interview feedback" : "Feedback phỏng vấn") : (en ? "Recruitment analysis" : "Phân tích tuyển dụng");

  useEffect(() => {
    let ignore = false;
    getJobInterviewFeedbackReport(jobId, reportPeriod, feedback ? "FEEDBACK" : "ANALYSIS").then((data) => {
      if (ignore) return;
      if (!Array.isArray(data.interviews) || !Array.isArray(data.buckets) ||
          (!feedback && data.buckets.length > 0 && !("new_cv_count" in data.buckets[0]))) {
        throw new Error(en ? "The recruitment report is unavailable in this environment." : "Báo cáo tuyển dụng chưa khả dụng trong môi trường này.");
      }
      setReport(data);
    }).catch((cause: unknown) => {
      if (ignore) return;
      setError(cause instanceof Error ? cause.message : (en ? "Could not load the report." : "Không tải được báo cáo."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => { ignore = true; };
  }, [jobId, reportPeriod, requested, en, feedback, onAccessLost]);

  const buckets = report?.period === reportPeriod ? report.buckets : [];
  const match = buckets.findIndex((bucket) => bucket.period_start === selectedStart);
  const index = match < 0 ? buckets.length - 1 : match;
  const selected = buckets[index];
  const selectPeriod = (next: InterviewReportPeriod) => {
    if (next === period) return;
    setPeriod(next);
    setSelectedStart("");
    setReport(null);
    setError("");
    setLoading(true);
    setFeedbackSaved(undefined);
  };
  const refresh = () => {
    setError("");
    setLoading(true);
    setRequested((current) => current + 1);
  };

  return <section className={styles.report} aria-label={heading} aria-busy={loading}>
    <header className={styles.header}>
      <div>
        <h2>{heading}</h2>
        {selected && <p>{feedback
          ? (en ? `${selected.interview_count} completed · ${selected.awaiting_feedback_count} awaiting feedback`
            : `${selected.interview_count} buổi hoàn tất · ${selected.awaiting_feedback_count} chờ feedback`)
          : `${periodLabel(selected.period_start, reportPeriod, locale, true)} · ${en ? "Vietnam time (GMT+7)" : "Giờ Việt Nam (GMT+7)"}`}</p>}
      </div>
      <div className={styles.controls}>
        {!feedback && <div className={styles.period} role="group" aria-label={en ? "Report period" : "Kỳ báo cáo"}>
          <button type="button" aria-pressed={period === "WEEK"} onClick={() => selectPeriod("WEEK")}>{en ? "Weekly" : "Theo tuần"}</button>
          <button type="button" aria-pressed={period === "MONTH"} onClick={() => selectPeriod("MONTH")}>{en ? "Monthly" : "Theo tháng"}</button>
        </div>}
        {selected && <div className={styles.navigation}>
          {!feedback && <button type="button" className={styles.iconButton} disabled={index <= 0} aria-label={en ? "Previous period" : "Kỳ trước"} onClick={() => setSelectedStart(buckets[index - 1].period_start)}><ChevronLeft size={18}/></button>}
          {feedback ? <>
            <WeekPicker value={bucketDate(selected.period_start)}
              min={bucketDate(buckets[0].period_start)} max={bucketDate(buckets[buckets.length - 1].period_start)}
              label={`${en ? "Week" : "Tuần"} ${isoWeek(bucketDate(selected.period_start)).week} · ${dayLabel(bucketDate(selected.period_start))} – ${dayLabel(new Date(bucketDate(selected.period_start).getTime() + 6 * 86_400_000))} ${new Date(selected.period_start + "T00:00:00Z").getUTCFullYear()}`}
              en={en} onChange={(week) => { const key = bucketKey(week); if (buckets.some((b) => b.period_start === key)) setSelectedStart(key); }}/>
            <button type="button" className={styles.thisWeek} disabled={index === buckets.length - 1}
              onClick={() => setSelectedStart(buckets[buckets.length - 1].period_start)}>{en ? "This week" : "Tuần này"}</button>
          </> : <label className={styles.dateSelect}>
            <CalendarDays size={17} aria-hidden="true"/>
            <select aria-label={en ? "Select period" : "Chọn khoảng thời gian"} value={selected.period_start} onChange={(event) => setSelectedStart(event.target.value)}>
              {[...buckets].reverse().map((bucket) => <option key={bucket.period_start} value={bucket.period_start}>{periodLabel(bucket.period_start, reportPeriod, locale, true)}</option>)}
            </select>
          </label>}
          {!feedback && <button type="button" className={styles.iconButton} disabled={index >= buckets.length - 1} aria-label={en ? "Next period" : "Kỳ sau"} onClick={() => setSelectedStart(buckets[index + 1].period_start)}><ChevronRight size={18}/></button>}
        </div>}
      </div>
    </header>
    {error && <div className={styles.error} role="alert">
      <span>{error}</span>
      <button type="button" onClick={refresh}>{en ? "Retry" : "Thử lại"}</button>
    </div>}
    {feedbackSaved && <p className={styles.success} role="status">{
      feedbackSaved === "updated" ? (en ? "Feedback updated." : "Đã cập nhật feedback.")
        : feedbackSaved === "deleted" ? (en ? "Feedback deleted." : "Đã xóa feedback.")
        : (en ? "Feedback submitted." : "Đã gửi feedback.")
    }</p>}
    {loading && <p className={styles.empty} role="status">{en ? "Loading report…" : "Đang tải báo cáo…"}</p>}
    {!error && !loading && report && !feedback && buckets.length === 0 && <p className={styles.empty} role="status">{en ? "No recruitment activity in this period." : "Không có hoạt động tuyển dụng trong kỳ này."}</p>}
    {!error && report && selected && (feedback
      ? <FeedbackView key={selected.period_start} report={report} selected={selected} locale={locale} jobTitle={jobTitle} viewerId={viewerId}
        refreshing={loading} onSubmitted={(change) => { setFeedbackSaved(change); refresh(); }} onAccessLost={onAccessLost}/>
      : !loading && <AnalysisView buckets={buckets} selected={selected} period={period} locale={locale}/>)}
  </section>;
}
