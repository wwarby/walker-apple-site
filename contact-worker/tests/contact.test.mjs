// POST /contact: the website's contact form
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorker } from "../src/index.js";
import { handleContact, LIMITS } from "../src/contact.js";
import { API, SITE, env, fakes, limiter } from "./fakes.mjs";

function request(fields = {}, files = [], headers = {}) {
  const form = new FormData();
  const all = {
    name: "Ann Walker",
    email: "ann@example.com",
    kind: "bug",
    device: "Apple Watch Series 10, iPhone 16",
    message: "The map\r\nfroze",
    "cf-turnstile-response": "tok",
    page: `${SITE}/support/`,
    ...fields,
  };
  for (const [k, v] of Object.entries(all)) if (v != null) form.append(k, v);
  for (const f of files) form.append("attachment", f);
  return new Request(`${API}/contact`, { method: "POST", body: form, headers: { Origin: SITE, "CF-Connecting-IP": "203.0.113.7", ...headers } });
}

test("sends the message with attachments to Resend", async () => {
  const { calls, fetcher, emails } = fakes();
  const png = new File([new Uint8Array([137, 80, 78, 71])], "screen shot.png", { type: "image/png" });
  const res = await handleContact(request({}, [png]), env, fetcher);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(calls[0].init.body.get("secret"), "secret");
  assert.equal(calls[0].init.body.get("remoteip"), "203.0.113.7");
  const [email] = emails();
  assert.deepEqual(email.to, ["walker-apple@wwarby.com"]);
  assert.equal(email.from, "Walker website <walker-apple-site@wwarby.com>");
  assert.equal(email.reply_to, "ann@example.com");
  assert.equal(email.subject, "[Walker website] Bug: The map froze");
  assert.match(email.text, /The map\nfroze/);
  assert.match(email.text, /From: Ann Walker/);
  assert.match(email.text, /Device: Apple Watch Series 10, iPhone 16/);
  assert.match(email.text, /Page: https:\/\/walker-apple\.wwarby\.com\/support\//);
  assert.deepEqual(email.attachments, [{ filename: "screen shot.png", content: "iVBORw==" }]);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), SITE);
});

test("name, email and device are optional; without an email there is no Reply-To", async () => {
  const { emails, fetcher } = fakes();
  const res = await handleContact(request({ name: null, email: "", device: null, kind: "idea" }), env, fetcher);
  assert.equal(res.status, 200);
  const [email] = emails();
  assert.equal(email.reply_to, undefined);
  assert.equal(email.subject, "[Walker website] Idea: The map froze");
  assert.match(email.text, /From: not given/);
  assert.match(email.text, /Email: not given, so no reply is possible/);
  assert.match(email.text, /Device: not given/);
  assert.deepEqual(email.attachments, []);
});

test("cuts long subjects at 60 characters of the message, on one line", async () => {
  const { emails, fetcher } = fakes();
  const message = `Question\nabout ${"walking ".repeat(20)}`;
  await handleContact(request({ kind: "question", message }), env, fetcher);
  const { subject } = emails()[0];
  assert.ok(subject.startsWith("[Walker website] Question: Question about walking"));
  assert.ok(subject.endsWith("…"));
  assert.ok(!subject.includes("\n"));
  assert.ok(subject.length <= "[Walker website] Question: ".length + 61);
});

test("escapes HTML in the email", async () => {
  const { emails, fetcher } = fakes();
  await handleContact(request({ name: "<b>x</b>", device: "<i>", message: "<script>alert(1)</script>" }), env, fetcher);
  const { html } = emails()[0];
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<b>x</b>"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("refuses a missing, failed or foreign Turnstile token", async () => {
  for (const [options, fields] of [[{ captcha: false }, {}], [{ hostname: "evil.example" }, {}], [{}, { "cf-turnstile-response": "" }]]) {
    const { emails, fetcher } = fakes(options);
    const res = await handleContact(request(fields), env, fetcher);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, "captcha");
    assert.equal(emails().length, 0);
  }
});

test("refuses missing or bad fields", async () => {
  const cases = [
    { message: "  " },
    { message: "x".repeat(LIMITS.message + 1) },
    { email: "nope" },
    { email: `${"a".repeat(250)}@example.com` },
    { kind: "" },
    { kind: "rant" },
    { kind: "__proto__" },
    { name: "x".repeat(LIMITS.name + 1) },
    { device: "x".repeat(LIMITS.device + 1) },
  ];
  for (const fields of cases) {
    const { emails, fetcher } = fakes();
    const res = await handleContact(request(fields), env, fetcher);
    assert.equal(res.status, 400, JSON.stringify(fields).slice(0, 80));
    assert.equal((await res.json()).error, "invalid");
    assert.equal(emails().length, 0);
  }
});

