"use client";

import { useEffect, useState } from "react";
import { offerError, offerWorkflow, type WorkflowOffer } from "@/lib/offer-approval";
import { ApiError } from "@/lib/supabase";
import { useLanguage } from "./language";
import styles from "./bosch-v2-job-detail.module.css";

const PAGE_SIZE = 25;

export function OfferActivityTimeline({ events }: { events: WorkflowOffer["events"] }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  if (!events.length) {
    return <p className={styles.empty}>{en ? "No offer events recorded." : "Chưa có hoạt động Offer được ghi nhận."}</p>;
  }
  return <ol className={styles.timeline}>{events.map((event, index) =>
    <li key={`${event.at}-${index}`}>
      <strong>{event.type}</strong>
      <small>{event.actor_name || "—"} · <time dateTime={event.at}>{new Date(event.at).toLocaleString(
        en ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" },
      )}</time> GMT+7</small>
    </li>
  )}</ol>;
}

export default function OfferProposalActivity({ jobId, initialOfferId, onAccessLost }: {
  jobId: string;
  initialOfferId?: string;
  onAccessLost: () => void;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [offset, setOffset] = useState(0);
  const [offerId, setOfferId] = useState(initialOfferId);
  const [rows, setRows] = useState<WorkflowOffer[]>([]);
  const [detail, setDetail] = useState<WorkflowOffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(!!initialOfferId);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    let current = true;
    setLoading(true);
    setRows([]);
    setListError("");
    void offerWorkflow<WorkflowOffer[]>({ action: "list", job_id: jobId, limit: PAGE_SIZE, offset })
      .then((offers) => {
        if (current) setRows(offers.filter((offer) => offer.job_id === jobId));
      })
      .catch((error: unknown) => {
        if (!current) return;
        setListError(offerError(error, en));
        if (error instanceof ApiError && error.status === 401) onAccessLost();
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [jobId, offset, en, onAccessLost]);

  useEffect(() => {
    if (!offerId) return;
    let current = true;
    setDetail(null);
    setLoadingDetail(true);
    setDetailError("");
    void offerWorkflow<WorkflowOffer[]>({ action: "detail", offer_id: offerId })
      .then(([offer]) => {
        if (!current) return;
        if (offer?.id !== offerId || offer.job_id !== jobId) throw new Error("OFFER_JOB_MISMATCH");
        setDetail(offer);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setDetailError(offerError(error, en));
        if (error instanceof ApiError && error.status === 401) onAccessLost();
      })
      .finally(() => { if (current) setLoadingDetail(false); });
    return () => { current = false; };
  }, [jobId, offerId, en, onAccessLost]);

  const title = en ? "Offer proposal activity" : "Hoạt động đề xuất Offer";
  const timeline = detail?.id === offerId ? detail : null;
  return <section className={styles.aux} aria-label={title}>
    <div className={styles.sectionHead}><h2>{title}</h2></div>
    <div className={styles.twoColumn}>
      <div className={styles.tableScroll}>
        {listError && <p className={styles.error} role="alert">{listError}</p>}
        {loading ? <p role="status">{en ? "Loading proposals…" : "Đang tải đề xuất…"}</p> :
          rows.length ? <table className={styles.nativeTable}>
            <thead><tr><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Version" : "Phiên bản"}</th></tr></thead>
            <tbody>{rows.map((offer) => <tr key={offer.id}>
              <td><button type="button" className={styles.linkButton} aria-pressed={offerId === offer.id}
                aria-label={`${offer.candidate_name} · v${offer.version}`}
                onClick={() => setOfferId(offer.id)}>{offer.candidate_name}</button></td>
              <td>v{offer.version}</td>
            </tr>)}</tbody>
          </table> : !listError && <p className={styles.empty}>{en ? "No offer proposals on this page." : "Không có đề xuất Offer trên trang này."}</p>}
        {(offset > 0 || rows.length === PAGE_SIZE) && <div className={styles.pager}>
          <button type="button" className={styles.outline} disabled={loading || offset === 0}
            onClick={() => setOffset(offset - PAGE_SIZE)}>{en ? "Previous" : "Trước"}</button>
          <button type="button" className={styles.outline} disabled={loading || rows.length < PAGE_SIZE}
            onClick={() => setOffset(offset + PAGE_SIZE)}>{en ? "Next" : "Tiếp"}</button>
        </div>}
      </div>
      <aside className={styles.detailPane} aria-label={en ? "Offer timeline" : "Lịch sử đề xuất Offer"}>
        {timeline && <><h3>{timeline.candidate_name} · v{timeline.version}</h3><OfferActivityTimeline events={timeline.events}/></>}
        {loadingDetail && <p role="status">{en ? "Loading activity…" : "Đang tải hoạt động…"}</p>}
        {detailError && <p className={styles.error} role="alert">{detailError}</p>}
        {!offerId && <p className={styles.empty}>{en ? "Select an offer proposal to see its activity." : "Chọn đề xuất Offer để xem lịch sử."}</p>}
      </aside>
    </div>
  </section>;
}
