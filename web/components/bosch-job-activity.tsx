"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, FileText, UserRound } from "lucide-react";
import {
  applicationDetail,
  listApplications,
  type Application,
  type ApplicationDetail,
  type ApplicationEvent,
} from "@/lib/applications";
import { offerError, offerWorkflow, type WorkflowOffer } from "@/lib/offer-approval";
import { ApiError } from "@/lib/supabase";
import { useLanguage } from "./language";
import styles from "./bosch-job-activity-center.module.css";

const PAGE_SIZE = 25;
const TIME_ZONE = "Asia/Ho_Chi_Minh";

type RecordType = "application" | "offer";
type ActivityRecord =
  | { key: string; type: "application"; date: string; application: Application }
  | { key: string; type: "offer"; date: string; offer: WorkflowOffer };
type OfferEvent = WorkflowOffer["events"][number];
type TimelineEvent =
  | { key: string; type: "application"; label: string; actor: string | null; at: string; detail?: string }
  | { key: string; type: "offer"; label: string; actor: string | null; at: string };

async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index]);
    }
  }));
  return results;
}

function eventTime(a: { created_at: string } | { at: string }, b: { created_at: string } | { at: string }) {
  const first = "created_at" in a ? a.created_at : a.at;
  const second = "created_at" in b ? b.created_at : b.at;
  return new Date(first).getTime() - new Date(second).getTime();
}

function formatDate(value: string | null | undefined, en: boolean, withTime = true) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "—";
  return new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", {
    day: "2-digit", month: "short", year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    timeZone: TIME_ZONE,
  }).format(new Date(value));
}

function normalized(value: string | null | undefined) {
  return (value || "").toLocaleLowerCase().replaceAll("_", " ").trim();
}

function statusTone(value: string) {
  const status = normalized(value);
  if (["accepted", "hired", "approved"].includes(status)) return "positive";
  if (["rejected", "declined", "expired", "withdrawn", "cancelled"].includes(status)) return "negative";
  if (["pending", "sent", "interview", "screen", "new", "active"].includes(status)) return "pending";
  return "neutral";
}

function applicationEvents(detail: ApplicationDetail | undefined): TimelineEvent[] {
  return (detail?.events || []).slice().sort(eventTime).map((event: ApplicationEvent) => ({
    key: event.event_id,
    type: "application" as const,
    label: event.event_type,
    actor: event.actor_display_name || null,
    at: event.created_at,
    detail: event.from_stage || event.to_stage
      ? `${event.from_stage || "—"} → ${event.to_stage || "—"}`
      : undefined,
  }));
}

function offerEvents(offer: WorkflowOffer | null): TimelineEvent[] {
  return (offer?.events || []).slice().sort(eventTime).map((event: OfferEvent, index) => ({
    key: `${event.at}:${event.type}:${index}`,
    type: "offer" as const,
    label: event.type,
    actor: event.actor_name || null,
    at: event.at,
  }));
}

