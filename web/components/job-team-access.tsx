"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { UserPlus, RefreshCw, ChevronDown } from "lucide-react";
import type { Job } from "@/lib/policy";
import { ApiError } from "@/lib/supabase";
import {
  assignJobMember,
  assignJobRecruiter,
  changeJobMemberRole,
  listAdminUserAccess,
  listJobMembers,
  listRecruitingTeam,
  removeJobMember,
  type JobMember,
  type RecruitingTeamMember,
} from "@/lib/admin-jobs";
import { offerWorkflow, type OfferSetup } from "@/lib/offer-approval";
import { useLanguage } from "./language";
import AddJobTeamMemberDialog, { type NewTeamAssignment } from "./add-job-team-member-dialog";
import styles from "./job-team-access.module.css";
import { TeamLayout, TeamPanel, type TeamRole, type Group } from "./job-team-layout";
const names: Record<Group, string> = {
  HIRING_TEAM: "Hiring team",
  TA_RECRUITER: "TA / Recruiter",
  HIRING_MANAGER: "Hiring Manager",
  INTERVIEWER: "Interviewer",
  OFFER_APPROVER: "Department Head / CEO Approver",
};

export function JobTeamDirectory({ jobId, onAccessLost }: { jobId: string; onAccessLost: () => void }) {
  const en = useLanguage().locale === "en";
  const [members, setMembers] = useState<RecruitingTeamMember[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void listRecruitingTeam(jobId).then(({ members }) => {
      if (active) setMembers(members);
    }).catch((cause: unknown) => {
      if (!active) return;
      setMembers(undefined);
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
      setError(cause instanceof Error ? cause.message : en ? "Could not load the team." : "Không tải được đội ngũ.");
    });
    return () => { active = false; };
  }, [jobId, en, onAccessLost, attempt]);

  const tr = (vi: string, english: string) => en ? english : vi;
  const team = members?.filter(member => member.role !== "OFFER_APPROVER");
  const approvers = members?.filter(member => member.role === "OFFER_APPROVER");
  const unavailable = error || tr("Đang tải đội ngũ…", "Loading team…");
  return <TeamLayout tr={tr} members={team} approvers={approvers}
    notice={error && <div role="alert" className={styles.error}>{error}{" "}
      <button type="button" className={styles.button} onClick={() => { setError(""); setAttempt(value => value + 1); }}>
        {tr("Thử lại", "Try again")}
      </button>
    </div>}
    renderTeam={(group, search) => <TeamPanel tr={tr} group={group}
      search={search}
      members={team?.filter(member => group === "HIRING_TEAM"
        ? member.role === "INTERVIEWER" || member.role === "HIRING_MANAGER"
        : member.role === "TA_RECRUITER")}
      empty={!team && <span role={error ? undefined : "status"}>{unavailable}</span>}/>}
    renderApprovers={search => <TeamPanel tr={tr} group="OFFER_APPROVER" members={approvers} search={search}
      empty={!approvers && <span role={error ? undefined : "status"}>{unavailable}</span>}/>}
  />;
}

type Editor = { kind: "approver" } | { kind: "change"; member: JobMember };

type Command =
  | { kind: "change"; member: JobMember; role: TeamRole }
  | { kind: "assign"; email: string; role: Group }
  | { kind: "recruiter"; email: string; assignment: "PRIMARY" | "SUPPORT"; expectedPrimary: string | null; requestId: string }
  | { kind: "remove"; member: JobMember }
  | { kind: "removeApprover"; id: string };
