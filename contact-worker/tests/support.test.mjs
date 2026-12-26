// POST /support: the iPhone app's in-app support form
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorker } from "../src/index.js";
import { MAX_BODY_BYTES, SUPPORT_LIMITS, handleSupport } from "../src/support.js";
import { API, JPEG, PNG, SITE, env, fakes, limiter } from "./fakes.mjs";

const valid = {
  kind: "bug",
  message: "Heart rate stops updating after ten minutes in sidecar mode.",
  email: "ann@example.com",
  app: "1.0 (42)",
  device: "iPhone16,2",
  os: "iOS 26.1",
  locale: "en_GB",
};

const APP_HEADERS = { "Content-Type": "application/json", "X-Walker-App": "ios", "CF-Connecting-IP": "203.0.113.9" };

function request(body = valid, headers = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  const all = { ...APP_HEADERS, ...headers };
  for (const [k, v] of Object.entries(all)) if (v == null) delete all[k];
  return new Request(`${API}/support`, { method: "POST", body: payload, headers: all });
}

async function send(body, headers, options, extraEnv = {}) {
  const f = fakes(options);
  const res = await handleSupport(request(body, headers), { ...env, ...extraEnv }, f.fetcher);
  return { res, json: await res.json(), ...f };
}

test("emails the message with its details, Reply-To the sender", async () => {
  const { res, json, emails, calls } = await send(valid);
  assert.equal(res.status, 200);
  assert.deepEqual(json, { ok: true });
  assert.equal(calls.length, 1, "no Turnstile call");
  const [email] = emails();
  assert.deepEqual(email.to, ["walker-apple@wwarby.com"]);
  assert.equal(email.reply_to, "ann@example.com");
  assert.equal(email.subject, "[Walker app] Bug: Heart rate stops updating after ten minutes in sidecar mode.");
  for (const line of ["Email: ann@example.com", "About: Bug", "App: 1.0 (42)", "Device: iPhone16,2", "OS: iOS 26.1", "Locale: en_GB", "Screenshot: none"]) {
    assert.ok(email.text.includes(line), line);
  }
  assert.deepEqual(email.attachments, []);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
});

test("cuts the subject at 60 characters of the message", async () => {
  const message = "x".repeat(59) + " and then much more text that will not fit in the subject";
  const { emails } = await send({ ...valid, kind: "idea", message });
  assert.equal(emails()[0].subject, `[Walker app] Idea: ${"x".repeat(59)}…`);
});

test("email and metadata are optional; without an email there is no Reply-To", async () => {
  const { res, emails } = await send({ kind: "question", message: "How?" });
  assert.equal(res.status, 200);
  const [email] = emails();
  assert.equal(email.reply_to, undefined);
  assert.equal(email.subject, "[Walker app] Question: How?");
  assert.match(email.text, /Email: not given, so no reply is possible/);
  assert.match(email.text, /App: unknown/);
});

test("attaches a PNG or JPEG screenshot", async () => {
  for (const [bytes, filename] of [[PNG, "screenshot.png"], [JPEG, "screenshot.jpg"]]) {
    const screenshot = bytes.toString("base64");
    const { res, emails } = await send({ ...valid, screenshot });
    assert.equal(res.status, 200);
    assert.deepEqual(emails()[0].attachments, [{ filename, content: screenshot }]);
    assert.match(emails()[0].text, new RegExp(`Screenshot: ${filename}`));
  }
});

test("accepts a screenshot of exactly 5 MB and refuses a bigger one", async () => {
  const exact = Buffer.alloc(SUPPORT_LIMITS.screenshotBytes);
  PNG.copy(exact);
  let { res } = await send({ ...valid, screenshot: exact.toString("base64") });
  assert.equal(res.status, 200);
  const over = Buffer.alloc(SUPPORT_LIMITS.screenshotBytes + 3);
  PNG.copy(over);
  ({ res } = await send({ ...valid, screenshot: over.toString("base64") }));
  assert.equal(res.status, 413);
});

test("refuses a screenshot that isn't base64 PNG or JPEG", async () => {
  const cases = [
    Buffer.from("GIF89a....").toString("base64"),
    Buffer.from("<svg></svg>").toString("base64"),
    "not base64!",
    `data:image/png;base64,${PNG.toString("base64")}`,
    PNG.toString("base64").slice(0, -1),
    42,
    { data: "x" },
  ];
  for (const screenshot of cases) {
    const { res, json, emails } = await send({ ...valid, screenshot });
    assert.equal(res.status, 400, String(screenshot).slice(0, 40));
    assert.equal(json.error, "invalid");
    assert.equal(emails().length, 0);
  }
});

