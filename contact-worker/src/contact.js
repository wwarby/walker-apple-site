// Web contact form: POST /contact with multipart form data from support/index.html.
// Fields: name (optional), email (optional, needed for a reply), kind (bug, idea or question), device (optional),
// message, attachment (0 to 5 files), cf-turnstile-response, page, and "website", a honeypot that people never see.
// Replies are JSON: { ok: true } or { ok: false, error } where error is one of the codes the page knows
// (captcha, invalid, too_big, rate, failed).
import { Buffer } from "node:buffer";
import { EMAIL, EMAIL_MAX, KINDS, clean, emailBodies, list, oneLine, sendEmail, subjectFor, withinRateLimit } from "./common.js";

export const LIMITS = {
  name: 100,
  email: EMAIL_MAX,
  device: 100,
  message: 10000,
  files: 5,
  // Resend takes up to 40 MB per email once attachments are base64 encoded. Keep well under it, and under the
  // CPU time a Worker gets for encoding them.
  totalBytes: 10 * 1024 * 1024,
};

// Kinds of file people send with a support question: photos and screenshots, screen recordings, PDFs, logs,
// activity files (FIT, GPX, TCX) and zips of those.
const ALLOWED_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "tif", "tiff",
  "mp4", "mov", "m4v", "webm",
  "pdf", "txt", "log", "csv", "json",
  "fit", "gpx", "tcx", "zip",
]);

export function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const headers = { Vary: "Origin" };
  if (list(env.ALLOWED_ORIGINS).includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export function reply(request, env, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(request, env) },
  });
}

const fail = (request, env, status, error) => reply(request, env, status, { ok: false, error });

const field = (form, key, max) => clean(form.get(key), max);

function safeFilename(name, index) {
  const cleaned = oneLine(String(name || "")).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(-120);
  return cleaned || `attachment-${index + 1}`;
}

export async function verifyTurnstile(token, ip, env, fetcher = fetch) {
  if (!token || token.length > 2048) return false;
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  const response = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  if (!response.ok) return false;
  const result = await response.json();
  if (!result.success) return false;
  const hostnames = list(env.TURNSTILE_HOSTNAMES);
  return hostnames.length === 0 || hostnames.includes(result.hostname);
}

export async function handleContact(request, env, fetcher = fetch) {
  if (!(await withinRateLimit(request, env))) return fail(request, env, 429, "rate");

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > LIMITS.totalBytes + 1024 * 1024) return fail(request, env, 413, "too_big");

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(request, env, 400, "invalid");
  }

  // Bots fill in every field; people never see this one
  if (field(form, "website", 200)) return reply(request, env, 200, { ok: true });

  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (!(await verifyTurnstile(field(form, "cf-turnstile-response", 4096), ip, env, fetcher))) {
    return fail(request, env, 403, "captcha");
  }

  const name = oneLine(field(form, "name", LIMITS.name));
  const email = oneLine(field(form, "email", LIMITS.email));
  const kind = field(form, "kind", 20);
  const device = oneLine(field(form, "device", LIMITS.device));
  const message = field(form, "message", LIMITS.message);
  if (name.length > LIMITS.name || device.length > LIMITS.device) return fail(request, env, 400, "invalid");
  if (email && (!EMAIL.test(email) || email.length > LIMITS.email)) return fail(request, env, 400, "invalid");
  if (!Object.hasOwn(KINDS, kind)) return fail(request, env, 400, "invalid");
  if (!message || message.length > LIMITS.message) return fail(request, env, 400, "invalid");

  const uploads = form.getAll("attachment").filter((f) => typeof f === "object" && f && f.size > 0);
  if (uploads.length > LIMITS.files) return fail(request, env, 413, "too_big");
  const total = uploads.reduce((sum, f) => sum + f.size, 0);
  if (total > LIMITS.totalBytes) return fail(request, env, 413, "too_big");
  const files = [];
  for (const [index, file] of uploads.entries()) {
    const filename = safeFilename(file.name, index);
    const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
    if (!ALLOWED_EXTENSIONS.has(extension)) return fail(request, env, 400, "invalid");
    files.push({ filename, content: Buffer.from(await file.arrayBuffer()).toString("base64") });
  }

  const { text, html } = emailBodies({
    details: [
      ["From", name || "not given"],
      ["Email", email || "not given, so no reply is possible"],
      ["About", KINDS[kind]],
      ["Device", device || "not given"],
    ],
    message,
    footer: [
      ["Attachments", files.length ? files.map((f) => f.filename).join(", ") : "none"],
      ["Page", oneLine(field(form, "page", 300)) || "unknown"],
      ["Browser", oneLine((request.headers.get("User-Agent") || "").slice(0, 300)) || "unknown"],
      ["Country", request.cf?.country || "unknown"],
    ],
  });
  const sent = await sendEmail(env, fetcher, {
    replyTo: email,
    subject: subjectFor(`${env.APP_NAME || "Walker"} website`, kind, message),
    text,
    html,
    attachments: files,
  });
  return sent ? reply(request, env, 200, { ok: true }) : fail(request, env, 502, "failed");
}
