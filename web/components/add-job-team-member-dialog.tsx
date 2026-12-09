"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Info, Search, X } from "lucide-react";
import { listAdminUserAccess, listPendingATSAccessRequests, type AdminUserAccess, type JobMember } from "@/lib/admin-jobs";
import { ApiError } from "@/lib/supabase";
import type { Group, Translate } from "./job-team-layout";
import styles from "./job-team-access.module.css";

const roles: { value: Group; label: string }[] = [
  { value: "TA_RECRUITER", label: "TA / Recruiter" },
  { value: "INTERVIEWER", label: "Interviewer" },
  { value: "HIRING_MANAGER", label: "Hiring Manager" },
  { value: "OFFER_APPROVER", label: "Offer Approver (DH / CEO)" },
];

export type NewTeamAssignment = {
  email: string;
  role: Group;
  responsibility: "PRIMARY" | "SUPPORT";
};

function searchText(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replaceAll("đ", "d").trim();
}

export default function AddJobTeamMemberDialog({
  tr, members, approverIds, canAssignOffer, busy, retry, error, onClose, onAccessLost, onAssign,
}: {
  tr: Translate;
  members?: JobMember[];
  approverIds: ReadonlySet<string>;
  canAssignOffer: boolean;
  busy: boolean;
  retry?: () => void;
  error: string;
  onClose: () => void;
  onAccessLost: () => void;
  onAssign: (assignment: NewTeamAssignment) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const id = useId();
  const [directory, setDirectory] = useState<{ users: AdminUserAccess[]; pending: ReadonlySet<string> }>();
  const users = directory?.users;
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<AdminUserAccess>();
  const [role, setRole] = useState<Group>("TA_RECRUITER");
  const [responsibility, setResponsibility] = useState<NewTeamAssignment["responsibility"]>("SUPPORT");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    element.showModal();
    searchInput.current?.focus();
    return () => {
      if (element.open) element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([listAdminUserAccess(), listPendingATSAccessRequests()]).then(([{ users: accounts }, requests]) => {
      if (active) setDirectory({ users: accounts, pending: new Set(requests.map(request => request.user_id)) });
    }).catch((cause: unknown) => {
      if (!active) return;
      setLoadFailed(true);
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    });
    return () => { active = false; };
  }, [attempt, onAccessLost]);

  const term = searchText(query);
  const candidates = !selected && term ? users?.filter(user =>
    searchText(user.email).includes(term) || searchText(user.display_name ?? "").includes(term)) : undefined;
  const exact = candidates?.findIndex(user => searchText(user.email) === term) ?? -1;
  const results = candidates && (exact < 0 ? candidates.slice(0, 8)
    : [candidates[exact], ...candidates.filter((_, index) => index !== exact).slice(0, 7)]);
  const duplicate = selected && (role === "OFFER_APPROVER" ? approverIds.has(selected.user_id)
    : members?.some(member => member.user_id === selected.user_id));
  const primary = members?.find(member => member.role === "TA_RECRUITER" && member.ta_assignment === "PRIMARY");
  const roleValid = roles.some(option => option.value === role) && (role !== "OFFER_APPROVER" || canAssignOffer);
  const awaitingApproval = !!selected && directory?.pending.has(selected.user_id);
  const blocked = awaitingApproval
    ? tr("Duyệt tài khoản trong ATS accounts trước khi gán Job.", "Approve this account in ATS accounts before assigning it to a job.")
    : selected && !selected.is_active
      ? tr("Tài khoản này đang bị vô hiệu hóa.", "This account is inactive.")
      : duplicate ? role === "OFFER_APPROVER"
    ? tr("Tài khoản này đã là người duyệt Offer của Job.", "This user is already an offer approver for this job.")
    : tr("Tài khoản này đã có trong đội ngũ của Job. Dùng Đổi vai trò để cập nhật.", "This user is already on the job team. Use Change role to update the assignment.")
    : role === "TA_RECRUITER" && responsibility === "PRIMARY" && primary
      ? tr("Job đã có TA chính. Hãy chọn TA hỗ trợ.", "This job already has a Primary TA. Select Support TA.")
      : !roleValid ? tr("Vai trò này không khả dụng trên Job.", "This role is unavailable for this job.") : "";
  const submitted = Boolean(retry) || busy;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (retry) { retry(); return; }
    if (selected?.is_active && members && !blocked) onAssign({ email: selected.email, role, responsibility });
  }

  function account(user: AdminUserAccess) {
    const label = user.display_name?.trim() || user.email;
    const pending = directory?.pending.has(user.user_id);
    return <>
      <span className={styles.avatar} aria-hidden="true">{label.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}</span>
      <span className={styles.accountName}>
        <strong>{label}</strong>{label !== user.email && <small>{user.email}</small>}
      </span>
      <span className={user.is_active && !pending ? styles.accountActive : styles.accountInactive}>
        {pending ? tr("Chờ duyệt truy cập", "Access approval pending")
          : user.is_active ? tr("Đang hoạt động", "Active") : tr("Vô hiệu hóa", "Inactive")}
      </span>
    </>;
  }

  return <dialog ref={dialog} className={styles.addDialog} aria-labelledby={id + "-title"} aria-describedby={id + "-description"}
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onClose();
    }}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onPointerDown={event => {
      // Click on the backdrop (outside the form box) closes the dialog.
      if (event.target !== event.currentTarget || busy) return;
      const box = event.currentTarget.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) onClose();
    }}>
    <form className={styles.addForm} onSubmit={submit} aria-busy={busy}>
      <header className={styles.addHeader}>
        <div>
          <h2 id={id + "-title"}>{tr("Thêm thành viên", "Add team member")}</h2>
          <p id={id + "-description"}>{tr("Chọn tài khoản ATS và vai trò trên Job này.", "Assign a user to this job and choose their role.")}</p>
        </div>
        <button type="button" className={styles.closeDialog} aria-label={tr("Đóng", "Close")} disabled={busy} onClick={onClose}><X size={20} aria-hidden="true"/></button>
      </header>
      <div className={styles.addFields}>
        <div className={styles.addField}>
          <label htmlFor={id + "-search"}>{tr("Tìm người dùng ATS", "Find ATS user")}</label>
          <div className={styles.userSearch}>
            <Search size={17} aria-hidden="true"/>
            <input id={id + "-search"} ref={searchInput} type="search" autoComplete="off" maxLength={254}
              placeholder={tr("Tìm theo tên hoặc email", "Search by name or email")} disabled={submitted}
              value={query} onChange={event => { setQuery(event.target.value); setSelected(undefined); }}/>
          </div>
          {!users && (loadFailed
            ? <p role="alert">{tr("Không tải được tài khoản ATS.", "Could not load ATS accounts.")}{ " "}
              <button type="button" className={styles.button} onClick={() => { setLoadFailed(false); setAttempt(n => n + 1); }}>
                {tr("Thử lại", "Try again")}
              </button></p>
            : <p role="status">{tr("Đang tải tài khoản ATS…", "Loading ATS accounts…")}</p>)}
          {selected && <div className={styles.selectedAccount}>{account(selected)}</div>}
          {results && (results.length ? <ul className={styles.accountResults} aria-label={tr("Kết quả tìm kiếm", "Search results")}>
            {results.map(user => <li key={user.user_id}>
              <button type="button" className={styles.accountOption} disabled={(!user.is_active && !directory?.pending.has(user.user_id)) || submitted} onClick={() => {
                setSelected(user); setQuery(user.email); searchInput.current?.focus();
              }}>{account(user)}</button>
            </li>)}
          </ul> : <p role="status">{term.includes("@") ? tr("Email này chưa có tài khoản ATS.", "No ATS account found for this email.")
            : tr("Không tìm thấy tài khoản ATS phù hợp.", "No matching ATS accounts.")}</p>)}
        </div>

        <div className={styles.addField}>
          <label htmlFor={id + "-role"}>{tr("Vai trò trên Job", "Role on this job")}</label>
          <select id={id + "-role"} value={role} disabled={submitted} onChange={event => setRole(event.target.value as Group)}>
            {roles.map(option => <option key={option.value} value={option.value} disabled={option.value === "OFFER_APPROVER" && !canAssignOffer}>
              {option.label}
            </option>)}
          </select>
        </div>

        {role === "TA_RECRUITER" && <fieldset className={styles.responsibilities} disabled={submitted} aria-describedby={id + "-primary"}>
          <legend>{tr("Trách nhiệm tuyển dụng", "Recruiting responsibility")}</legend>
          <div>
            <label><input type="radio" name={id + "-responsibility"} checked={responsibility === "PRIMARY"}
              onChange={() => setResponsibility("PRIMARY")}/>{tr("TA chính", "Primary TA")}</label>
            <label><input type="radio" name={id + "-responsibility"} checked={responsibility === "SUPPORT"}
              onChange={() => setResponsibility("SUPPORT")}/>{tr("TA hỗ trợ", "Support TA")}</label>
          </div>
          <p id={id + "-primary"}><Info size={15} aria-hidden="true"/>{tr("Mỗi Job chỉ có tối đa một TA chính.", "Only one Primary TA can be assigned to a job.")}</p>
        </fieldset>}
        {(blocked || error) && <p role="alert" className={styles.error}>{blocked || error}</p>}
        {retry && !busy && <p role="status">{tr("Chưa xác định kết quả. Thử lại sẽ gửi cùng yêu cầu.", "Outcome unknown. Retrying sends the same request.")}</p>}
        {busy && <p role="status">{tr("Đang lưu phân công…", "Saving assignment…")}</p>}
      </div>
      <footer className={styles.addFooter}>
        <button type="button" className={styles.button} disabled={busy} onClick={onClose}>{tr("Hủy", "Cancel")}</button>
        <button type="submit" className={styles.primary} disabled={busy || (!retry && (!selected || !members || !!blocked))}>
          {busy ? tr("Đang lưu…", "Assigning…") : retry ? tr("Thử lại thao tác", "Retry assignment") : tr("Gán quyền", "Assign member")}
        </button>
      </footer>
    </form>
  </dialog>;
}