test("refuses missing or bad fields", async () => {
  const cases = [
    {},
    { ...valid, kind: undefined },
    { ...valid, kind: "rant" },
    { ...valid, kind: "constructor" },
    { ...valid, kind: ["bug"] },
    { ...valid, message: undefined },
    { ...valid, message: "hi" },
    { ...valid, message: "   a  " },
    { ...valid, message: "x".repeat(SUPPORT_LIMITS.message + 1) },
    { ...valid, message: 12345 },
    { ...valid, email: "nope" },
    { ...valid, email: "a@b" },
    { ...valid, email: `${"a".repeat(250)}@example.com` },
    { ...valid, email: 7 },
    { ...valid, app: "x".repeat(SUPPORT_LIMITS.app + 1) },
    { ...valid, device: "x".repeat(SUPPORT_LIMITS.device + 1) },
    { ...valid, os: "x".repeat(SUPPORT_LIMITS.os + 1) },
    { ...valid, locale: "x".repeat(SUPPORT_LIMITS.locale + 1) },
    { ...valid, os: { name: "iOS" } },
    { ...valid, locale: 1 },
  ];
  for (const body of cases) {
    const { res, json, emails } = await send(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 100));
    assert.equal(json.error, "invalid");
    assert.equal(emails().length, 0);
  }
});

test("accepts a message of exactly the minimum and maximum length", async () => {
  for (const message of ["abc", "x".repeat(SUPPORT_LIMITS.message)]) {
    const { res } = await send({ ...valid, message });
    assert.equal(res.status, 200, String(message.length));
  }
});

test("refuses bodies that aren't a JSON object", async () => {
  for (const body of ["not json", "[]", "null", '"text"', "42"]) {
    const { res, json } = await send(body);
    assert.equal(res.status, 400, body);
    assert.equal(json.error, "invalid");
  }
});

test("refuses anything but application/json", async () => {
  for (const type of ["text/plain", "multipart/form-data; boundary=x", "application/x-www-form-urlencoded", null]) {
    const { res } = await send(valid, { "Content-Type": type });
    assert.equal(res.status, 415, String(type));
  }
  const { res } = await send(valid, { "Content-Type": "application/json; charset=utf-8" });
  assert.equal(res.status, 200);
});

test("refuses an oversized body, whether or not Content-Length says so", async () => {
  let { res } = await send(valid, { "Content-Length": String(MAX_BODY_BYTES + 1) });
  assert.equal(res.status, 413);
  // A streamed body with no Content-Length is cut off once it passes the cap
  const big = JSON.stringify({ ...valid, padding: "x".repeat(MAX_BODY_BYTES) });
  const stream = new ReadableStream({
    start(controller) {
      const bytes = new TextEncoder().encode(big);
      for (let i = 0; i < bytes.length; i += 65536) controller.enqueue(bytes.subarray(i, i + 65536));
      controller.close();
    },
  });
  const req = new Request(`${API}/support`, { method: "POST", body: stream, duplex: "half", headers: APP_HEADERS });
  res = await handleSupport(req, env, fakes().fetcher);
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, "too_big");
});

test("refuses requests from browsers: any Origin header, even the site's own", async () => {
  for (const origin of [SITE, "https://evil.example", "null"]) {
    const { res, json, emails } = await send(valid, { Origin: origin });
    assert.equal(res.status, 403, origin);
    assert.equal(json.error, "forbidden");
    assert.equal(emails().length, 0);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
  }
});

test("requires the X-Walker-App: ios header", async () => {
  for (const value of [null, "", "android", "IOS", "ios, android"]) {
    const { res, json } = await send(valid, { "X-Walker-App": value });
    assert.equal(res.status, 403, String(value));
    assert.equal(json.error, "forbidden");
  }
});

test("allows 5 messages a minute per IP address, shared with the web form", async () => {
  const LIMITER = limiter(5);
  const { fetcher, emails } = fakes();
  for (let i = 0; i < 5; i++) assert.equal((await handleSupport(request(), { ...env, LIMITER }, fetcher)).status, 200);
  const res = await handleSupport(request(), { ...env, LIMITER }, fetcher);
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, "rate");
  assert.equal(emails().length, 5);
  assert.deepEqual(new Set(LIMITER.keys), new Set(["203.0.113.9"]));
});

test("reports a Resend failure", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const { res, json } = await send(valid, {}, { resendOk: false });
    assert.equal(res.status, 502);
    assert.equal(json.error, "failed");
  } finally {
    console.error = original;
  }
});

test("routes POST /support with no CORS, and refuses other methods", async () => {
  const worker = createWorker(fakes().fetcher);
  const ok = await worker.fetch(request(), env);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), null);
  const pre = await worker.fetch(new Request(`${API}/support`, { method: "OPTIONS", headers: { Origin: SITE } }), env);
  assert.equal(pre.status, 405);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await worker.fetch(new Request(`${API}/support`), env)).status, 405);
  const fromSite = await worker.fetch(request(valid, { Origin: SITE }), env);
  assert.equal(fromSite.status, 403);
});
