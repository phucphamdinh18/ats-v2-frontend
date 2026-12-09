import { test } from "node:test";
import assert from "node:assert/strict";
import { redactCvText } from "../lib/cv-redact";

test("removes contact details, links, personal lines and the candidate name", () => {
  const cv = [
    "HOÀNG MAI TRANG", "Embedded Software Engineer",
    "Email: trang.hm@example.com | Phone: +84 39 938 1841 | 0909.123.456",
    "linkedin.com/in/trang-hm  https://github.com/trang",
    "Địa chỉ: 12 Lê Lợi, Quận 1", "Date of birth: 01/02/1995", "Giới tính: Nữ",
    "Experience", "2018 - 2022: Bosch, C++ AUTOSAR, an embedded team of 10", "Trang worked with Mai on CAN bus",
  ].join("\n");
  const out = redactCvText(cv, ["Hoàng Mai Trang"]);
  for (const leaked of ["trang.hm", "938 1841", "0909", "linkedin.com", "github.com", "Lê Lợi", "1995", "Nữ", "Trang", "TRANG", "Mai", "HOÀNG"]) {
    assert.ok(!out.includes(leaked), `leaked: ${leaked}\n${out}`);
  }
  assert.ok(out.includes("2018 - 2022"), "keeps experience years");
  assert.ok(out.includes("an embedded team"), "keeps common words");
  assert.ok(out.includes("C++ AUTOSAR"));
});
