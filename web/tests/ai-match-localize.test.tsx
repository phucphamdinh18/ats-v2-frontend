import { describe, expect, it } from "vitest";
import { localizeAiMatch, type AiMatch, type AiMatchDetailsV3 } from "@/lib/ai-match";

const details = { version: 3, level: "PARTIAL", lang: "vi", overview: { current_company: "", current_title: "", total_years: null, relevant_years: null, technical_domain: "", recommended_position: "" },
  categories: [], requirements: [], must_unproven: [], strengths: [], gaps: [], alternatives: [], screening_questions: [], ta_recommendation: "FURTHER_SCREENING", ta_reason: "", english_summary: "" } as AiMatchDetailsV3;
const base: AiMatch = { score: 50, verdict: "PARTIAL", summary: "Ứng viên có kinh nghiệm", strengths: [], gaps: [], provider: "groq", model: "m", cv_hash: "c", jd_hash: "j", created_at: "t", created_by: "u", details };

describe("localizeAiMatch", () => {
  it("keeps the original when the language matches", () => {
    expect(localizeAiMatch(base, "vi")).toEqual({ match: base, needsTranslation: false });
  });
  it("asks for a translation when none is saved", () => {
    expect(localizeAiMatch(base, "en").needsTranslation).toBe(true);
  });
  it("uses the saved translation", () => {
    const tr = { ...details, lang: "en" as const, ta_reason: "Screen further" };
    const m = { ...base, details: { ...details, translations: { en: { summary: "Has experience", strengths: ["A"], gaps: ["B"], details: tr } } } };
    const out = localizeAiMatch(m, "en");
    expect(out.needsTranslation).toBe(false);
    expect(out.match.summary).toBe("Has experience");
    expect(out.match.score).toBe(50);
    expect((out.match.details as AiMatchDetailsV3).ta_reason).toBe("Screen further");
  });
  it("guesses the language of older results", () => {
    const old = { ...base, summary: "The candidate has experience", details: { ...details, lang: undefined } };
    expect(localizeAiMatch(old, "en").needsTranslation).toBe(false);
    expect(localizeAiMatch(old, "vi").needsTranslation).toBe(true);
  });
});
