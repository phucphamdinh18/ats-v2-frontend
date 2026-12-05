import { useState, type ReactNode } from "react";
import { BriefcaseBusiness, LockKeyhole, Search, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import type { RecruitingTeamMember } from "@/lib/admin-jobs";
import styles from "./job-team-access.module.css";

export type TeamRole = "INTERVIEWER" | "HIRING_MANAGER" | "TA_RECRUITER";
export type Group = TeamRole | "OFFER_APPROVER" | "HIRING_TEAM";
export type Translate = (vi: string, en: string) => string;

export const groups: Group[] = ["HIRING_TEAM", "TA_RECRUITER", "OFFER_APPROVER"];
const icons = { HIRING_TEAM: UsersRound, INTERVIEWER: UsersRound, HIRING_MANAGER: BriefcaseBusiness, TA_RECRUITER: UserRound, OFFER_APPROVER: ShieldCheck };

export function groupLabel(group: Group, tr: Translate) {
  return {
    HIRING_TEAM: tr("Hiring team", "Hiring team"),
    INTERVIEWER: tr("Người phỏng vấn", "Interviewers"),
    HIRING_MANAGER: "Hiring Manager",
    TA_RECRUITER: tr("Đội ngũ TA", "TA team"),
    OFFER_APPROVER: tr("Người duyệt Offer", "Offer approvers"),
  }[group];
}

export function roleLabel(member: Pick<RecruitingTeamMember, "role" | "ta_assignment">, tr: Translate) {
  switch (member.role) {
    case "TA_RECRUITER":
      if (member.ta_assignment === "PRIMARY") return tr("TA chính", "Primary TA");
      if (member.ta_assignment === "SUPPORT") return tr("TA hỗ trợ", "Support TA");
      return tr("TA · Chưa phân loại", "TA · Not classified");
    case "OFFER_APPROVER": return tr("Offer Approver", "Offer Approver");
    case "INTERVIEWER": return "Interviewer";
    case "HIRING_MANAGER": return "Hiring Manager";
    default: return member.role;
  }
}

function initials(name: string) {
  if (name.includes("@")) return name.split("@", 1)[0].slice(0, 2).toLocaleUpperCase();
  const parts = name.trim().split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toLocaleUpperCase();
}

export function TeamLayout({ tr, admin = false, members, approvers, toolbar, notice, editor, renderTeam, renderApprovers }: {
  tr: Translate;
  admin?: boolean;
  members?: RecruitingTeamMember[];
  approvers?: RecruitingTeamMember[];
  toolbar?: ReactNode;
  notice?: ReactNode;
  editor?: ReactNode;
  renderTeam: (group: "HIRING_TEAM" | "TA_RECRUITER", search: string) => ReactNode;
  renderApprovers: (search: string) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  const title = tr("Team & Access", "Team & Access");
  const teamCount = members ? new Set(members.map(member => member.user_id)).size : undefined;
  const BadgeIcon = admin ? ShieldCheck : LockKeyhole;
  return <section className={styles.root} aria-label={title}>
    <header className={styles.header}>
      <div>
        <div className={styles.title}><h2>{title}</h2><span className={styles.mode}><BadgeIcon size={16} aria-hidden="true"/>
          {admin ? tr("Admin · Toàn quyền quản lý", "Admin · Full management") : tr("Chỉ xem", "Read-only")}
        </span></div>
        <p>{admin ? tr("Quản lý người được phân công vào Job này", "Manage people assigned to this job")
          : tr("Những người được phân công vào Job này", "People assigned to this job")}</p>
      </div>
      {toolbar}
    </header>
    {notice}
    <div className={styles.directoryToolbar}>
      <p className={styles.teamSummary}>
        <strong>{teamCount ?? "—"}</strong> {tr("thành viên trong team", "team members")}
        <span aria-hidden="true">·</span>
        <strong>{approvers?.length ?? "—"}</strong> {tr("Offer approver", "Offer approvers")}
      </p>
      <label className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <span className={styles.visuallyHidden}>{tr("Tìm thành viên", "Search team members")}</span>
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder={tr("Tìm thành viên", "Search team members")} />
      </label>
    </div>
    {editor}
    <div className={styles.teamSections}>
      {renderTeam("HIRING_TEAM", search)}
      {renderTeam("TA_RECRUITER", search)}
      {renderApprovers(search)}
    </div>
  </section>;
}

export function TeamPanel<T extends RecruitingTeamMember>({ group, tr, members, headerAction, actions, empty, search = "" }: {
  group: Group;
  tr: Translate;
  members?: T[];
  headerAction?: ReactNode;
  actions?: (member: T) => ReactNode;
  empty?: ReactNode;
  search?: string;
}) {
  const Icon = icons[group];
  const heading = group === "OFFER_APPROVER" ? tr("Offer approvers · DH / CEO", "Offer approvers · DH / CEO") : groupLabel(group, tr);
  const query = search.trim().toLocaleLowerCase();
  const filtered = members?.filter(member => [member.display_name, member.email, roleLabel(member, tr)]
    .some(value => value?.toLocaleLowerCase().includes(query)));
  return <section className={styles.groupSection} aria-label={heading}>
    <div className={styles.groupHeading}><h3><Icon size={20} aria-hidden="true"/>{heading}</h3>{headerAction}</div>
    {filtered?.length ? <div className={styles.memberGrid}>
      {filtered.map(member => {
        const name = member.display_name?.trim();
        const email = member.email?.trim();
        const primary = name || email || tr("Chưa có thông tin thành viên", "Member information unavailable");
        return <article className={styles.memberCard} key={member.user_id + ":" + member.role}>
          <span className={styles.avatar} aria-hidden="true">{initials(name || email || "?")}</span>
          <div className={styles.memberInfo}>
            <strong className={styles.memberName}>{primary}</strong>
            {email && name && email !== name && <span className={styles.memberEmail}>{email}</span>}
            {!email && <span className={styles.memberEmail}>{tr("Email không khả dụng", "Email unavailable")}</span>}
            <span className={styles.badge}>{roleLabel(member, tr)}</span>
          </div>
          {actions && <div className={styles.cardActions}>{actions(member)}</div>}
        </article>;
      })}
    </div> : <div className={styles.groupEmpty}>
      {query && members?.length ? tr("Không tìm thấy thành viên phù hợp.", "No matching team members.") : empty ?? tr("Chưa có thành viên trong nhóm này.", "No members assigned to this group yet.")}
    </div>}
  </section>;
}
