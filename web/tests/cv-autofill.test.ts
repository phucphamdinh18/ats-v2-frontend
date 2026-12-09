import { test } from "node:test";
import assert from "node:assert/strict";
import { driveLinkProblem, guessCandidateFields } from "../lib/cv-autofill";

test("guesses name, email, phone and title from a typical CV header", () => {
  const lines = ["HOÀNG MAI TRANG", "Senior Embedded Software Engineer", "Email: trang.hm@example.com | Phone: +84 39 938 1841", "Ho Chi Minh City", "SUMMARY", "Five years of experience"];
  const guess = guessCandidateFields(lines, "Hoang_Mai_Trang_CV.pdf");
  assert.equal(guess.fullName, "Hoàng Mai Trang");
  assert.equal(guess.email, "trang.hm@example.com");
  assert.equal(guess.phone, "+84 39 938 1841");
  assert.equal(guess.currentTitle, "Senior Embedded Software Engineer");
  assert.equal(guess.documentName, "Hoang_Mai_Trang_CV.pdf");
});

test("uses labelled fields in Vietnamese CVs", () => {
  const lines = ["CURRICULUM VITAE", "Họ và tên: Nguyễn Văn An", "Vị trí ứng tuyển: Chuyên viên tuyển dụng", "Điện thoại: 0909.123.456", "an.nguyen@gmail.com"];
  const guess = guessCandidateFields(lines, "cv.pdf");
  assert.equal(guess.fullName, "Nguyễn Văn An");
  assert.equal(guess.currentTitle, "Chuyên viên tuyển dụng");
  assert.equal(guess.phone, "0909.123.456");
  assert.equal(guess.email, "an.nguyen@gmail.com");
});

test("falls back to the file name for the candidate name", () => {
  const guess = guessCandidateFields(["Profile", "Experience"], "Le_Thi_Bich_CV (1).pdf");
  assert.equal(guess.fullName, "Le Thi Bich");
  assert.equal(guess.email, undefined);
});

test("Drive link checks name the problem", () => {
  assert.equal(driveLinkProblem("https://drive.google.com/drive/folders/1HP6cVTx9ncvneK1f1H2o1rhmIpCkPFGy").problem, "FOLDER");
  assert.equal(driveLinkProblem("").problem, "EMPTY");
  assert.equal(driveLinkProblem("abc").problem, "NOT_URL");
  assert.equal(driveLinkProblem("https://dropbox.com/x").problem, "NOT_DRIVE");
  assert.equal(driveLinkProblem("https://drive.google.com/file/d/1MrJqmEnHb3KJXzqRPNXbb1_JLY4ZJufe/view?usp=drive_link").url, "https://drive.google.com/file/d/1MrJqmEnHb3KJXzqRPNXbb1_JLY4ZJufe/view");
  assert.equal(driveLinkProblem("https://drive.google.com/open?id=1MrJqmEnHb3KJXzqRPNXbb1_JLY4ZJufe").url, "https://drive.google.com/file/d/1MrJqmEnHb3KJXzqRPNXbb1_JLY4ZJufe/view");
});
