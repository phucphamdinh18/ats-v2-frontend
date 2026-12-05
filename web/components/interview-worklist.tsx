"use client";
import { readViewState, writeViewState } from "@/lib/view-state";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/supabase";
import { listInterviewWorklist, type InterviewStatus, type InterviewWorklistItem } from "@/lib/interviews";
import { useLanguage } from "./language";
import { InterviewLifecycleActions } from "./bosch-job-interviews";
import styles from "./bosch-v2-interviews.module.css";

const LIMIT = 25;
function dateLabel(iso: string, locale: "vi" | "en"): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}
function safeMeetingUrl(value: string | null): string | null {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === "https:" ? url.href : null; }
  catch { return null; }
}

/** Existing backend worklist is the source of truth for appointments and access control. */
export default function InterviewWorklist({ onAccessLost }: { onAccessLost: () => void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const statuses: { id: InterviewStatus; label: string }[] = [
    { id: "SCHEDULED", label: en ? "Scheduled" : "Đã lên lịch" },
    { id: "COMPLETED", label: en ? "Completed" : "Đã hoàn tất" },
    { id: "CANCELLED", label: en ? "Cancelled" : "Đã hủy" },
  ];
  const savedInterviewView = useRef(readViewState<{ status: InterviewStatus; offset: number; selectedId: string | null }>(
    "ats-v2:interview-worklist", { status: "SCHEDULED", offset: 0, selectedId: null },
  ));
  const [status, setStatus] = useState<InterviewStatus>(() => savedInterviewView.current.status);
  const [offset, setOffset] = useState(() => savedInterviewView.current.offset);
  const [rows, setRows] = useState<InterviewWorklistItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => savedInterviewView.current.selectedId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  useEffect(() => {
    writeViewState("ats-v2:interview-worklist", { status, offset, selectedId });
  }, [status, offset, selectedId]);
  const requestVersion = useRef(0);
  const active = rows.find((row) => row.id === selectedId) || null;

  useEffect(() => {
    const version = ++requestVersion.current;
    setError("");
    setLoading(true);
    void listInterviewWorklist(status, LIMIT, offset).then((result) => {
      if (version !== requestVersion.current) return;
      setRows(result);
      setSelectedId((current) => current && result.some((row) => row.id === current) ? current : result[0]?.id || null);
    }).catch((cause: unknown) => {
      if (version !== requestVersion.current) return;
      setRows([]);
      setSelectedId(null);
      setError(cause instanceof Error ? cause.message : (en ? "Could not load interview schedule." : "Không tải được lịch phỏng vấn."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    }).finally(() => {
      if (version === requestVersion.current) setLoading(false);
    });
    return () => { requestVersion.current += 1; };
  }, [status, offset, onAccessLost, refreshVersion]);

  function changeStatus(next: InterviewStatus) {
    setStatus(next);
    setOffset(0);
  }
  return <section className={styles.root} aria-label={en ? "Interview schedule workspace" : "Lịch phỏng vấn"}>
    <div className={styles.heading}>
      <div>
        <h2>{en ? "Interview schedule" : "Lịch phỏng vấn"}</h2>
        <p>{en ? "Appointments available to you based on your ATS access." : "Các lịch hẹn bạn được xem theo quyền truy cập ATS."}</p>
      </div>
      <div className={styles.filters} role="group" aria-label={en ? "Filter interview status" : "Lọc trạng thái lịch phỏng vấn"}>
        {statuses.map((item) => <button key={item.id} type="button" className={status === item.id ? styles.active : ""} aria-pressed={status === item.id} onClick={() => changeStatus(item.id)}>{item.label}</button>)}
      </div>
    </div>
    <div className={styles.layout}>
      <div className={styles.listCard}>
        <div className={styles.summary} aria-label={en ? "Schedule summary" : "Tổng quan lịch trong trang"}>
          <div><span>{en ? "Status" : "Trạng thái"}</span><strong>{statuses.find((item) => item.id === status)?.label || status}</strong></div>
          <div><span>{en ? "Appointments on this page" : "Lịch trong trang"}</span><strong>{rows.length}</strong></div>
          <div><span>{en ? "Displayed time zone" : "Múi giờ hiển thị"}</span><strong>{en ? "Vietnam time (GMT+7)" : "Giờ Việt Nam (GMT+7)"}</strong></div>
        </div>
        <div className={styles.sectionTitle}><h3>{en ? "Interview Schedule" : "Danh sách lịch phỏng vấn"}</h3><small>{en ? "Authorized appointments" : "Lịch theo quyền truy cập"}</small></div>
        {error && <div className={styles.notice} role="alert">{error}</div>}
        {loading ? <p className={styles.empty} role="status">{en ? "Loading interviews…" : "Đang tải lịch phỏng vấn…"}</p> : <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Job opening" : "Vị trí tuyển dụng"}</th><th>{en ? "Type" : "Loại lịch"}</th><th>{en ? "Starts (GMT+7)" : "Bắt đầu (GMT+7)"}</th><th>{en ? "Feedback" : "Đánh giá"}</th></tr></thead>
            <tbody>{rows.map((item) => <tr key={item.id} className={selectedId === item.id ? styles.selected : ""}>
              <td><button type="button" aria-pressed={selectedId === item.id} onClick={() => setSelectedId(item.id)}>{item.candidate_name}</button></td>
              <td><strong>{item.job_code || item.job_title || "—"}</strong>{item.job_code && item.job_title && <small>{item.job_title}</small>}</td>
              <td>{item.interview_type}</td>
              <td>{dateLabel(item.starts_at, locale)}</td>
              <td>{item.feedback_submitted ? (en ? "Submitted" : "Đã gửi") : (en ? "Pending / N/A" : "Chưa gửi / Không áp dụng")}<small>{item.feedback_count || 0} {en ? "record(s)" : "đánh giá"}</small></td>
            </tr>)}</tbody>
          </table>
          {!rows.length && !error && <p className={styles.empty}>{en ? "No interviews match this filter." : "Không có lịch phỏng vấn phù hợp với bộ lọc."}</p>}
        </div>}
        <div className={styles.pagination}>
          <button type="button" className={styles.retry} disabled={loading || offset === 0} onClick={() => setOffset((current) => Math.max(0, current - LIMIT))}>{en ? "Previous" : "Trang trước"}</button>
          <span>{en ? `Page ${offset / LIMIT + 1} · up to ${LIMIT} appointments per page` : `Trang ${offset / LIMIT + 1} · tối đa ${LIMIT} lịch / trang`}</span>
          <button type="button" className={styles.retry} disabled={loading || rows.length < LIMIT} onClick={() => setOffset((current) => current + LIMIT)}>{en ? "Next" : "Trang sau"}</button>
        </div>
      </div>
      <aside className={styles.detailCard} aria-label={en ? "Interview details" : "Chi tiết lịch phỏng vấn"}>
        <div className={styles.detailHeader}><h3>{active?.candidate_name || (en ? "Interview details" : "Chi tiết lịch phỏng vấn")}</h3><p>{active?.job_title || (en ? "Select an interview to view its schedule" : "Chọn lịch để xem chi tiết")}</p></div>
        {active ? <>
          <div className={styles.detailsBlock}><h4>{en ? "Schedule Details" : "Thông tin lịch phỏng vấn"}</h4><dl className={styles.fields}>
            <dt>{en ? "Job" : "Vị trí"}</dt><dd>{active.job_title}</dd>
            <dt>{en ? "Type" : "Loại lịch"}</dt><dd>{active.interview_type}</dd>
            <dt>{en ? "Status" : "Trạng thái"}</dt><dd>{statuses.find((item) => item.id === active.status)?.label || active.status}</dd>
            <dt>{en ? "Starts" : "Bắt đầu"}</dt><dd>{dateLabel(active.starts_at, locale)}</dd>
            <dt>{en ? "Ends" : "Kết thúc"}</dt><dd>{dateLabel(active.ends_at, locale)}</dd>
            <dt>{en ? "Original time zone" : "Múi giờ gốc"}</dt><dd>{active.timezone || "—"}</dd>
            <dt>{en ? "Location" : "Địa điểm"}</dt><dd>{active.location || "—"}</dd>
            <dt>Feedback</dt><dd>{active.feedback_count || 0}</dd>
          </dl>
          {safeMeetingUrl(active.meeting_url) && <a className={styles.meeting} href={safeMeetingUrl(active.meeting_url)!} target="_blank" rel="noopener noreferrer">{en ? "Open meeting" : "Mở cuộc họp"}</a>}</div>
          <div className={styles.detailsBlock}><h4>{en ? "Interviewers" : "Người phỏng vấn"}</h4>
          {active.participants?.length ? <ul className={styles.participants}>{active.participants.map((participant) => <li key={participant.id}><strong>{participant.display_name}</strong><small>{participant.role}</small></li>)}</ul> : <p className={styles.muted}>{en ? "No participant information available." : "Chưa có thông tin người tham gia."}</p>}
          </div>
          <InterviewLifecycleActions
            key={active.id}
            item={active}
            en={en}
            onChanged={() => setRefreshVersion((value) => value + 1)}
            onAccessLost={onAccessLost}
          />
          <p className={styles.disclaimer}>{en ? "Scheduling, decisions, and feedback follow your ATS role and job access." : "Đặt lịch, quyết định và feedback tuân theo vai trò ATS và quyền truy cập Job của bạn."}</p>
        </> : <p className={styles.muted}>{en ? "Choose an interview from the list to view its details." : "Chọn một lịch phỏng vấn trong danh sách để xem chi tiết."}</p>}
      </aside>
    </div>
  </section>;
}
