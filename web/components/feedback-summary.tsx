"use client";

import DOMPurify from "dompurify";
import { useMemo } from "react";
import styles from "./interview-feedback.module.css";

export const FEEDBACK_SUMMARY_LIMIT = 4000;
const formatPrefix = "ats-feedback-html:v1\n";
const alignments = ["left", "center", "right"];

export function feedbackLink(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function cleanSummaryHtml(value: string) {
  const clean = DOMPurify.sanitize(value, {
    ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "ul", "ol", "li", "a", "table", "thead", "tbody", "tr", "th", "td"],
    ALLOWED_ATTR: ["href", "style", "start", "colspan", "rowspan"],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  clean.querySelectorAll<HTMLElement>("[style]").forEach((element) => {
    const align = element.style.textAlign;
    element.removeAttribute("style");
    if (element.tagName === "P" && alignments.includes(align)) element.style.textAlign = align;
  });
  clean.querySelectorAll("[start], [colspan], [rowspan]").forEach((element) => {
    for (const attribute of ["start", "colspan", "rowspan"]) {
      const value = element.getAttribute(attribute);
      const acceptedTag = attribute === "start" ? element.tagName === "OL" : element.matches("td, th");
      if (value !== null && (!acceptedTag || !/^[1-9][0-9]{0,2}$/.test(value) || value === "1")) element.removeAttribute(attribute);
    }
  });
  clean.querySelectorAll("a").forEach((element) => {
    const url = feedbackLink(element.getAttribute("href") || "");
    if (!url) {
      element.replaceWith(...element.childNodes);
      return;
    }
    element.setAttribute("href", url);
    element.setAttribute("target", "_blank");
    element.setAttribute("rel", "noopener noreferrer");
  });
  const container = document.createElement("div");
  container.appendChild(clean);
  return container.innerHTML;
}

export function encodeFeedbackSummary(text: string, html?: string) {
  if (!text.trim() && !html?.includes("<table")) return "";
  if (!html && text.trim().startsWith(formatPrefix)) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text.trim();
    return formatPrefix + paragraph.outerHTML;
  }
  return html ? formatPrefix + cleanSummaryHtml(html) : text.trim();
}

export function feedbackSummaryEditorContent(value: string) {
  if (typeof document === "undefined") return "";
  if (value.startsWith(formatPrefix)) return cleanSummaryHtml(value.slice(formatPrefix.length));
  const container = document.createElement("div");
  for (const line of value.split(/\r?\n/)) {
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    container.appendChild(paragraph);
  }
  return container.innerHTML;
}

export function feedbackSummaryExcerpt(value: string, maxLength = 180) {
  let text = value;
  if (value.startsWith(formatPrefix)) {
    if (typeof document === "undefined") return "";
    const container = document.createElement("div");
    container.innerHTML = cleanSummaryHtml(value.slice(formatPrefix.length));
    container.querySelectorAll("p, li, br, td, th, tr").forEach((block) => block.after(" "));
    text = container.textContent || "";
  }
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength).trimEnd() + "…";
}

export default function FeedbackSummary({ value }: { value: string }) {
  const formatted = value.startsWith(formatPrefix);
  const html = useMemo(() => formatted && typeof window !== "undefined"
    ? cleanSummaryHtml(value.slice(formatPrefix.length))
    : null, [formatted, value]);
  if (formatted) return <div className={styles.content} dangerouslySetInnerHTML={{ __html: html || "" }}/>;
  return <div className={styles.plainSummary}>{value}</div>;
}