export default function JobTeamAccess({
  job,
  onAccessLost,
}: {
  job: Job;
  onAccessLost: () => void;
}) {
  const { locale } = useLanguage(),
    en = locale === "en";
  const tr = (vi: string, english: string) => (en ? english : vi);
  const [members, setMembers] = useState<JobMember[]>(),
    [approvers, setApprovers] = useState<OfferSetup["approvers"]>([]),
    [email, setEmail] = useState(""),
    [role, setRole] = useState<TeamRole>("TA_RECRUITER"),
    [editor, setEditor] = useState<Editor | null>(null),
    [addOpen, setAddOpen] = useState(false),
    [error, setError] = useState(""),
    [approvalError, setApprovalError] = useState(""),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Command | null>(null),
    [confirm, setConfirm] = useState<JobMember | null>(null);
  useEffect(() => {
    const closeActionDropdowns = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      document
        .querySelectorAll<HTMLDetailsElement>("details." + styles.dropdown + "[open]")
        .forEach((dropdown) => {
          if (!dropdown.contains(event.target as Node)) dropdown.open = false;
        });
    };
    document.addEventListener("pointerdown", closeActionDropdowns);
    return () => document.removeEventListener("pointerdown", closeActionDropdowns);
  }, []);
  const epoch = useRef(0),
    lock = useRef(false),
    read = useRef(0);
  const load = useCallback(async () => {
    const seq = ++read.current;
    setLoading(true);
    setError("");
    setApprovalError("");
    try {
      const [membersResult, approversResult] = await Promise.allSettled([
        listJobMembers(job.id),
        job.status === "DRAFT"
          ? Promise.resolve({ approvers: [] as OfferSetup["approvers"] })
          : offerWorkflow<OfferSetup>({ action: "setup", job_id: job.id }),
      ]);
      if (seq !== read.current) return;
      if (membersResult.status === "fulfilled") {
        setMembers(membersResult.value.members);
      } else {
        setMembers(undefined);
        const e = membersResult.reason;
        setError(e instanceof Error ? e.message : "Không tải được đội ngũ.");
        if (e instanceof ApiError && e.status === 401)
          onAccessLost();
      }
      if (approversResult.status === "fulfilled") {
        const configured = approversResult.value.approvers || [];
        let named = configured;
        if (configured.length) {
          try {
            const { users } = await listAdminUserAccess();
            const accounts = new Map(users.map(user => [user.user_id, user]));
            named = configured.map(approver => {
              const account = accounts.get(approver.id);
              return {
                ...approver,
                display_name: approver.display_name?.trim() || account?.display_name?.trim() || account?.email || null,
                email: account?.email || null,
              };
            });
          } catch (cause) {
            if (seq === read.current && cause instanceof ApiError && cause.status === 401) onAccessLost();
          }
        }
        if (seq === read.current) setApprovers(named);
      } else {
        setApprovers([]);
        const e = approversResult.reason;
        setApprovalError(e instanceof Error ? e.message : "Không tải được approver.");
      }
    } finally {
      if (seq === read.current) setLoading(false);
    }
  }, [job.id, job.status, onAccessLost]);
  useEffect(() => {
    epoch.current++;
    void load();
    return () => {
      epoch.current++;
      read.current++;
    };
  }, [load]);
  const frozen = busy || !!pending;
  const assignable = ["DRAFT", "OPEN", "ON_HOLD"].includes(job.status);
  async function write(command: Command, retrying = false) {
    if (lock.current) return;
    lock.current = true;
    const ticket = epoch.current;
    setPending(command);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (command.kind === "removeApprover")
        await offerWorkflow({
          action: "grant_approver",
          job_id: job.id,
          user_id: command.id,
          enabled: false,
        });
      else if (command.kind === "change")
        await changeJobMemberRole(job.id, command.member, command.role);
      else if (command.kind === "recruiter")
        await assignJobRecruiter({jobId: job.id, ...command});
      else if (command.kind === "assign" && command.role === "OFFER_APPROVER")
        await offerWorkflow({
          action: "grant_approver_email",
          job_id: job.id,
          email: command.email,
          enabled: true,
        });
      else if (command.kind === "assign") {
        const { member } = await assignJobMember(job.id, command.email, command.role);
        if (addOpen && !retrying && member.added === false) {
          throw new ApiError(tr("Tài khoản này đã có trong đội ngũ của Job. Dùng Đổi vai trò để cập nhật.", "This user is already on the job team. Use Change role to update the assignment."), 409);
        }
      }
      else
        await removeJobMember(
          job.id,
          command.member.user_id,
          command.member.role,
        );
      if (ticket !== epoch.current) return;
      setPending(null);
      setConfirm(null);
      setEditor(null);
      setEmail("");
      setMessage(
        tr(
          "Đã cập nhật phân công trên Job này.",
          "Team assignments updated for this Job.",
        ),
      );
      await load();
      if (ticket === epoch.current) setAddOpen(false);
    } catch (e) {
      if (ticket !== epoch.current) return;
      if (e instanceof ApiError && e.status && e.status < 500) setPending(null);
      if (e instanceof ApiError && e.status === 409) {
        setEditor(null);
        setMembers(undefined);
        await load();
      }
      setError(
        e instanceof ApiError && e.message === "APPROVER_ACCOUNT_REQUIRED"
          ? tr("Người duyệt phải có tài khoản Active và được duyệt trong ATS accounts.", "The approver must have an active account approved in ATS accounts.")
          : e instanceof Error
            ? e.message
            : tr(
              "Không cập nhật được phân công.",
              "Could not update assignments.",
            ),
      );
      if (e instanceof ApiError && e.status === 401) {
        setMembers(undefined);
        setApprovers([]);
        onAccessLost();
      } else if (e instanceof ApiError && e.status === 403) {
        setMembers(undefined);
        setApprovers([]);
      }
    } finally {
      lock.current = false;
      if (ticket === epoch.current) setBusy(false);
    }
  }
  const primary = members?.find(m => m.role === "TA_RECRUITER" && m.ta_assignment === "PRIMARY");
  function changeRecruiter(email: string, value: "PRIMARY" | "SUPPORT") {
    if (frozen || loading || !members || !assignable) return;
    if (value === "PRIMARY" && primary && primary.email !== email && !window.confirm(tr(
      `Chuyển TA chính sang ${email}? ${primary.display_name || primary.email} sẽ thành TA hỗ trợ.`,
      `Make ${email} the primary TA? ${primary.display_name || primary.email} will become support TA.`))) return;
    void write({kind: "recruiter", email, assignment: value,
      expectedPrimary: primary?.user_id || null, requestId: crypto.randomUUID()});
  }
  function openEditor(next: Editor) {
    setError("");
    setMessage("");
    setConfirm(null);
    setEmail("");
    setRole(next.kind === "change" && next.member.role === "TA_RECRUITER" ? "INTERVIEWER" : "TA_RECRUITER");
    setEditor(next);
  }
  function assign(e: FormEvent) {
    e.preventDefault();
    if (frozen || loading || !assignable || !editor) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (editor.kind === "change") void write({ kind: "change", member: editor.member, role });
    else if (editor.kind === "approver" && job.status !== "DRAFT") {
      void write({ kind: "assign", email: normalizedEmail, role: "OFFER_APPROVER" });
    }
  }

  function openAddMember() {
    setEditor(null);
    setConfirm(null);
    setError("");
    setMessage("");
    setAddOpen(true);
  }

  function assignNewMember({ email: selectedEmail, role: selectedRole, responsibility }: NewTeamAssignment) {
    if (frozen || loading || !members || !assignable) return;
    if (selectedRole === "OFFER_APPROVER" && (job.status === "DRAFT" || approvalError)) return;
    if (selectedRole === "TA_RECRUITER") {
      if (responsibility === "PRIMARY" && primary) return;
      void write({ kind: "recruiter", email: selectedEmail, assignment: responsibility,
        expectedPrimary: responsibility === "PRIMARY" ? null : primary?.user_id ?? null, requestId: crypto.randomUUID() });
    } else {
      void write({ kind: "assign", email: selectedEmail, role: selectedRole });
    }
  }

  const team = loading ? undefined : members?.map(member => ({ ...member, display_name: member.display_name || member.email }));
  const approvalTeam = loading || approvalError ? undefined : approvers.map(a => ({
    user_id: a.id,
    display_name: a.display_name,
    email: a.email || null,
    role: "OFFER_APPROVER" as const,
  }));

  function memberActions(m: JobMember) {
    return <details className={styles.dropdown} onKeyDown={e => { if (e.key === "Escape") {
      e.currentTarget.open = false;
      e.currentTarget.querySelector("summary")?.focus();
    }}}>
      <summary aria-label={`${tr("Thao tác", "Actions")} ${m.email}`}>
        {tr("Thao tác", "Actions")}<ChevronDown size={14} aria-hidden="true"/>
      </summary>
      <div className={styles.menu}>
        <button type="button" disabled={frozen || !assignable} onClick={e => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          openEditor({ kind: "change", member: m });
        }}>{tr("Đổi vai trò", "Change role")}</button>
        {m.role === "TA_RECRUITER" && m.ta_assignment !== "PRIMARY" && <button type="button" disabled={frozen || !assignable} onClick={e => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          changeRecruiter(m.email, "PRIMARY");
        }}>{tr("Đặt TA chính", "Make primary TA")}</button>}
        {m.role === "TA_RECRUITER" && m.ta_assignment !== "SUPPORT" && <button type="button" disabled={frozen || !assignable} onClick={e => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          changeRecruiter(m.email, "SUPPORT");
        }}>{tr("Đặt TA hỗ trợ", "Make support TA")}</button>}
        <button type="button" className={styles.danger} disabled={frozen} onClick={e => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          setEditor(null);
          setConfirm(m);
        }}>{tr("Thu hồi quyền", "Remove from job")}</button>
      </div>
    </details>;
  }

  const canAddApprover = assignable && job.status !== "DRAFT";
  return <TeamLayout tr={tr} admin members={team} approvers={approvalTeam}
    toolbar={<div className={styles.teamToolbar}>
      <button type="button" className={styles.button} disabled={frozen || loading} onClick={() => void load()}>
        <RefreshCw size={15} aria-hidden="true"/>{tr("Tải lại", "Refresh")}
      </button>
      <button type="button" className={styles.primary} disabled={frozen || loading || !team || !assignable} onClick={openAddMember}>
        <UserPlus size={16} aria-hidden="true"/>{tr("Thêm thành viên", "Add team member")}
      </button>
    </div>}
    notice={<>
      {error && !addOpen && <p className={styles.error} role="alert">{error}</p>}
      {message && <p className={styles.success} role="status">{message}</p>}
      {pending && !busy && !addOpen && <div className={styles.notice}>
        {tr("Chưa xác định kết quả. Chỉ thử lại đúng thao tác này.", "Outcome unknown. Retry the same assignment only.")}{" "}
        <button className={styles.button} type="button" onClick={() => void write(pending, true)}>{tr("Thử lại thao tác", "Retry assignment")}</button>
      </div>}
    </>}
    editor={<>
      {addOpen && <AddJobTeamMemberDialog tr={tr} members={members} approverIds={new Set(approvers.map(a => a.id))}
        canAssignOffer={canAddApprover && !approvalError} busy={busy} error={error}
        retry={pending ? () => void write(pending, true) : undefined}
        onClose={() => { if (!lock.current) setAddOpen(false); }}
        onAssign={assignNewMember} onAccessLost={onAccessLost}/>}
      {editor && <form className={styles.editor} onSubmit={assign}>
        <h3>{editor.kind === "change" ? tr("Đổi vai trò", "Change role")
          : tr("Gán người duyệt Offer", "Assign offer approver")}</h3>
        <fieldset disabled={frozen || loading || !assignable}>
          {editor.kind === "change" ? <p>{editor.member.display_name || editor.member.email}</p>
            : <label>{tr("Email người dùng", "User email")}
              <input autoFocus type="email" required maxLength={254} value={email}
                onChange={e => setEmail(e.target.value)} placeholder="name@company.com" autoComplete="off"/>
            </label>}
          {editor.kind !== "approver" && <label>{tr("Vai trò trên Job", "Role on this Job")}
            <select autoFocus={editor.kind === "change"} value={role} onChange={e => setRole(e.target.value as TeamRole)}>
              {(["TA_RECRUITER", "HIRING_MANAGER", "INTERVIEWER"] as const)
                .filter(value => editor.kind !== "change" || value !== editor.member.role)
                .map(value => <option key={value} value={value}>{names[value]}</option>)}
            </select>
          </label>}
          {editor.kind === "change" && role === "TA_RECRUITER" &&
            <p>{tr("TA mới được gán là TA hỗ trợ.", "A new TA assignment starts as Support TA.")}</p>}
          <div className={styles.formActions}>
            <button type="button" className={styles.button} onClick={() => setEditor(null)}>{tr("Hủy", "Cancel")}</button>
            <button className={styles.primary} type="submit">{editor.kind === "change" ? tr("Lưu thay đổi", "Save changes") : tr("Gán quyền", "Assign member")}</button>
          </div>
        </fieldset>
      </form>}
      {confirm && <div className={styles.editor} role="alertdialog" aria-label={tr("Xác nhận thu hồi quyền", "Confirm access removal")}>
        <p>{tr("Thu hồi", "Remove")} {names[confirm.role as Group]} · {confirm.email}?</p>
        <div className={styles.formActions}>
          <button className={styles.button} type="button" disabled={frozen} onClick={() => setConfirm(null)}>{tr("Hủy", "Cancel")}</button>
          <button className={styles.primary} type="button" disabled={frozen} onClick={() => void write({ kind: "remove", member: confirm })}>
            {tr("Xác nhận thu hồi", "Confirm removal")}
          </button>
        </div>
      </div>}
    </>}
    renderTeam={(group, search) => <TeamPanel tr={tr} group={group} search={search}
      members={team?.filter(member => group === "HIRING_TEAM"
        ? member.role === "INTERVIEWER" || member.role === "HIRING_MANAGER"
        : member.role === "TA_RECRUITER")}
      actions={memberActions}
      empty={loading ? <span role="status">{tr("Đang tải đội ngũ…", "Loading team…")}</span>
        : error ? tr("Chưa tải được đội ngũ.", "Team unavailable.") : undefined}
    />}
    renderApprovers={search => <TeamPanel tr={tr} group="OFFER_APPROVER" members={approvalTeam} search={search}
      headerAction={canAddApprover && <button type="button" className={styles.button} disabled={frozen || loading || !!approvalError}
        onClick={() => openEditor({ kind: "approver" })}>{tr("Quản lý người duyệt", "Manage approvers")}</button>}
      actions={a => <details className={styles.dropdown}>
        <summary aria-label={`${tr("Thao tác", "Actions")} ${a.display_name || tr("Người duyệt Offer", "Offer approver")}`}>
          {tr("Thao tác", "Actions")}<ChevronDown size={14} aria-hidden="true"/>
        </summary>
        <div className={styles.menu}><button type="button" className={styles.danger} disabled={frozen} onClick={e => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          if (window.confirm(tr("Thu hồi quyền duyệt Offer trên Job này?", "Revoke Offer approval access on this Job?"))) {
            void write({ kind: "removeApprover", id: a.user_id });
          }
        }}>{tr("Thu hồi Approver", "Revoke approver")}</button></div>
      </details>}
      empty={job.status === "DRAFT" ? tr("Mở Job trước khi gán người duyệt Offer.", "Open the job to assign offer approvers.")
        : approvalError ? <p role="alert" className={styles.error}>{approvalError}</p>
        : loading ? tr("Đang tải người duyệt…", "Loading approvers…")
        : tr("Chưa có người duyệt Offer.", "No offer approvers assigned.")}
    />}
  />;
}