test("refuses a body that isn't form data", async () => {
  const res = await handleContact(new Request(`${API}/contact`, { method: "POST", body: "{}", headers: { Origin: SITE, "Content-Type": "application/json" } }), env, fakes().fetcher);
  assert.equal(res.status, 400);
});

test("accepts up to 5 attachments and refuses too many, too big or unexpected files", async () => {
  const small = (_, i) => new File(["a"], `log-${i}.txt`);
  let res = await handleContact(request({}, Array.from({ length: LIMITS.files }, small)), env, fakes().fetcher);
  assert.equal(res.status, 200);
  res = await handleContact(request({}, Array.from({ length: LIMITS.files + 1 }, small)), env, fakes().fetcher);
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, "too_big");
  res = await handleContact(request({}, [new File([new Uint8Array(LIMITS.totalBytes + 1)], "big.png")]), env, fakes().fetcher);
  assert.equal(res.status, 413);
  for (const name of ["setup.exe", "noextension", "page.html"]) {
    res = await handleContact(request({}, [new File(["MZ"], name)]), env, fakes().fetcher);
    assert.equal(res.status, 400, name);
  }
});

test("refuses a body whose declared length is far too big before reading it", async () => {
  const req = request();
  const big = new Request(req, { headers: { Origin: SITE, "Content-Length": String(LIMITS.totalBytes + 2 * 1024 * 1024) } });
  const res = await handleContact(big, env, fakes().fetcher);
  assert.equal(res.status, 413);
});

test("cleans attachment file names", async () => {
  const { emails, fetcher } = fakes();
  await handleContact(request({}, [new File(["x"], "a/b\\c:d.gpx")]), env, fetcher);
  assert.equal(emails()[0].attachments[0].filename, "a_b_c_d.gpx");
});

test("quietly drops honeypot submissions", async () => {
  const { calls, fetcher } = fakes();
  const res = await handleContact(request({ website: "http://spam" }), env, fetcher);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test("reports a Resend failure", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const res = await handleContact(request(), env, fakes({ resendOk: false }).fetcher);
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, "failed");
  } finally {
    console.error = original;
  }
});

test("allows 5 messages a minute per IP address", async () => {
  const LIMITER = limiter(5);
  const { fetcher, emails } = fakes();
  for (let i = 0; i < 5; i++) assert.equal((await handleContact(request(), { ...env, LIMITER }, fetcher)).status, 200);
  const res = await handleContact(request(), { ...env, LIMITER }, fetcher);
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, "rate");
  assert.equal(emails().length, 5);
  assert.deepEqual(new Set(LIMITER.keys), new Set(["203.0.113.7"]));
  // Another address still gets through
  assert.equal((await handleContact(request({}, [], { "CF-Connecting-IP": "198.51.100.2" }), { ...env, LIMITER }, fetcher)).status, 200);
});

test("only answers POST /contact from the site, with CORS for the site only", async () => {
  const worker = createWorker(fakes().fetcher);
  assert.equal((await worker.fetch(new Request(`${API}/`), env)).status, 404);
  assert.equal((await worker.fetch(new Request(`${API}/event`, { method: "POST" }), env)).status, 404);

  const pre = await worker.fetch(new Request(`${API}/contact`, { method: "OPTIONS", headers: { Origin: SITE } }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.equal(pre.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");

  const foreignPre = await worker.fetch(new Request(`${API}/contact`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } }), env);
  assert.equal(foreignPre.headers.get("Access-Control-Allow-Origin"), null);

  assert.equal((await worker.fetch(new Request(`${API}/contact`, { headers: { Origin: SITE } }), env)).status, 405);

  const other = await worker.fetch(new Request(`${API}/contact`, { method: "POST", headers: { Origin: "https://evil.example" }, body: "x" }), env);
  assert.equal(other.status, 403);
  assert.equal(other.headers.get("Access-Control-Allow-Origin"), null);

  const none = await worker.fetch(new Request(`${API}/contact`, { method: "POST", body: "x" }), env);
  assert.equal(none.status, 403);

  const ok = await worker.fetch(request(), env);
  assert.equal(ok.status, 200);
});

test("turns an unexpected error into a JSON 500", async () => {
  const worker = createWorker(async () => {
    throw new Error("network down");
  });
  const original = console.error;
  console.error = () => {};
  try {
    const res = await worker.fetch(request(), env);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: "failed" });
  } finally {
    console.error = original;
  }
});
