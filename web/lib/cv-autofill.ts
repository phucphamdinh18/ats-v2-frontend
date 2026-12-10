// Reads a CV PDF inside the browser and guesses candidate fields.
// Privacy rule (Peter, 2026-12-09): the file never leaves the user's computer,
// nothing is uploaded and no AI is used. Only the guessed text fields are kept.

export type CvGuess = {
  fullName?: string;
  email?: string;
  phone?: string;
  currentTitle?: string;
  documentName: string;
  /** Raw CV text (first pages), kept in memory only so ATS can run the AI assessment
   *  right after the candidate is added. It is redacted before it is sent. */
  cvText?: string;
};

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PAGES = 3;

export class CvReadError extends Error {
  constructor(public code: "NOT_PDF" | "TOO_LARGE" | "NO_TEXT" | "UNREADABLE") { super(code); }
}

/** Extracts text lines from the first pages of a PDF, in reading order. */
export async function extractPdfLines(file: File, maxPages = MAX_PAGES): Promise<string[]> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) throw new CvReadError("NOT_PDF");
  if (file.size > MAX_PDF_BYTES) throw new CvReadError("TOO_LARGE");
  let pdfjs: typeof import("pdfjs-dist");
  try {
    pdfjs = await import("pdfjs-dist");
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    }
  } catch { throw new CvReadError("UNREADABLE"); }
  const lines: string[] = [];
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({ data, enableXfa: false });
    const pdf = await task.promise;
    try {
      for (let pageNo = 1; pageNo <= Math.min(pdf.numPages, maxPages); pageNo += 1) {
        const page = await pdf.getPage(pageNo);
        const content = await page.getTextContent();
        let current = "";
        let lastY: number | null = null;
        for (const item of content.items) {
          if (!("str" in item)) continue;
          const y = Math.round(item.transform[5]);
          if (lastY !== null && Math.abs(y - lastY) > 2 && current.trim()) { lines.push(current); current = ""; }
          current += item.str;
          if (item.hasEOL) { if (current.trim()) lines.push(current); current = ""; }
          lastY = y;
        }
        if (current.trim()) lines.push(current);
      }
    } finally { void task.destroy(); }
  } catch { throw new CvReadError("UNREADABLE"); }
  const clean = lines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!clean.join("").replace(/\s/g, "").length) throw new CvReadError("NO_TEXT");
  return clean;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
// Vietnamese mobiles (+84 / 84 / 0 then 9 digits) and generic international numbers.
const PHONE = /(?:\+?84|0)[\s.-]?\(?\d{2,3}\)?(?:[\s.-]?\d){6,8}|\+\d{1,3}(?:[\s.-]?\d){7,12}/;
const LETTER = "A-Za-zÀ-ỹĐđ";
const NAME_WORD = new RegExp(`^[${LETTER}][${LETTER}'’.-]*$`);
const NOT_NAME = /\b(curriculum|vitae|resume|résumé|cv|profile|hồ sơ|email|e-mail|phone|mobile|tel|address|địa chỉ|điện thoại|summary|objective|mục tiêu|experience|kinh nghiệm|education|học vấn|skills?|kỹ năng|contact|liên hệ|linkedin|city|street|district|quận|phường|thành phố|vietnam|việt nam|github|date of birth|ngày sinh|nationality|gender|giới tính|references?)\b/i;
const NAME_LABEL = /^(?:full\s*name|name|họ\s*(?:và)?\s*tên|tên)\s*[:：-]\s*(.+)$/i;
const TITLE_LABEL = /^(?:current\s*(?:position|title|role)|position|title|job\s*title|desired\s*position|vị\s*trí(?:\s*ứng\s*tuyển)?|chức\s*(?:danh|vụ)|công\s*việc\s*hiện\s*tại)\s*[:：-]\s*(.+)$/i;
const TITLE_WORDS = /\b(engineer|developer|programmer|manager|specialist|analyst|tester|qa|qc|designer|consultant|architect|lead|leader|intern|executive|officer|administrator|admin|accountant|coordinator|director|head|scientist|technician|assistant|recruiter|representative|associate|supervisor|expert|owner|scrum master|devops|kỹ sư|chuyên viên|nhân viên|trưởng|quản lý|kế toán|lập trình viên|thực tập sinh|giám đốc|trợ lý)\b/i;

