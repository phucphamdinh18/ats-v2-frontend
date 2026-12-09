import { driveLinkProblem } from "./cv-autofill";

export type CandidateForm = { fullName: string; email: string; phone: string; currentTitle: string; driveUrl: string; documentName: string; subSource: string };
export type CandidateField = keyof CandidateForm;
export type CandidateFieldErrors = Partial<Record<CandidateField, string>>;
export const CANDIDATE_FIELDS: CandidateField[] = ["fullName", "email", "phone", "currentTitle", "subSource", "driveUrl", "documentName"];
export const blankCandidate: CandidateForm = { fullName: "", email: "", phone: "", currentTitle: "", driveUrl: "", documentName: "", subSource: "" };

export const candidateErrors = {
  vi: { fullName: "Họ và tên ứng viên: chưa nhập.", contact: "Cần nhập Email hoặc Số điện thoại để tránh hồ sơ trùng.", email: "Email ứng viên: sai định dạng (ví dụ ten@gmail.com).", phone: "Số điện thoại: chỉ gồm số, dấu +, khoảng trắng; ít nhất 8 chữ số.", subSource: "Nguồn ứng viên: chưa chọn.", EMPTY: "Link CV Google Drive: chưa nhập.", NOT_URL: "Link CV Google Drive: không phải đường link hợp lệ.", NOT_DRIVE: "Link CV Google Drive: phải là link file trên drive.google.com.", FOLDER: "Link CV Google Drive: đây là link THƯ MỤC. Hãy mở đúng file CV trong Drive, bấm Chia sẻ > Sao chép đường liên kết (dạng /file/d/...).", NO_FILE_ID: "Link CV Google Drive: không tìm thấy mã file. Link đúng có dạng https://drive.google.com/file/d/<mã file>/view", documentName: "Tên tệp CV: chưa nhập.", documentUrl: "Tên tệp CV: hãy nhập tên file (ví dụ Nguyen_Van_A_CV.pdf), không dán link.", sameEmail: "Email ứng viên: trùng với một CV khác trong danh sách này.", samePhone: "Số điện thoại: trùng với một CV khác trong danh sách này.", sameDrive: "Link CV Google Drive: trùng với một CV khác trong danh sách này." },
  en: { fullName: "Full name: required.", contact: "Enter an email or phone number to prevent duplicates.", email: "Email: invalid format (e.g. name@gmail.com).", phone: "Phone number: digits, +, spaces only; at least 8 digits.", subSource: "Candidate source: not chosen.", EMPTY: "Google Drive CV link: required.", NOT_URL: "Google Drive CV link: not a valid link.", NOT_DRIVE: "Google Drive CV link: must be a drive.google.com file link.", FOLDER: "Google Drive CV link: this is a FOLDER link. Open the CV file itself in Drive, click Share > Copy link (it looks like /file/d/...).", NO_FILE_ID: "Google Drive CV link: no file id found. A correct link looks like https://drive.google.com/file/d/<file id>/view", documentName: "CV file name: required.", documentUrl: "CV file name: type the file name (e.g. Nguyen_Van_A_CV.pdf), not a link.", sameEmail: "Email: same as another CV in this list.", samePhone: "Phone number: same as another CV in this list.", sameDrive: "Google Drive CV link: same as another CV in this list." },
};
export type CandidateErrorCopy = typeof candidateErrors.vi;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCandidate(values: CandidateForm, err: CandidateErrorCopy): CandidateFieldErrors {
  const errors: CandidateFieldErrors = {};
  if (!values.fullName.trim()) errors.fullName = err.fullName;
  const email = values.email.trim(), phone = values.phone.trim();
  if (email && !EMAIL.test(email)) errors.email = err.email;
  if (phone && (!/^[0-9+().\s-]{6,40}$/.test(phone) || phone.replace(/\D/g, "").length < 8)) errors.phone = err.phone;
  if (!email && !phone) { errors.email = err.contact; errors.phone = err.contact; }
  if (!values.subSource) errors.subSource = err.subSource;
  const drive = driveLinkProblem(values.driveUrl);
  if (drive.problem) errors.driveUrl = err[drive.problem];
  if (!values.documentName.trim()) errors.documentName = err.documentName;
  else if (/^https?:\/\//i.test(values.documentName.trim())) errors.documentName = err.documentUrl;
  return errors;
}

/** Flags rows that repeat an email, phone or Drive file of an earlier row in the same batch. */
export function batchDuplicateErrors(rows: CandidateForm[], err: CandidateErrorCopy): CandidateFieldErrors[] {
  const seen = { email: new Set<string>(), phone: new Set<string>(), drive: new Set<string>() };
  return rows.map((row) => {
    const errors: CandidateFieldErrors = {};
    const email = row.email.trim().toLowerCase();
    const phone = row.phone.replace(/[^0-9+]/g, "");
    const drive = driveLinkProblem(row.driveUrl).url ?? "";
    if (email && seen.email.has(email)) errors.email = err.sameEmail;
    if (phone && seen.phone.has(phone)) errors.phone = err.samePhone;
    if (drive && seen.drive.has(drive)) errors.driveUrl = err.sameDrive;
    if (email) seen.email.add(email);
    if (phone) seen.phone.add(phone);
    if (drive) seen.drive.add(drive);
    return errors;
  });
}