/** One Job-scoped view over the existing Application and Offer history APIs. */
export default function BoschJobActivity({
  jobId,
  canViewOffers = false,
  initialOfferId,
  onAccessLost,
}: {
  jobId: string;
  canViewOffers?: boolean;
  initialOfferId?: string;
  onAccessLost: () => void;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [filter, setFilter] = useState<"all" | RecordType>("all");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [applications, setApplications] = useState<Application[]>([]);
  const [offers, setOffers] = useState<WorkflowOffer[]>([]);
  const [pinnedOffer, setPinnedOffer] = useState<WorkflowOffer | null>(null);
  const [applicationDetails, setApplicationDetails] = useState<Record<string, ApplicationDetail>>({});
  const [applicationHistoryErrors, setApplicationHistoryErrors] = useState<Record<string, string>>({});
  const [offerDetails, setOfferDetails] = useState<Record<string, WorkflowOffer>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [applicationsError, setApplicationsError] = useState("");
  const [offersError, setOffersError] = useState("");
  const [offerDetailError, setOfferDetailError] = useState("");
  const [offerDetailLoading, setOfferDetailLoading] = useState(false);
  const [hasMoreApplications, setHasMoreApplications] = useState(false);
  const [hasMoreOffers, setHasMoreOffers] = useState(false);
  const requestRevision = useRef(0);
  const detailRevision = useRef(0);
  const initialOfferResolved = useRef<string | null>(null);

  useEffect(() => {
    const requestId = ++requestRevision.current;
    setLoading(true);
    setApplications([]);
    setOffers([]);
    setPinnedOffer(null);
    setApplicationDetails({});
    setApplicationHistoryErrors({});
    setOfferDetails({});
    setSelectedKey(null);
    setApplicationsError("");
    setOffersError("");
    setOfferDetailError("");
    setHasMoreApplications(false);
    setHasMoreOffers(false);

    const applicationRequest = listApplications(jobId, PAGE_SIZE, offset);
    const offerRequest = canViewOffers
      ? offerWorkflow<WorkflowOffer[]>({ action: "list", job_id: jobId, limit: PAGE_SIZE, offset })
      : Promise.resolve<WorkflowOffer[]>([]);

    void Promise.allSettled([applicationRequest, offerRequest]).then(([applicationResult, offerResult]) => {
      if (requestId !== requestRevision.current) return;
      if (applicationResult.status === "fulfilled") {
        setApplications(applicationResult.value.applications);
        setHasMoreApplications(applicationResult.value.applications.length === PAGE_SIZE);
      } else {
        setApplicationsError(applicationResult.reason instanceof Error
          ? applicationResult.reason.message
          : (en ? "Could not load application history." : "Không tải được lịch sử hồ sơ."));
        if (applicationResult.reason instanceof ApiError && applicationResult.reason.status === 401) onAccessLost();
      }
      if (offerResult.status === "fulfilled") {
        const jobOffers = offerResult.value.filter((offer) => offer.job_id === jobId);
        setOffers(jobOffers);
        setHasMoreOffers(jobOffers.length === PAGE_SIZE);
        if (initialOfferId && jobOffers.some((offer) => offer.id === initialOfferId)) {
          setSelectedKey(`offer:${initialOfferId}`);
          initialOfferResolved.current = initialOfferId;
        }
      } else {
        setOffersError(offerError(offerResult.reason, en));
        if (offerResult.reason instanceof ApiError && offerResult.reason.status === 401) onAccessLost();
      }
    }).finally(() => {
      if (requestId === requestRevision.current) setLoading(false);
    });

    return () => { requestRevision.current += 1; detailRevision.current += 1; };
  }, [jobId, offset, canViewOffers, initialOfferId, en, onAccessLost]);

  // The existing Application endpoint exposes events per application, not as a bulk feed.
  // Load this visible page with bounded concurrency so actor search and Latest event use real logs.
  useEffect(() => {
    let live = true;
    const missing = applications.filter((item) => !applicationDetails[item.application_id] && !applicationHistoryErrors[item.application_id]);
    if (!missing.length) return () => { live = false; };
    void mapLimit(missing, 4, async (item) => {
      try {
        const detail = await applicationDetail(jobId, item.application_id);
        return { id: item.application_id, detail } as const;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) onAccessLost();
        return { id: item.application_id, error: error instanceof Error ? error.message : (en ? "Could not load application events." : "Không tải được lịch sử hồ sơ.") } as const;
      }
    }).then((results) => {
      if (!live) return;
      const loaded: Record<string, ApplicationDetail> = {};
      const failed: Record<string, string> = {};
      for (const result of results) {
        if ("detail" in result && result.detail) loaded[result.id] = result.detail;
        else failed[result.id] = result.error;
      }
      setApplicationDetails((current) => ({ ...current, ...loaded }));
      setApplicationHistoryErrors((current) => ({ ...current, ...failed }));
    });
    return () => { live = false; };
  }, [jobId, applications, applicationDetails, applicationHistoryErrors, en, onAccessLost]);

  // Preserve the jump from Offers to the exact proposal version even when it is outside page 1.
  useEffect(() => {
    if (!canViewOffers || !initialOfferId || initialOfferResolved.current === initialOfferId || loading) return;
    if (offers.some((offer) => offer.id === initialOfferId)) {
      initialOfferResolved.current = initialOfferId;
      setSelectedKey(`offer:${initialOfferId}`);
      return;
    }
    let live = true;
    initialOfferResolved.current = initialOfferId;
    void offerWorkflow<WorkflowOffer[]>({ action: "detail", offer_id: initialOfferId }).then(([offer]) => {
      if (!live || !offer || offer.id !== initialOfferId || offer.job_id !== jobId) return;
      setPinnedOffer(offer);
      setOfferDetails((current) => ({ ...current, [offer.id]: offer }));
      setSelectedKey(`offer:${offer.id}`);
    }).catch((error: unknown) => {
      if (live) setOfferDetailError(offerError(error, en));
      if (error instanceof ApiError && error.status === 401) onAccessLost();
    });
    return () => { live = false; };
  }, [canViewOffers, initialOfferId, loading, offers, jobId, en, onAccessLost]);

  const records = useMemo<ActivityRecord[]>(() => {
    const applicationRows: ActivityRecord[] = applications.map((application) => {
      const events = applicationDetails[application.application_id]?.events || [];
      const latest = events.slice().sort(eventTime).at(-1);
      return {
        key: `application:${application.application_id}`,
        type: "application",
        date: latest?.created_at || application.created_at,
        application,
      };
    });
    const offerRows: ActivityRecord[] = [...offers, ...(pinnedOffer ? [pinnedOffer] : [])]
      .filter((offer, index, list) => list.findIndex((item) => item.id === offer.id) === index)
      .map((offer) => {
        const latest = (offerDetails[offer.id] || offer).events.slice().sort(eventTime).at(-1);
        return { key: `offer:${offer.id}`, type: "offer", date: latest?.at || offer.created_at, offer };
      });
    return [...applicationRows, ...offerRows].sort((a, b) => {
      const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
      return Number.isFinite(diff) ? diff : 0;
    });
  }, [applications, offers, pinnedOffer, applicationDetails, offerDetails]);

  const visibleRecords = useMemo(() => {
    const needle = normalized(query);
    return records.filter((record) => {
      if (filter !== "all" && record.type !== filter) return false;
      if (!needle) return true;
      if (record.type === "application") {
        const actorNames = applicationDetails[record.application.application_id]?.events.map((event) => event.actor_display_name).join(" ") || "";
        return normalized(record.application.candidate_name).includes(needle) || normalized(actorNames).includes(needle);
      }
      const actorNames = (offerDetails[record.offer.id] || record.offer).events.map((event) => event.actor_name).join(" ");
      return normalized(record.offer.candidate_name).includes(needle) || normalized(actorNames).includes(needle);
    });
  }, [records, filter, query, applicationDetails, offerDetails]);

  useEffect(() => {
    if (selectedKey && !visibleRecords.some((record) => record.key === selectedKey)) {
      setSelectedKey(null);
      setOfferDetailError("");
    }
  }, [selectedKey, visibleRecords]);

  const selectedRecord = records.find((record) => record.key === selectedKey) || null;
  const selectedOfferId = selectedRecord?.type === "offer" ? selectedRecord.offer.id : null;
  useEffect(() => {
    if (!selectedOfferId || offerDetails[selectedOfferId]) return;
    let live = true;
    const requestId = ++detailRevision.current;
    setOfferDetailLoading(true);
    setOfferDetailError("");
    void offerWorkflow<WorkflowOffer[]>({ action: "detail", offer_id: selectedOfferId }).then(([offer]) => {
      if (!live || requestId !== detailRevision.current) return;
      if (!offer || offer.id !== selectedOfferId || offer.job_id !== jobId) throw new Error("OFFER_JOB_MISMATCH");
      setOfferDetails((current) => ({ ...current, [offer.id]: offer }));
    }).catch((error: unknown) => {
      if (!live || requestId !== detailRevision.current) return;
      setOfferDetailError(offerError(error, en));
      if (error instanceof ApiError && error.status === 401) onAccessLost();
    }).finally(() => {
      if (live && requestId === detailRevision.current) setOfferDetailLoading(false);
    });
    return () => { live = false; };
  }, [selectedOfferId, offerDetails, jobId, en, onAccessLost]);

  const hasNext = filter === "application" ? hasMoreApplications
    : filter === "offer" ? hasMoreOffers : hasMoreApplications || hasMoreOffers;
  const hasPrevious = offset > 0;
  const historyPending = applications.some((item) => !applicationDetails[item.application_id] && !applicationHistoryErrors[item.application_id]);

  function changeFilter(next: "all" | RecordType) {
    setFilter(next);
    setSelectedKey(null);
    setOfferDetailError("");
  }

  function changePage(nextOffset: number) {
    setOffset(nextOffset);
    setSelectedKey(null);
  }

  function eventActor(record: ActivityRecord) {
    if (record.type === "application") {
      const latest = applicationDetails[record.application.application_id]?.events.slice().sort(eventTime).at(-1);
      return latest?.actor_display_name || "—";
    }
    const latest = (offerDetails[record.offer.id] || record.offer).events.slice().sort(eventTime).at(-1);
    return latest?.actor_name || "—";
  }

  function latestEventLabel(record: ActivityRecord) {
    if (record.type === "application") {
      if (applicationHistoryErrors[record.application.application_id]) return en ? "History unavailable" : "Không tải được lịch sử";
      if (!applicationDetails[record.application.application_id]) return en ? "Loading…" : "Đang tải…";
      return applicationDetails[record.application.application_id].events.slice().sort(eventTime).at(-1)?.event_type || (en ? "No event recorded" : "Chưa có sự kiện");
    }
    return (offerDetails[record.offer.id] || record.offer).events.slice().sort(eventTime).at(-1)?.type || (en ? "No event recorded" : "Chưa có sự kiện");
  }

  const title = en ? "Job activity" : "Hoạt động Job";
  return <section className={styles.page} aria-label={title}>
    <header className={styles.heading}>
      <div>
        <h2>{title}</h2>
        <p>{en ? "Application and offer proposal history for this Job." : "Lịch sử hồ sơ ứng viên và đề xuất Offer của Job này."}</p>
      </div>
      <span className={styles.recordCount}>{visibleRecords.length} {en ? "records" : "bản ghi"}</span>
    </header>

    <div className={styles.toolbar}>
      <label className={styles.search}>
        <span className={styles.srOnly}>{en ? "Search candidate or user" : "Tìm ứng viên hoặc người thực hiện"}</span>
        <UserRound size={17} aria-hidden="true"/>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={en ? "Search candidate or user" : "Tìm ứng viên hoặc người thực hiện"}/>
      </label>
      <div className={styles.filters} role="group" aria-label={en ? "Activity type" : "Loại hoạt động"}>
        <button type="button" aria-pressed={filter === "all"} className={filter === "all" ? styles.filterActive : ""} onClick={() => changeFilter("all")}>{en ? "All activity" : "Tất cả hoạt động"}</button>
        <button type="button" aria-pressed={filter === "application"} className={filter === "application" ? styles.filterActive : ""} onClick={() => changeFilter("application")}>{en ? "Applications" : "Hồ sơ ứng viên"}</button>
        {canViewOffers && <button type="button" aria-pressed={filter === "offer"} className={filter === "offer" ? styles.filterActive : ""} onClick={() => changeFilter("offer")}>{en ? "Offer proposals" : "Đề xuất Offer"}</button>}
      </div>
    </div>

    {(applicationsError || offersError) && <div className={styles.error} role="alert">
      {applicationsError && <p>{en ? "Applications:" : "Hồ sơ:"} {applicationsError}</p>}
      {offersError && <p>{en ? "Offer proposals:" : "Đề xuất Offer:"} {offersError}</p>}
    </div>}

    {loading ? <p className={styles.loading} role="status">{en ? "Loading Job activity…" : "Đang tải hoạt động Job…"}</p> : <div className={styles.columns}>
      <section className={styles.recordsPanel} aria-label={en ? "Activity records" : "Bản ghi hoạt động"}>
        <div className={styles.panelHeading}><h3>{en ? "Activity records" : "Bản ghi hoạt động"}</h3><span>{visibleRecords.length}</span></div>
        {historyPending && <p className={styles.subtleLoading} role="status">{en ? "Loading recorded events and actors…" : "Đang tải sự kiện và người thực hiện đã ghi nhận…"}</p>}
        <div className={styles.tableViewport}>
          {visibleRecords.length ? <table className={styles.table}>
            <thead><tr>
              <th><CalendarDays size={14} aria-hidden="true"/>{en ? "Date" : "Ngày"}</th>
              <th>{en ? "Candidate" : "Ứng viên"}</th>
              <th>{en ? "Record type" : "Loại bản ghi"}</th>
              <th>{en ? "Status / version" : "Trạng thái / phiên bản"}</th>
              <th>{en ? "Latest event" : "Hoạt động gần nhất"}</th>
            </tr></thead>
            <tbody>{visibleRecords.map((record) => {
              const active = record.key === selectedKey;
              const candidate = record.type === "application" ? record.application.candidate_name : record.offer.candidate_name;
              const state = record.type === "application" ? record.application.stage : record.offer.status;
              const secondary = record.type === "application" ? record.application.status : `v${record.offer.version}`;
              return <tr key={record.key} className={active ? styles.selectedRow : ""} aria-selected={active}>
                <td><time dateTime={record.date}>{formatDate(record.date, en)}</time></td>
                <td><button type="button" className={styles.candidateButton} aria-label={record.type === "offer" ? `${candidate} · v${record.offer.version}` : candidate} aria-pressed={active} onClick={() => { setSelectedKey(record.key); setOfferDetailError(""); }}>{candidate}</button></td>
                <td><span className={styles.recordType}>{record.type === "application" ? <UserRound size={15} aria-hidden="true"/> : <FileText size={15} aria-hidden="true"/>}{record.type === "application" ? (en ? "Application" : "Hồ sơ") : (en ? "Offer proposal" : "Đề xuất Offer")}</span></td>
                <td><span className={`${styles.badge} ${styles[statusTone(state)]}`}>{normalized(state).replace(/\b\w/g, (letter) => letter.toUpperCase())}</span><small className={styles.version}>{secondary === "ACTIVE" ? (en ? "Active" : "Đang xử lý") : secondary}</small></td>
                <td><span className={styles.latestEvent}>{latestEventLabel(record)}</span><small className={styles.actor}>{eventActor(record)}</small></td>
              </tr>;
            })}</tbody>
          </table> : <div className={styles.emptyState}>
            <strong>{records.length ? (en ? "No matching activity" : "Không tìm thấy hoạt động phù hợp")
              : applicationsError && (!canViewOffers || offersError) ? (en ? "Could not load activity records" : "Không tải được bản ghi hoạt động")
                : (en ? "No activity recorded for this Job" : "Job này chưa có hoạt động được ghi nhận")}</strong>
            <span>{records.length ? (en ? "Try another candidate or user name, or change the activity filter." : "Thử tên ứng viên/người thực hiện khác hoặc đổi bộ lọc hoạt động.")
              : applicationsError && (!canViewOffers || offersError) ? (en ? "Check the error above and try again later." : "Xem lỗi phía trên và thử lại sau.")
                : (en ? "Application and offer proposal history will appear here when records exist." : "Lịch sử hồ sơ và đề xuất Offer sẽ hiển thị ở đây khi có bản ghi.")}</span>
          </div>}
        </div>
        {(hasPrevious || hasNext) && <div className={styles.pager}>
          <span>{en ? `Page ${Math.floor(offset / PAGE_SIZE) + 1}` : `Trang ${Math.floor(offset / PAGE_SIZE) + 1}`}</span>
          <button type="button" disabled={!hasPrevious || loading} onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}>{en ? "Previous" : "Trước"}</button>
          <button type="button" disabled={!hasNext || loading} onClick={() => changePage(offset + PAGE_SIZE)}>{en ? "Next" : "Tiếp"}</button>
        </div>}
      </section>

      <aside className={styles.timelinePanel} aria-label={en ? "Activity timeline" : "Dòng thời gian hoạt động"}>
        <div className={styles.panelHeading}><h3>{en ? "Activity timeline" : "Dòng thời gian hoạt động"}</h3></div>
        {!selectedRecord ? <div className={styles.emptyTimeline}>
          <FileText size={22} aria-hidden="true"/>
          <p>{en ? "Select a record to view its recorded history." : "Chọn một bản ghi để xem lịch sử đã được ghi nhận."}</p>
        </div> : <>
          <div className={styles.recordSummary}>
            <strong>{selectedRecord.type === "application"
              ? selectedRecord.application.candidate_name
              : `${selectedRecord.offer.candidate_name} · ${en ? "Offer proposal" : "Đề xuất Offer"} v${selectedRecord.offer.version}`}</strong>
            <span className={`${styles.badge} ${styles[statusTone(selectedRecord.type === "application" ? selectedRecord.application.stage : selectedRecord.offer.status)]}`}>
              {normalized(selectedRecord.type === "application" ? selectedRecord.application.stage : selectedRecord.offer.status).replace(/\b\w/g, (letter) => letter.toUpperCase())}
            </span>
          </div>
          {selectedRecord.type === "application" ? (() => {
            const detail = applicationDetails[selectedRecord.application.application_id];
            const events = applicationEvents(detail);
            const historyError = applicationHistoryErrors[selectedRecord.application.application_id];
            return historyError ? <p className={styles.error} role="alert">{historyError}</p>
              : !detail ? <p className={styles.loading} role="status">{en ? "Loading application history…" : "Đang tải lịch sử hồ sơ…"}</p>
                : events.length ? <Timeline events={events} en={en}/>
                  : <p className={styles.emptyState}>{en ? "No application events have been recorded for this application." : "Hồ sơ này chưa có sự kiện nào được ghi nhận."}</p>;
          })() : (() => {
            const detail = offerDetails[selectedRecord.offer.id] || selectedRecord.offer;
            const events = offerEvents(detail);
            return offerDetailLoading && !offerDetails[selectedRecord.offer.id] ? <p className={styles.loading} role="status">{en ? "Loading proposal history…" : "Đang tải lịch sử đề xuất…"}</p>
              : offerDetailError ? <p className={styles.error} role="alert">{offerDetailError}</p>
                : events.length ? <Timeline events={events} en={en}/>
                  : <p className={styles.emptyState}>{en ? "No offer proposal events have been recorded for this version." : "Phiên bản đề xuất này chưa có sự kiện nào được ghi nhận."}</p>;
          })()}
        </>}
      </aside>
    </div>}
  </section>;
}

function Timeline({ events, en }: { events: TimelineEvent[]; en: boolean }) {
  return <ol className={styles.timeline}>
    {events.map((event) => <li key={event.key}>
      <span className={styles.timelineMarker} aria-hidden="true"/>
      <div className={styles.eventBody}>
        <strong className={`${styles.badge} ${styles[statusTone(event.label)]}`}>{event.label}</strong>
        {"detail" in event && event.detail && <span className={styles.eventDetail}>{event.detail}</span>}
        <span className={styles.eventActor}>{event.actor || "—"}</span>
        <time dateTime={event.at}>{formatDate(event.at, en)} GMT+7</time>
      </div>
    </li>)}
  </ol>;
}
