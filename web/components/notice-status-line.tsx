"use client";

import { useEffect, useState } from "react";
import { getClient } from "@/lib/supabase";
import { listCandidateNotices, mailStatusLabel, markCandidateNotice, noticeDue, NOTICE_DAYS } from "@/lib/candidate-notice";
import styles from "./bosch-v2-pipeline.module.css";

const when = (iso: string, en: boolean) => new Date(iso).toLocaleString(en ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Line = { text: string; tone: "ok" | "wait" | "todo"; marked?: boolean };

/** Peter 11/12: after closing a candidate the TA must see, on the candidate, whether and how they were told. */
export default function NoticeStatusLine({ applicationId, jobId, positionFilled, closedAt, en }: {
  applicationId: string; jobId: string; positionFilled: boolean; closedAt?: string | null; en: boolean;
}) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [line, setLine] = useState<Line | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const { data, error } = await getClient().rpc("ats_rejection_mail_context", { p_application_id: applicationId });
      if (error) return;
      const mail = data as { status: string | null; due_at: string | null; sent_at: string | null } | null;
      let next: Line;
      if (mail?.status === "SENT") next = { text: tr(`Đã gửi email cho ứng viên ${mail.sent_at ? when(mail.sent_at, en) : ""}`, `Email sent to candidate ${mail.sent_at ? when(mail.sent_at, en) : ""}`), tone: "ok" };
      else if (mail?.status === "QUEUED") next = { text: `${mailStatusLabel("QUEUED", en)}${mail.due_at ? ` · ${when(mail.due_at, en)}` : ""}`, tone: "wait" };
      else if (mail?.status === "PROCESSING") next = { text: mailStatusLabel("PROCESSING", en), tone: "wait" };
      else {
        const marked = positionFilled ? (await listCandidateNotices(jobId, false).catch(() => [])).find((n) => n.application_id === applicationId) : undefined;
        if (marked?.sent_at) next = { text: tr(`Đã báo cách khác ${when(marked.sent_at, en)}${marked.sent_by_name ? ` · ${marked.sent_by_name}` : ""}`, `Told another way ${when(marked.sent_at, en)}${marked.sent_by_name ? ` · ${marked.sent_by_name}` : ""}`), tone: "ok", marked: true };
        else if (mail?.status === "FAILED" || mail?.status === "UNCERTAIN") next = { text: mailStatusLabel(mail.status, en), tone: "todo" };
        else if (positionFilled) next = { text: tr(`Chưa báo ứng viên${closedAt ? ` · hạn ${when(noticeDue(closedAt), en)} (${NOTICE_DAYS} ngày sau khi đóng)` : ""}`, `Candidate not told yet${closedAt ? ` · due ${when(noticeDue(closedAt), en)} (${NOTICE_DAYS} days after closing)` : ""}`), tone: "todo" };
        else next = { text: tr("Không gửi email cho ứng viên", "No email sent to candidate"), tone: "wait" };
      }
      if (live) setLine(next);
    })().catch(() => undefined);
    return () => { live = false; };
  }, [applicationId, jobId, positionFilled, closedAt, en, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!line) return null;
  const actionLabel = positionFilled && line.tone === "todo" ? tr("Đã báo cách khác", "Told another way") : line.marked ? tr("Bỏ đánh dấu", "Undo") : null;
  const toggle = async () => {
    setBusy(true);
    try { await markCandidateNotice(applicationId, !line.marked); setTick((t) => t + 1); } catch { /* the Job strip shows errors */ } finally { setBusy(false); }
  };
  return <p className={styles.noticeLine} data-tone={line.tone}>{tr("Thông báo ứng viên", "Candidate notice")}: {line.text}
    {actionLabel && <button type="button" className={styles.noticeAction} disabled={busy} onClick={() => void toggle()}>{actionLabel}</button>}</p>;
}
