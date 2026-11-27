// Regression guard for ext/onboarding/page.html.
//
// These assertions pin invariants that are already true on HEAD and that the
// upcoming redesign must preserve: language/viewport metadata, no remote
// assets, no inline event handlers, no HTML-injection sinks, the full set of
// form field names, level/file kind values, the CSRF placeholder and API URLs,
// live-region roles, the initially hidden result section, and at least one
// <label>. If any of these disappear the test fails on purpose.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("./page.html", import.meta.url), "utf8");

const FIELD_NAMES = [
  "full_name",
  "email",
  "phone",
  "city",
  "country",
  "linkedin",
  "github",
  "years_of_experience",
  "roles",
  "keywords",
  "excluded",
  "cities",
  "remote",
  "salary",
  "about",
  "cv_text",
];

const LEVELS = ["intern", "junior", "mid", "senior"];
const FILE_KINDS = ["cv", "linkedin", "diplomas", "references", "latex"];
const API_URLS = ["/api/upload", "/api/setup", "/api/scan"];

test("declares Polish language and a responsive viewport", () => {
  assert.match(html, /<html[^>]+lang=["']pl["']/i);
  assert.match(html, /<meta[^>]+name=["']viewport["']/i);
});

test("references no external or remote assets", () => {
  assert.doesNotMatch(html, /<\w+[^>]+(src|href)=["']?(https?:)?\/\//i);
  assert.doesNotMatch(html, /url\(\s*["']?(https?:)?\/\//i);
});

test("uses no inline event handlers", () => {
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});

test("uses no HTML injection sinks", () => {
  assert.doesNotMatch(html, /innerHTML|insertAdjacentHTML|document\.write|eval\(/);
});

test("keeps every expected form field name", () => {
  for (const name of FIELD_NAMES) {
    assert.match(html, new RegExp(`name=["']${name}["']`), `missing field name: ${name}`);
  }
});

test("keeps all seniority levels and file kinds", () => {
  for (const level of LEVELS) {
    assert.match(html, new RegExp(`value=["']${level}["']`), `missing level: ${level}`);
  }
  for (const kind of FILE_KINDS) {
    assert.match(html, new RegExp(`data-kind=["']${kind}["']`), `missing file kind: ${kind}`);
  }
});

test("keeps the CSRF placeholder and API URLs", () => {
  assert.ok(html.includes("__CSRF_TOKEN__"), "missing __CSRF_TOKEN__ placeholder");
  for (const url of API_URLS) {
    assert.ok(html.includes(url), `missing API URL: ${url}`);
  }
});

test("keeps aria-live status regions", () => {
  assert.match(html, /role=["']alert["']/);
  assert.match(html, /role=["']status["']/);
});

test("result section stays hidden by default", () => {
  assert.match(html, /id=["']result["'][^>]*\bhidden\b/);
});

test("has at least one label", () => {
  assert.match(html, /<label\b/i);
});
