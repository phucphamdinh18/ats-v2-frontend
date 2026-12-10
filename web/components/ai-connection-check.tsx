"use client";

import { useState } from "react";
import { testAiProviders, type AiProviderTest } from "@/lib/ai-match";

const NAMES: Record<string, string> = { groq: "Groq", gemini: "Google Gemini", openrouter: "OpenRouter" };

/** Admin tool: checks which free AI providers/models answer right now. Sends no candidate data. */
export default function AiConnectionCheck({ en }: { en: boolean }) {
  const t = (vi: string, e: string) => (en ? e : vi);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AiProviderTest | null>(null);
  async function run() {
    setBusy(true); setError(""); setResult(null);
    try { setResult(await testAiProviders()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t("Chưa kiểm tra được.", "Could not run the check.")); }
    finally { setBusy(false); }
  }
  const label = (status: string, http: number | null) => status === "ok" ? t("Hoạt động", "Working")
    : status === "quota" ? t("Hết lượt (tạm thời)", "Quota used up (for now)")
    : status === "skipped" ? t("Chưa có key", "No key")
    : http === 404 ? t("Model không còn", "Model not available")
    : http === 401 || http === 403 ? t("Key sai hoặc chưa được phép", "Key invalid or not allowed")
    : t(`Lỗi${http ? ` (${http})` : ""}`, `Error${http ? ` (${http})` : ""}`);
  const color = (status: string) => status === "ok" ? "#206a36" : status === "quota" ? "#a36500" : "#922139";
  return <details style={{ marginTop: 10, fontSize: 13 }}>
    <summary style={{ cursor: "pointer", color: "#526277" }}>{t("Kiểm tra kết nối AI (Admin)", "Check AI connection (Admin)")}</summary>
    <p style={{ margin: "6px 0" }}>
      <button type="button" onClick={() => void run()} disabled={busy}>{busy ? t("Đang kiểm tra…", "Checking…") : t("Kiểm tra ngay", "Check now")}</button>
      <span style={{ marginLeft: 8, color: "#526277" }}>{t("Gửi một câu thử rất ngắn, không gửi dữ liệu ứng viên.", "Sends a tiny test prompt, no candidate data.")}</span>
    </p>
    {error && <p role="alert" style={{ color: "#922139", margin: "4px 0" }}>{error}</p>}
    {result && <table style={{ borderCollapse: "collapse", width: "100%" }}>
      <thead><tr><th style={{ textAlign: "left", padding: "3px 6px" }}>{t("Nhà cung cấp", "Provider")}</th><th style={{ textAlign: "left", padding: "3px 6px" }}>Model</th><th style={{ textAlign: "left", padding: "3px 6px" }}>{t("Kết quả", "Result")}</th></tr></thead>
      <tbody>
        {Object.entries(result.keys).filter(([, has]) => !has).map(([provider]) => <tr key={provider}><td style={{ padding: "3px 6px" }}>{NAMES[provider] ?? provider}</td><td style={{ padding: "3px 6px" }}>—</td><td style={{ padding: "3px 6px", color: "#922139" }}>{t("Chưa có API key", "No API key")}</td></tr>)}
        {result.results.map((r) => <tr key={`${r.provider}:${r.model}`} style={{ borderTop: "1px solid #eef2f6" }}>
          <td style={{ padding: "3px 6px" }}>{NAMES[r.provider] ?? r.provider}</td>
          <td style={{ padding: "3px 6px", fontFamily: "monospace" }}>{r.model}</td>
          <td style={{ padding: "3px 6px", color: color(r.status), fontWeight: 600 }}>{label(r.status, r.http)}</td>
        </tr>)}
      </tbody>
    </table>}
  </details>;
}
