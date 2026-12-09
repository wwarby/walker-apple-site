// The iPhone app's in-app support form: POST /support with a JSON body.
//
// An app can't run Turnstile, so this route is protected differently: the shared per-IP rate limit, a required
// "X-Walker-App: ios" header, strict size and type checks, and it refuses any request that carries a browser Origin
// header, so a web page can't use it to get round the web form's Turnstile check. It sends no CORS headers.
//
// Body: { kind: "bug" | "idea" | "question", message, email?, app, device, os, locale, screenshot? }
// screenshot is a base64 PNG or JPEG of at most 5 MB once decoded.
// Replies are JSON: { ok: true } or { ok: false, error } with error one of forbidden, invalid, too_big, rate, failed.
import { Buffer } from "node:buffer";
import { EMAIL, EMAIL_MAX, KINDS, clean, emailBodies, oneLine, sendEmail, subjectFor, withinRateLimit } from "./common.js";

export const SUPPORT_LIMITS = {
  messageMin: 3,
  message: 5000,
  email: EMAIL_MAX,
  app: 40,
  device: 80,
  os: 40,
  locale: 35,
  screenshotBytes: 5 * 1024 * 1024,
};
// The JSON body: the message, the metadata and a base64 screenshot (4 bytes for every 3), with room to spare
export const MAX_BODY_BYTES = Math.ceil((SUPPORT_LIMITS.screenshotBytes * 4) / 3) + 64 * 1024;

const META = ["app", "device", "os", "locale"];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function respond(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
const fail = (status, error) => respond(status, { ok: false, error });

// Reads the body without ever holding more than max bytes, whatever Content-Length claims
async function readCapped(request, max) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function screenshotType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  return null;
}

// Checks and tidies the parsed body. Returns { error } or { value }.
export function validateSupport(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "invalid" };
  const { kind, message, email, screenshot } = body;
  if (typeof kind !== "string" || !Object.hasOwn(KINDS, kind)) return { error: "invalid" };

  if (typeof message !== "string") return { error: "invalid" };
  const text = clean(message, SUPPORT_LIMITS.message);
  if (text.length < SUPPORT_LIMITS.messageMin || text.length > SUPPORT_LIMITS.message) return { error: "invalid" };

  let replyTo = "";
  if (email != null && email !== "") {
    if (typeof email !== "string") return { error: "invalid" };
    replyTo = oneLine(clean(email, SUPPORT_LIMITS.email));
    if (replyTo.length > SUPPORT_LIMITS.email || !EMAIL.test(replyTo)) return { error: "invalid" };
  }

  const meta = {};
  for (const key of META) {
    const value = body[key];
    if (value != null && typeof value !== "string") return { error: "invalid" };
    meta[key] = oneLine(clean(value ?? "", SUPPORT_LIMITS[key]));
    if (meta[key].length > SUPPORT_LIMITS[key]) return { error: "invalid" };
  }

  let attachment = null;
  if (screenshot != null && screenshot !== "") {
    if (typeof screenshot !== "string") return { error: "invalid" };
    if (screenshot.length > Math.ceil((SUPPORT_LIMITS.screenshotBytes * 4) / 3) + 4) return { error: "too_big" };
    if (screenshot.length % 4 !== 0 || !BASE64.test(screenshot)) return { error: "invalid" };
    const bytes = Buffer.from(screenshot, "base64");
    if (bytes.length > SUPPORT_LIMITS.screenshotBytes) return { error: "too_big" };
    const type = screenshotType(bytes);
    if (!type) return { error: "invalid" };
    attachment = { filename: `screenshot.${type}`, content: screenshot };
  }

  return { value: { kind, message: text, email: replyTo, meta, attachment } };
}

export async function handleSupport(request, env, fetcher = fetch) {
  // Browsers always send Origin on a cross-site POST; the app never does
  if (request.headers.has("Origin")) return fail(403, "forbidden");
  if (request.headers.get("X-Walker-App") !== "ios") return fail(403, "forbidden");
  if (!(await withinRateLimit(request, env))) return fail(429, "rate");

  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return fail(415, "invalid");
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) return fail(413, "too_big");

  const raw = await readCapped(request, MAX_BODY_BYTES);
  if (raw === null) return fail(413, "too_big");
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "invalid");
  }
  const { error, value } = validateSupport(body);
  if (error) return fail(error === "too_big" ? 413 : 400, error);

  const { kind, message, email, meta, attachment } = value;
  const { text, html } = emailBodies({
    details: [
      ["Email", email || "not given, so no reply is possible"],
      ["About", KINDS[kind]],
      ["App", meta.app || "unknown"],
      ["Device", meta.device || "unknown"],
      ["OS", meta.os || "unknown"],
      ["Locale", meta.locale || "unknown"],
    ],
    message,
    footer: [
      ["Sent from", "the iPhone app's support form"],
      ["Screenshot", attachment ? attachment.filename : "none"],
      ["Country", request.cf?.country || "unknown"],
    ],
  });
  const sent = await sendEmail(env, fetcher, {
    replyTo: email,
    subject: subjectFor(`${env.APP_NAME || "Walker"} app`, kind, message),
    text,
    html,
    attachments: attachment ? [attachment] : [],
  });
  return sent ? respond(200, { ok: true }) : fail(502, "failed");
}

export { respond as supportResponse };
