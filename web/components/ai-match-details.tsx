"use client";

import type { AiMatchDetails, AiMatchDetailsV3 } from "@/lib/ai-match";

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

// ---- v3: Senior Technical Recruiter rubric (Peter 2026-12-10) ----
export const levelLook = {
  STRONG: { color: "#1d7a3a", vi: "Strong Match · Rất phù hợp", en: "Strong Match" },
  GOOD: { color: "#2f6db3", vi: "Good Match · Phù hợp", en: "Good Match" },
  POTENTIAL: { color: "#00718c", vi: "Potential Match · Có tiềm năng", en: "Potential Match" },
  PARTIAL: { color: "#a36500", vi: "Partial Match · Phù hợp một phần", en: "Partial Match" },
  LOW: { color: "#b3261e", vi: "Low Match · Ít phù hợp", en: "Low Match" },
} as const;
const reqLook = {
  EXCEED: { icon: "▲", color: "#1d7a3a", vi: "Vượt yêu cầu", en: "Exceed" },
  MATCH: { icon: "✓", color: "#1d7a3a", vi: "Đáp ứng", en: "Match" },
  PARTIAL: { icon: "◐", color: "#a36500", vi: "Đáp ứng một phần", en: "Partial Match" },
  CLARIFY: { icon: "?", color: "#5b6b80", vi: "Cần làm rõ", en: "Need to Clarify" },
  GAP: { icon: "✗", color: "#b3261e", vi: "Chưa đáp ứng", en: "Gap" },
} as const;
const gapLook = {
  TECHNICAL: { vi: "Thiếu kỹ thuật", en: "Technical Gap" },
  SENIORITY: { vi: "Chưa đủ cấp độ", en: "Seniority Gap" },
  DOMAIN: { vi: "Khác ngành", en: "Domain Gap" },
  MISSING_EVIDENCE: { vi: "Thiếu bằng chứng", en: "Missing Evidence" },
} as const;
const taLook = {
  STRONG_HM_REVIEW: { color: "#1d7a3a", bg: "#e7f4ea", en: "Strongly Recommended for HM Review", vi: "Rất nên gửi Hiring Manager xem" },
  FURTHER_SCREENING: { color: "#2f6db3", bg: "#e8f0fa", en: "Recommended for Further Screening", vi: "Nên sàng lọc thêm (gọi điện)" },
  ALTERNATIVE_POSITION: { color: "#00718c", bg: "#e3f3f6", en: "Consider for Alternative Position", vi: "Cân nhắc cho vị trí khác" },
  LOWER_LEVEL: { color: "#a36500", bg: "#fdf3e1", en: "Consider for Lower Level", vi: "Cân nhắc ở cấp thấp hơn" },
  INSUFFICIENT_EVIDENCE: { color: "#5b6b80", bg: "#f2f4f7", en: "Insufficient Evidence – Further Clarification Required", vi: "Chưa đủ thông tin, cần làm rõ thêm" },
} as const;