function titleCase(value: string) {
  return value.toLocaleLowerCase("vi").replace(/(^|\s|-)(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase("vi"));
}

function looksLikeName(line: string) {
  if (line.length < 4 || line.length > 60 || NOT_NAME.test(line) || /\d|@|https?:|www\./i.test(line)) return false;
  if (TITLE_WORDS.test(line)) return false;
  const words = line.split(" ");
  return words.length >= 2 && words.length <= 6 && words.every((word) => NAME_WORD.test(word));
}

function cleanTitle(value: string) {
  return value.replace(/^[\s•·|:-]+|[\s•·|:-]+$/g, "").slice(0, 160);
}

/** Turns "Nguyen_Van_A-CV (1).pdf" into a fallback name guess: "Nguyen Van A". */
function nameFromFileName(fileName: string) {
  const base = fileName.replace(/\.pdf$/i, "").replace(/\(\d+\)/g, "").replace(/[_.]+/g, " ")
    .replace(/\b(cv|resume|curriculum vitae|hồ sơ|profile|final|update[d]?|new|eng?|vn|vi)\b/gi, " ")
    .replace(/[-–]+/g, " ").replace(/\s+/g, " ").trim();
  return looksLikeName(base) ? titleCase(base) : undefined;
}

export function guessCandidateFields(lines: string[], fileName: string): CvGuess {
  const text = lines.join("\n");
  const guess: CvGuess = { documentName: fileName.slice(0, 255) };
  const email = text.match(EMAIL)?.[0];
  if (email) guess.email = email.replace(/[.,;]+$/, "").toLowerCase();
  for (const line of lines) {
    const match = line.replace(EMAIL, " ").match(PHONE)?.[0];
    if (match && match.replace(/\D/g, "").length >= 9 && match.replace(/\D/g, "").length <= 15) { guess.phone = match.trim(); break; }
  }
  let nameIndex = -1;
  for (const [index, line] of lines.entries()) {
    const labelled = line.match(NAME_LABEL)?.[1]?.trim();
    if (labelled && looksLikeName(labelled)) { guess.fullName = labelled; nameIndex = index; break; }
  }
  if (!guess.fullName) {
    // The name is nearly always one of the first lines of a CV.
    const top = lines.slice(0, 12);
    const index = top.findIndex(looksLikeName);
    if (index >= 0) { guess.fullName = top[index]; nameIndex = index; }
  }
  if (!guess.fullName) guess.fullName = nameFromFileName(fileName);
  if (guess.fullName && guess.fullName === guess.fullName.toLocaleUpperCase("vi")) guess.fullName = titleCase(guess.fullName);
  for (const line of lines) {
    const labelled = line.match(TITLE_LABEL)?.[1];
    if (labelled && labelled.trim().length >= 2) { guess.currentTitle = cleanTitle(labelled); break; }
  }
  if (!guess.currentTitle) {
    // Headline under the name, e.g. "Senior Embedded Software Engineer".
    const from = nameIndex >= 0 ? nameIndex + 1 : 0;
    const near = lines.slice(from, from + 4).find((line) => line.length <= 80 && TITLE_WORDS.test(line) && !EMAIL.test(line) && !PHONE.test(line) && !NOT_NAME.test(line));
    if (near) guess.currentTitle = cleanTitle(near);
  }
  return guess;
}

export async function readCvPdf(file: File): Promise<CvGuess> {
  const lines = await extractPdfLines(file, 6);
  return { ...guessCandidateFields(lines, file.name), cvText: lines.join("\n") };
}

/** Accepts Google Drive / Docs file links and returns the canonical Drive file link. */
export function driveLinkProblem(value: string): { url?: string; problem?: "EMPTY" | "NOT_URL" | "NOT_DRIVE" | "FOLDER" | "NO_FILE_ID" } {
  const raw = value.trim();
  if (!raw) return { problem: "EMPTY" };
  let url: URL;
  try { url = new URL(raw); } catch { return { problem: "NOT_URL" }; }
  if (url.protocol !== "https:" || !/^(drive|docs)\.google\.com$/.test(url.hostname)) return { problem: "NOT_DRIVE" };
  if (/\/folders\//.test(url.pathname)) return { problem: "FOLDER" };
  const id = url.pathname.match(/\/d\/([A-Za-z0-9_-]{10,200})(?:\/|$)/)?.[1] || url.searchParams.get("id");
  if (!id || !/^[A-Za-z0-9_-]{10,200}$/.test(id)) return { problem: "NO_FILE_ID" };
  return { url: `https://drive.google.com/file/d/${id}/view` };
}
