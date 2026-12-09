"use client";
import { useEffect, useMemo, useState } from "react";
import type { Job } from "@/lib/policy";
import { adminOverview, groupNudges, jobProgress, orgTiles, type AdminOverview, type Nudge } from "@/lib/admin-overview";
import { isMissingFunction } from "@/lib/application-outcomes";
import styles from "./admin-home.module.css";

type Props = {
  jobs: Job[];
  en: boolean;
  version?: number;
  onOpenJob: (job: Job, tab?: "team") => void;
  onOpenReport?: () => void;
  onOpenUsers?: () => void;
};

const DAY = 86_400_000;

/**
 * Home for the Admin perspective: what only Admin can do, who to nudge, and organization numbers.
 * Admin follows approvals but never approves on behalf (Peter, 2026-12-09).
 */
export default function AdminHome({ jobs, en, version = 0, onOpenJob, onOpenReport, onOpenUsers }: Props) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const now = Date.now();
    adminOverview(new Date(now - 365 * DAY), new Date(now + DAY))
      .then((d) => { if (alive) { setData(d); setError(""); } })
      .catch((cause) => {
        if (!alive) return;
        setError(isMissingFunction(cause)
          ? tr("Cần chạy bản cập nhật database TEST (admin_overview_20261209.sql) để hiện phần này.", "This part needs the TEST database update (admin_overview_20261209.sql).")
          : tr("Chưa tải được số liệu toàn tổ chức. Bấm Tải lại để thử lại.", "Organization data could not be loaded. Use Refresh to try again."));
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, en]);

  const tiles = useMemo(() => orgTiles(jobs), [jobs]);
  const holders = useMemo(() => (data ? groupNudges(data.nudges, tr("Chưa rõ tên", "Unknown")) : []), [data, en]);
  const lateTotal = holders.reduce((n, h) => n + h.count, 0);
  const byId = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const openJob = (id: string, tab?: "team") => { const job = byId.get(id); if (job) { if (tab) onOpenJob(job, tab); else onOpenJob(job); } };
  const progress = jobs
    .filter((j) => j.status === "OPEN" || j.status === "ON_HOLD")
    .map((j) => ({ job: j, ...jobProgress(j) }))
    .sort((a, b) => b.remaining - a.remaining || a.job.title.localeCompare(b.job.title));
  const pendingApprovals = (data?.approvers ?? []).filter((a) => a.pending > 0)
    .sort((a, b) => (b.oldest_pending_days ?? 0) - (a.oldest_pending_days ?? 0));

  const kindText = (n: Nudge) => {
    const c = n.count;
    switch (n.kind) {
      case "SCREEN_LATE": return tr(`${c} hồ sơ mới chưa sàng lọc`, `${c} new applications not screened`);
      case "INTERVIEW_UNSCHEDULED": return tr(`${c} ứng viên vòng phỏng vấn chưa có lịch`, `${c} interview-stage candidates without a booking`);
      case "FEEDBACK_LATE": return tr(`${c} feedback phỏng vấn chưa gửi`, `${c} interview feedback not submitted`);
      case "OFFER_APPROVAL": return tr(`${c} Offer chờ duyệt`, `${c} offers awaiting approval`);
      default: return tr(`${c} Job chờ duyệt`, `${c} Jobs awaiting approval`);
    }
  };
  const roleText = (r: Nudge["holder_role"]) => ({
    TA: "TA", HM: "Hiring Manager", INTERVIEWER: tr("Người phỏng vấn", "Interviewer"), APPROVER: tr("Người duyệt", "Approver"),
  })[r];
  const days = (d: number) => tr(`${d} ngày`, `${d} day${d === 1 ? "" : "s"}`);

  const mine: { key: string; tone: string; title: string; ctx: string; cta?: string; act?: () => void }[] = [];
  if (data) {
    const a = data.admin;
    if (a.access_requests > 0) mine.push({ key: "access", tone: styles.dotRed,
      title: tr(`${a.access_requests} yêu cầu cấp quyền ATS`, `${a.access_requests} ATS access requests`),
      ctx: a.access_oldest_days != null ? tr(`Cũ nhất ${a.access_oldest_days} ngày`, `Oldest ${a.access_oldest_days} days`) : "",
      cta: tr("Xem yêu cầu", "Review requests"), act: onOpenUsers });
    for (const j of a.no_primary_ta) mine.push({ key: `ta-${j.job_id}`, tone: styles.dotAmber,
      title: tr(`${j.title} chưa có TA chính`, `${j.title} has no Primary TA`),
      ctx: tr(`${j.status === "DRAFT" ? "Draft" : j.status === "ON_HOLD" ? "Tạm dừng" : "Đang tuyển"} · ${j.tas} TA hỗ trợ`, `${j.status} · ${j.tas} support TA`),
      cta: tr("Mở Job để gán", "Open Job to assign"), act: () => openJob(j.job_id, "team") });
    for (const j of a.drafts_not_sent) mine.push({ key: `draft-${j.job_id}`, tone: styles.dotAmber,
      title: tr(`Job Draft chưa gửi duyệt: ${j.title}`, `Draft Job not sent for approval: ${j.title}`),
      ctx: tr(`Tạo ${j.age_days} ngày trước`, `Created ${j.age_days} days ago`),
      cta: tr("Mở Job", "Open Job"), act: () => openJob(j.job_id) });
    if (a.failed_emails > 0) mine.push({ key: "mail", tone: styles.dot,
      title: tr(`${a.failed_emails} email Offer gửi lỗi trong 30 ngày`, `${a.failed_emails} Offer emails failed in 30 days`),
      ctx: a.failed_email_last ? tr(`Lần gần nhất ${new Date(a.failed_email_last).toLocaleString("vi-VN", { timeZone: "Asia/Bangkok" })}`, `Last ${new Date(a.failed_email_last).toLocaleString("en-GB", { timeZone: "Asia/Bangkok" })}`) : "" });
  }

  return <div className={styles.wrap}>
    <section className={styles.tiles} aria-label={tr("Số liệu toàn tổ chức", "Organization numbers")}>
      <button type="button" className={styles.tile} onClick={onOpenReport}>
        <span>{tr("Job đang tuyển", "Jobs hiring")}</span><strong>{tiles.open}</strong>
        <small>{tr(`${tiles.drafts} Draft · ${tiles.onHold} tạm dừng`, `${tiles.drafts} draft · ${tiles.onHold} on hold`)}</small>
      </button>
      <button type="button" className={styles.tile} onClick={onOpenReport}>
        <span>{tr("HC còn thiếu", "HC still open")}</span><strong>{tiles.remaining}</strong>
        <small>{tr(`trên ${tiles.hc} HC của Job đang tuyển`, `of ${tiles.hc} HC on live Jobs`)}</small>
      </button>
      <button type="button" className={styles.tile} onClick={onOpenReport}>
        <span>{tr("Ứng viên đang xử lý", "Candidates in progress")}</span><strong>{tiles.active}</strong>
        <small>{tr(`${tiles.newCount} chờ sàng lọc`, `${tiles.newCount} awaiting screening`)}</small>
      </button>
      <button type="button" className={styles.tile} onClick={onOpenReport}>
        <span>{tr("Chờ onboard", "Waiting to onboard")}</span><strong>{tiles.waiting}</strong>
        <small>{tr(`${tiles.hired} đã hired trên Job đang tuyển`, `${tiles.hired} hired on live Jobs`)}</small>
      </button>
      <button type="button" className={styles.tile} onClick={() => document.getElementById("admin-nudges")?.focus()}>
        <span>{tr("Việc đang trễ", "Overdue work")}</span><strong>{data ? lateTotal : "—"}</strong>
        <small className={holders.length ? styles.bad : undefined}>{data ? tr(`${holders.length} người cần nhắc`, `${holders.length} people to nudge`) : "—"}</small>
      </button>
    </section>

    {error && <p role="alert" className={styles.error}>{error}</p>}

    <div className={styles.grid}>
      <div className={styles.col}>
        <section className={styles.card} aria-label={tr("Việc của tôi", "My work")}>
          <div className={styles.head}><h2>{tr("Việc của tôi", "My work")}</h2><p>{tr("Chỉ Admin làm được", "Only Admin can do these")}</p></div>
          {!data && !error && <p className={styles.empty} role="status">{tr("Đang tải…", "Loading…")}</p>}
          {data && !mine.length && <p className={styles.empty}>{tr("Không có việc nào cần Admin xử lý.", "Nothing needs an Admin right now.")}</p>}
          {mine.map((m) => <div key={m.key} className={styles.row}>
            <span className={`${styles.dot} ${m.tone}`} aria-hidden="true"/>
            <div className={styles.copy}><strong>{m.title}</strong>{m.ctx && <small>{m.ctx}</small>}</div>
            {m.cta && m.act && <button type="button" className={styles.btn} onClick={m.act}>{m.cta}</button>}
          </div>)}
        </section>

        <section className={styles.card} id="admin-nudges" tabIndex={-1} aria-label={tr("Cần nhắc ai", "Who to nudge")}>
          <div className={styles.head}>
            <h2>{tr("Cần nhắc ai", "Who to nudge")}</h2>
            <p>{tr("Việc của người khác đang trễ: hồ sơ mới 3 ngày, feedback 2 ngày, chờ duyệt 3 ngày", "Others' overdue work: new applications 3 days, feedback 2 days, approvals 3 days")}</p>
          </div>
          {data && !holders.length && <p className={styles.empty}>{tr("Không có việc nào trễ.", "Nothing is overdue.")}</p>}
          {holders.length > 0 && <div className={styles.scroll}><table className={styles.table}>
            <thead><tr><th>{tr("Người giữ việc", "Holder")}</th><th>{tr("Việc trễ", "Overdue work")}</th><th>{tr("Trễ lâu nhất", "Oldest")}</th></tr></thead>
            <tbody>{holders.map((h) => <tr key={h.holder_id}>
              <td><div className={styles.who}>{h.name}</div><div className={styles.role}>{roleText(h.role)}</div></td>
              <td><div className={styles.items}>{h.items.map((n) => <button type="button" key={`${n.kind}-${n.job_id}`} onClick={() => openJob(n.job_id)}>
                {kindText(n)} · {n.job_title || tr("Job", "Job")}
              </button>)}</div></td>
              <td className={h.oldest_days >= 5 ? styles.veryLate : styles.late}>{days(h.oldest_days)}</td>
            </tr>)}</tbody>
          </table></div>}
        </section>
      </div>

      <aside className={styles.col}>
        <section className={styles.card} aria-label={tr("Tiến độ HC theo Job", "HC progress by Job")}>
          <div className={styles.head}><h2>{tr("Tiến độ HC theo Job", "HC progress by Job")}</h2></div>
          {!progress.length && <p className={styles.empty}>{tr("Không có Job đang tuyển.", "No live Jobs.")}</p>}
          {progress.map((p) => <div key={p.job.id} className={styles.prog}>
            <div className={styles.progTop}>
              <button type="button" onClick={() => onOpenJob(p.job)}>{p.job.title}</button>
              <span>{tr(`${p.hired + p.waiting}/${p.hc} HC`, `${p.hired + p.waiting}/${p.hc} HC`)}{p.waiting ? tr(` · ${p.waiting} chờ onboard`, ` · ${p.waiting} waiting`) : ""}</span>
            </div>
            <div className={styles.bar} role="img" aria-label={tr(`${p.hired} hired, ${p.waiting} chờ onboard, còn thiếu ${p.remaining}`, `${p.hired} hired, ${p.waiting} waiting, ${p.remaining} open`)}>
              <i className={styles.hired} style={{ width: `${(p.hired / p.hc) * 100}%` }}/>
              <i className={styles.waiting} style={{ width: `${(p.waiting / p.hc) * 100}%` }}/>
            </div>
          </div>)}
          <div className={styles.legend}><span><i className={styles.hired}/>Hired</span><span><i className={styles.waiting}/>{tr("Chờ onboard", "Waiting")}</span><span><i/>{tr("Còn thiếu", "Open")}</span></div>
        </section>

        <section className={styles.card} aria-label={tr("Đang chờ duyệt", "Awaiting approval")}>
          <div className={styles.head}><h2>{tr("Đang chờ duyệt", "Awaiting approval")}</h2></div>
          <p className={styles.note}>{tr("Admin theo dõi và nhắc. Chỉ người duyệt được chọn mới bấm Duyệt.", "Admin follows up. Only the chosen approver can approve.")}</p>
          {data && !pendingApprovals.length && <p className={styles.empty}>{tr("Không có gì đang chờ duyệt.", "Nothing is awaiting approval.")}</p>}
          {pendingApprovals.map((a) => <div key={`${a.user_id}-${a.kind}`} className={styles.row}>
            <div className={styles.copy}>
              <strong>{a.name || tr("Người duyệt", "Approver")}</strong>
              <small>{a.kind === "OFFER" ? tr(`${a.pending} Offer đang chờ`, `${a.pending} offers pending`) : tr(`${a.pending} Job đang chờ`, `${a.pending} Jobs pending`)}</small>
            </div>
            <span className={(a.oldest_pending_days ?? 0) > 3 ? styles.veryLate : styles.role}>{days(a.oldest_pending_days ?? 0)}</span>
          </div>)}
        </section>
      </aside>
    </div>
  </div>;
}
