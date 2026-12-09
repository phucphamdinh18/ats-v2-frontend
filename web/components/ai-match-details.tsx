"use client";

import type { AiMatchDetails } from "@/lib/ai-match";

const statusLook = {
  MET: { icon: "✓", color: "#1d7a3a", vi: "Đáp ứng", en: "Met" },
  PARTIAL: { icon: "◐", color: "#a36500", vi: "Một phần", en: "Partial" },
  MISSING: { icon: "✗", color: "#b3261e", vi: "Thiếu", en: "Missing" },
  UNCLEAR: { icon: "?", color: "#5b6b80", vi: "Chưa rõ", en: "Unclear" },
} as const;
const recLook = {
  INTERVIEW: { color: "#1d7a3a", bg: "#e7f4ea", vi: "Nên mời phỏng vấn", en: "Recommend interview" },
  CONSIDER: { color: "#a36500", bg: "#fdf3e1", vi: "Cân nhắc: gọi sàng lọc để làm rõ", en: "Consider: screening call first" },
  NOT_RECOMMENDED: { color: "#b3261e", bg: "#fbe9e7", vi: "Chưa phù hợp", en: "Not recommended" },
} as const;
const barColor = (score: number) => (score >= 85 ? "#1d7a3a" : score >= 70 ? "#2f6db3" : score >= 50 ? "#a36500" : "#b3261e");

export function AiRecommendation({ details, en }: { details: AiMatchDetails; en: boolean }) {
  const look = recLook[details.recommendation] ?? recLook.CONSIDER;
  return <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 6, background: look.bg, color: look.color }}>
    <strong>{en ? look.en : look.vi}</strong>
    {details.recommendation_reason && <span style={{ color: "#1f2a37" }}>. {details.recommendation_reason}</span>}
  </div>;
}

export default function AiMatchDetailsView({ details, en }: { details: AiMatchDetails; en: boolean }) {
  const t = (vi: string, eng: string) => (en ? eng : vi);
  const must = details.requirements.filter((r) => r.priority === "MUST");
  const mustMet = must.filter((r) => r.status === "MET").length;
  const h4 = { margin: "14px 0 6px", fontSize: 14 } as const;
  const muted = { color: "#5b6b80", fontSize: 12 } as const;

  return <div>
    <h4 style={h4}>{t("Điểm % được tính thế nào", "How the % is calculated")}</h4>
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }} aria-label={t("Điểm theo tiêu chí", "Scores by criterion")}>
      {details.categories.map((c) => <li key={c.key}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
          <span><strong>{c.label}</strong> <span style={muted}>({t("trọng số", "weight")} {c.weight}%)</span></span>
          <strong style={{ color: barColor(c.score) }}>{c.score}</strong>
        </div>
        <div aria-hidden="true" style={{ height: 6, background: "#e8edf3", borderRadius: 3, marginTop: 3 }}><div style={{ width: `${c.score}%`, height: "100%", background: barColor(c.score), borderRadius: 3 }} /></div>
        {c.note && <p style={{ margin: "3px 0 0", fontSize: 12, color: "#3d4b5c" }}>{c.note}</p>}
      </li>)}
    </ul>
    <p style={{ ...muted, margin: "6px 0 0" }}>{t("% = trung bình có trọng số của 5 tiêu chí. Nếu thiếu một yêu cầu bắt buộc của JD thì tối đa 69%.", "% = weighted average of the 5 criteria. A missing must-have JD requirement caps it at 69%.")}{details.relevant_years !== null && <> {t(`Kinh nghiệm liên quan: khoảng ${details.relevant_years} năm.`, `Relevant experience: about ${details.relevant_years} years.`)}</>}</p>
    {details.capped && <p style={{ margin: "4px 0 0", color: "#b3261e", fontSize: 12, fontWeight: 600 }}>{t(`Điểm bị giới hạn ở 69% vì thiếu ${details.must_missing} yêu cầu bắt buộc.`, `Capped at 69% because ${details.must_missing} must-have requirement(s) are missing.`)}</p>}

    {details.requirements.length > 0 && <>
      <h4 style={h4}>{t("Đối chiếu từng yêu cầu của JD", "JD requirements checked one by one")}{must.length > 0 && <span style={{ ...muted, fontWeight: 400 }}> · {t(`bắt buộc đáp ứng ${mustMet}/${must.length}`, `must-haves met ${mustMet}/${must.length}`)}</span>}</h4>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, border: "1px solid #e1e7ef", borderRadius: 6 }} aria-label={t("Yêu cầu của JD", "JD requirements")}>
        {details.requirements.map((r, i) => { const s = statusLook[r.status]; return <li key={`${i}-${r.requirement}`} style={{ padding: "7px 9px", borderTop: i ? "1px solid #eef2f6" : 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
            <span title={en ? s.en : s.vi} aria-label={en ? s.en : s.vi} style={{ color: s.color, fontWeight: 800, width: 14, flex: "0 0 auto" }}>{s.icon}</span>
            <span style={{ flex: 1, fontSize: 13 }}>{r.requirement}</span>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 9, background: r.priority === "MUST" ? "#eef2ff" : "#f2f4f7", color: r.priority === "MUST" ? "#2f3f9e" : "#5b6b80", flex: "0 0 auto" }}>{r.priority === "MUST" ? t("Bắt buộc", "Must") : t("Ưu tiên", "Nice")}</span>
          </div>
          {r.evidence && <p style={{ margin: "2px 0 0 22px", fontSize: 12, color: "#3d4b5c" }}><span style={{ color: s.color, fontWeight: 600 }}>{en ? s.en : s.vi}:</span> {r.evidence}</p>}
        </li>; })}
      </ul>
    </>}

    {details.interview_questions.length > 0 && <>
      <h4 style={h4}>{t("Câu hỏi gợi ý khi phỏng vấn", "Suggested interview questions")}</h4>
      <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{details.interview_questions.map((q) => <li key={q}>{q}</li>)}</ol>
    </>}
    {details.verify.length > 0 && <>
      <h4 style={h4}>{t("Cần kiểm tra thêm", "Worth double-checking")}</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{details.verify.map((v) => <li key={v}>{v}</li>)}</ul>
    </>}
  </div>;
}
