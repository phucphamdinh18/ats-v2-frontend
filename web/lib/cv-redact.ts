// Removes personal details from CV text before it is sent to an AI provider.
// Same code runs in the browser and again in the `cv-match` Edge function (keep both in sync).
const PII_LINE = /^\s*(?:address|home address|địa chỉ|dob|date of birth|birthday|ngày sinh|sinh ngày|năm sinh|cmnd|cccd|id card|identity|passport|hộ chiếu|marital|tình trạng hôn nhân|hôn nhân|gender|sex|giới tính|nationality|quốc tịch|religion|tôn giáo|height|weight|chiều cao|cân nặng)(?![\p{L}])/iu;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LINK = /https?:\/\/\S+|www\.\S+|(?<![\p{L}])(?:linkedin|github|facebook|fb|zalo|skype|t\.me)\.(?:com|me)\/\S*/giu;
const PHONE = /(?<![\d])(?:\+?84|0)(?:[\s.()-]?\d){8,10}(?![\d])|\+\d{1,3}(?:[\s.()-]?\d){7,12}(?![\d])/g;
const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function redactCvText(text: string, names: string[] = []) {
  let out = text.replace(EMAIL, "[email]").replace(LINK, "[link]").replace(PHONE, "[phone]")
    .split("\n").filter((line) => !PII_LINE.test(line)).join("\n");
  for (const name of names) {
    const full = name.trim().replace(/\s+/g, " ");
    if (!full) continue;
    out = out.replace(new RegExp(escape(full).replace(/ /g, "\\s+"), "giu"), "[name]");
    // Single name parts: case-sensitive (as written in a CV) so common words such as "an" stay.
    for (const part of full.split(" ").filter((p) => p.length >= 3)) {
      for (const form of new Set([part, part.toLocaleUpperCase("vi")])) {
        out = out.replace(new RegExp(`(?<![\\p{L}])${escape(form)}(?![\\p{L}])`, "gu"), "[name]");
      }
    }
  }
  return out.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
