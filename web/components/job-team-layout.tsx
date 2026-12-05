import { useState, type ReactNode } from "react";
import { BriefcaseBusiness, LockKeyhole, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import type { RecruitingTeamMember } from "@/lib/admin-jobs";
import styles from "./job-team-access.module.css";

export type TeamRole = "INTERVIEWER" | "HIRING_MANAGER" | "TA_RECRUITER";
export type Group = TeamRole | "OFFER_APPROVER";
export type Translate = (vi: string, en: string) => string;

export const groups: Group[] = ["INTERVIEWER", "HIRING_MANAGER", "TA_RECRUITER", "OFFER_APPROVER"];
const icons = { INTERVIEWER: UsersRound, HIRING_MANAGER: BriefcaseBusiness, TA_RECRUITER: UserRound, OFFER_APPROVER: ShieldCheck };

export function groupLabel(group: Group, tr: Translate) {
  return {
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
    case "OFFER_APPROVER": return tr("Người duyệt Offer", "Offer Approver");
    case "INTERVIEWER": return "Interviewer";
    case "HIRING_MANAGER": return "Hiring Manager";
    default: return member.role;
  }
}

export function TeamLayout({ tr, admin = false, members, approvers, toolbar, notice, editor, renderTeam, renderApprovers }: {
  tr: Translate;
  admin?: boolean;
  members?: RecruitingTeamMember[];
  approvers?: RecruitingTeamMember[];
  toolbar?: ReactNode;
  notice?: ReactNode;
  editor?: ReactNode;
  renderTeam: (group: TeamRole) => ReactNode;
  renderApprovers: () => ReactNode;
}) {
  const [selected, setSelected] = useState<Group>("INTERVIEWER");
  const title = tr("Nhóm & Phân quyền", "Team & Access");
  const count = (group: Group) => group === "OFFER_APPROVER" ? approvers?.length : members?.filter(member => member.role === group).length;
  const BadgeIcon = admin ? ShieldCheck : LockKeyhole;
  const metrics = [
    { Icon: UsersRound, label: tr("Thành viên", "Team members"), value: members && new Set(members.map(member => member.user_id)).size },
    ...groups.map(group => ({
      Icon: icons[group],
      label: group === "TA_RECRUITER" ? tr("Vai trò TA", "TA roles")
        : group === "OFFER_APPROVER" ? tr("Người duyệt Offer", "Offer approver") : groupLabel(group, tr),
      value: count(group),
    })),
  ];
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
    <dl className={styles.metrics}>
      {metrics.map(({Icon, label, value}) => <div key={label} className={styles.metric}>
        <Icon size={24} aria-hidden="true"/><dt>{label}</dt><dd>{value ?? "—"}</dd>
      </div>)}
    </dl>
    {editor}
    <div className={styles.layout}>
      <nav className={styles.roleNav} aria-label={admin ? tr("Đội ngũ theo vai trò", "Team by role") : tr("Xem theo vai trò", "View by role")}>
        <h3>{admin ? tr("Đội ngũ theo vai trò", "Team by role") : tr("Xem theo vai trò", "View by role")}</h3>
        {groups.map(group => {
          const Icon = icons[group];
          return <button key={group} type="button" aria-pressed={selected === group} onClick={() => setSelected(group)}>
            <Icon size={19} aria-hidden="true"/><span>{groupLabel(group, tr)}</span><span className={styles.count}>{count(group) ?? "—"}</span>
          </button>;
        })}
      </nav>
      <div className={styles.panels}>
        {selected !== "OFFER_APPROVER" && renderTeam(selected)}
        {(selected === "OFFER_APPROVER" || admin || !!approvers?.length) && renderApprovers()}
      </div>
    </div>
    {admin && <p className={styles.info}>
      {tr("Mỗi Job có tối đa một TA chính. TA chính và TA hỗ trợ có cùng quyền trên Job.",
        "One Primary TA per job. Primary TA and Support TA have the same job access.")}
    </p>}
  </section>;
}

export function TeamPanel<T extends RecruitingTeamMember>({ group, tr, members, headerAction, actions, empty }: {
  group: Group;
  tr: Translate;
  members?: T[];
  headerAction?: ReactNode;
  actions?: (member: T) => ReactNode;
  empty?: ReactNode;
}) {
  const Icon = icons[group];
  const heading = group === "OFFER_APPROVER" ? tr("Người duyệt Offer · DH / CEO", "Offer approvers · DH / CEO") : groupLabel(group, tr);
  return <section className={styles.panel} aria-label={heading}>
    <div className={styles.panelHead}><h3><Icon size={21} aria-hidden="true"/>{heading}</h3>{headerAction}</div>
    {members?.length ? <table className={styles.table}>
      <thead><tr>
        <th scope="col">{tr("Email thành viên", "Team member email")}</th><th scope="col">{tr("Vai trò", "Role")}</th>
        {actions && <th scope="col">{tr("Thao tác", "Action")}</th>}
      </tr></thead>
      <tbody>{members.map(member => {
        const name = member.display_name?.trim();
        const email = member.email?.trim();
        const identity = email || name || tr("Chưa có email", "Email unavailable");
        const words = (name || email || "?").split(/[\s@.]+/);
        const initials = ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toLocaleUpperCase();
        return <tr key={member.user_id + ":" + member.role}>
          <td><span className={styles.person}><span className={styles.avatar} aria-hidden="true">{initials}</span><span className={styles.identity}><strong>{identity}</strong>{email && name && email !== name && <small>{name}</small>}</span></span></td>
          <td><span className={styles.badge}><Icon size={14} aria-hidden="true"/>{roleLabel(member, tr)}</span></td>
          {actions && <td>{actions(member)}</td>}
        </tr>;
      })}</tbody>
    </table> : <div className={styles.empty}>{empty ?? tr("Chưa có thành viên trong nhóm này.", "No members in this role yet.")}</div>}
  </section>;
}