export function AiMatchDetailsV3View({ details: d, en, candidateName }: { details: AiMatchDetailsV3; en: boolean; candidateName?: string }) {
  const t = (vi: string, eng: string) => (en ? eng : vi);
  const h4 = { margin: "16px 0 6px", fontSize: 14 } as const;
  const muted = { color: "#5b6b80", fontSize: 12 } as const;
  const cell = { padding: "6px 8px", borderTop: "1px solid #eef2f6", verticalAlign: "top", fontSize: 12.5, textAlign: "left" } as const;
  const th = { ...cell, borderTop: 0, background: "#f5f7fa", fontWeight: 700, fontSize: 12 } as const;
  const ta = taLook[d.ta_recommendation] ?? taLook.FURTHER_SCREENING;
  const yrs = (n: number | null) => (n === null ? t("Cần làm rõ", "Need to clarify") : t(`${n} năm`, `${n} years`));
  const ov = d.overview;
  const overview: [string, string][] = [
    [t("Ứng viên", "Candidate"), candidateName || "—"],
    [t("Công ty hiện tại", "Current company"), ov.current_company || "—"],
    [t("Chức danh hiện tại", "Current job title"), ov.current_title || "—"],
    [t("Tổng số năm kinh nghiệm", "Total years of experience"), yrs(ov.total_years)],
    [t("Số năm kinh nghiệm liên quan", "Relevant years of experience"), yrs(ov.relevant_years)],
    [t("Cấp bậc", "Seniority"), ov.seniority || "—"],
    [t("Lĩnh vực kỹ thuật", "Technical domain"), ov.technical_domain || "—"],
    [t("Vị trí đề xuất", "Recommended position"), ov.recommended_position || "—"],
  ];
  return <div>
    <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 6, background: ta.bg, color: ta.color }}>
      <strong>{ta.en}</strong>{!en && <span> · {ta.vi}</span>}
      {d.ta_reason && <p style={{ margin: "3px 0 0", color: "#1f2a37" }}>{d.ta_reason}</p>}
      <p style={{ ...muted, margin: "3px 0 0" }}>{t("Quyết định tuyển dụng cuối cùng thuộc về Hiring Manager.", "The final hiring decision belongs to the Hiring Manager.")}</p>
    </div>
    {d.must_unproven.length > 0 && <div role="note" style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "#fbe9e7", color: "#8c1d18" }}>
      <strong>{t("Yêu cầu bắt buộc CV chưa chứng minh", "Must-haves the CV does not prove")}</strong>
      <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13 }}>{d.must_unproven.map((m) => <li key={m}>{m}</li>)}</ul>
    </div>}

    <h4 style={h4}>A. {t("Tổng quan ứng viên", "Candidate overview")}</h4>
    <dl style={{ display: "grid", gridTemplateColumns: "minmax(120px, 40%) 1fr", gap: "4px 10px", margin: 0, fontSize: 13 }}>
      {overview.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt style={{ color: "#5b6b80" }}>{k}</dt><dd style={{ margin: 0, fontWeight: 600 }}>{v}</dd></div>)}
    </dl>

    <h4 style={h4}>B. {t("Bảng chấm điểm", "Matching score breakdown")}</h4>
    <div style={{ overflowX: "auto", border: "1px solid #e1e7ef", borderRadius: 6 }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>{t("Tiêu chí", "Criteria")}</th><th style={{ ...th, textAlign: "right" }}>{t("Tối đa", "Max")}</th><th style={{ ...th, textAlign: "right" }}>{t("Đạt", "Score")}</th><th style={th}>{t("Bằng chứng & lý do", "Evidence & reason")}</th></tr></thead>
        <tbody>{d.categories.map((c) => <tr key={c.key}>
          <td style={{ ...cell, fontWeight: 600 }}>{c.label}</td><td style={{ ...cell, textAlign: "right" }}>{c.max}</td>
          <td style={{ ...cell, textAlign: "right", fontWeight: 700, color: barColor(c.score) }}>{c.points}</td><td style={cell}>{c.note}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p style={{ ...muted, margin: "4px 0 0" }}>{t("Điểm dựa trên bằng chứng trong CV, không phải xác suất được tuyển hay qua phỏng vấn kỹ thuật.", "Evidence-based fit from the CV, not the chance of being hired or passing a technical interview.")}</p>

    {d.requirements.length > 0 && <>
      <h4 style={h4}>C. {t("Đối chiếu JD và CV", "JD vs. CV matching")}</h4>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, border: "1px solid #e1e7ef", borderRadius: 6 }} aria-label={t("Yêu cầu của JD", "JD requirements")}>
        {d.requirements.map((r, i) => { const s = reqLook[r.status] ?? reqLook.CLARIFY; return <li key={`${i}-${r.requirement}`} style={{ padding: "7px 9px", borderTop: i ? "1px solid #eef2f6" : 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
            <span aria-hidden="true" style={{ color: s.color, fontWeight: 800, width: 14, flex: "0 0 auto" }}>{s.icon}</span>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{r.requirement}</span>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 9, background: r.priority === "MUST" ? "#eef2ff" : "#f2f4f7", color: r.priority === "MUST" ? "#2f3f9e" : "#5b6b80", flex: "0 0 auto" }}>{r.priority === "MUST" ? "Must-have" : "Nice-to-have"}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: s.color, flex: "0 0 auto" }}>{s.en}</span>
          </div>
          {r.candidate && <p style={{ margin: "2px 0 0 22px", fontSize: 12, color: "#1f2a37" }}><span style={muted}>{t("Kinh nghiệm ứng viên:", "Candidate experience:")}</span> {r.candidate}</p>}
          {r.evidence && <p style={{ margin: "2px 0 0 22px", fontSize: 12, color: "#3d4b5c" }}><span style={muted}>{t("Bằng chứng trong CV:", "Evidence from CV:")}</span> {r.evidence}</p>}
        </li>; })}
      </ul>
    </>}

    {d.strengths.length > 0 && <>
      <h4 style={h4}>D. {t("Điểm mạnh chính", "Key strengths")}</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{d.strengths.map((x) => <li key={x.point}><strong>{x.point}</strong>{x.why && <span style={{ color: "#3d4b5c" }}> {x.why}</span>}</li>)}</ul>
    </>}
    {d.gaps.length > 0 && <>
      <h4 style={h4}>E. {t("Điểm thiếu & rủi ro", "Key gaps & risks")}</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{d.gaps.map((x) => <li key={x.point}><span style={{ fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 9, background: "#fdf3e1", color: "#8a5300" }}>{gapLook[x.type].en}</span> {x.point}</li>)}</ul>
    </>}
    {d.alternatives.length > 0 && <>
      <h4 style={h4}>F. {t("Vị trí khác có thể phù hợp", "Alternative position matching")}</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{d.alternatives.map((x) => <li key={x.position}><strong>{x.position}</strong>{x.score !== null && <> · {x.score}%</>}{x.reason && <span style={{ color: "#3d4b5c" }}>. {x.reason}</span>}</li>)}</ul>
    </>}
    {d.screening_questions.length > 0 && <>
      <h4 style={h4}>G. {t("Câu hỏi sàng lọc", "Screening questions")}</h4>
      <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{d.screening_questions.map((q) => <li key={q.question}>{q.question}{q.purpose && <div style={muted}>{t("Mục đích:", "Purpose:")} {q.purpose}</div>}</li>)}</ol>
    </>}
    {d.english_summary && <>
      <h4 style={h4}>I. English candidate summary</h4>
      <p style={{ margin: 0, fontSize: 13, background: "#f5f7fa", padding: "8px 10px", borderRadius: 6 }}>{d.english_summary}</p>
      <button type="button" style={{ marginTop: 6, border: "1px solid #c8d2de", background: "#fff", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}
        onClick={() => { void navigator.clipboard?.writeText(d.english_summary); }}>{t("Sao chép đoạn tiếng Anh", "Copy summary")}</button>
    </>}
  </div>;
}
