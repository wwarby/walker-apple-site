// Helpers shared by the web contact form (contact.js) and the iPhone app's support form (support.js).

export const EMAIL = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]{2,}$/;
export const EMAIL_MAX = 254;

// What a message is about, as the forms offer it, and how the email subject names it
export const KINDS = { bug: "Bug", idea: "Idea", question: "Question" };

export function list(value) {
  return (value || "").split(",").map((s) => s.trim()).filter(Boolean);
}

// Strips control characters other than tab and newline, normalises line endings and trims. Keeps one character past
// max so callers can tell "too long" from "exactly max".
export function clean(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max + 1);
}

export function oneLine(value) {
  return value.replace(/\s+/g, " ").trim();
}

export function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function subjectFor(prefix, kind, message) {
  const first = oneLine(message);
  const snippet = first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first;
  return `[${prefix}] ${KINDS[kind]}: ${snippet}`;
}

// Plain text and HTML bodies: a table of details, then the message, then a footer of technical details
export function emailBodies({ details, message, footer }) {
  const text = [
    ...details.map(([label, value]) => `${label}: ${value}`),
    "",
    message,
    "",
    "--",
    ...footer.map(([label, value]) => `${label}: ${value}`),
  ].join("\n");
  const row = ([label, value]) =>
    `<tr><td style="padding:2px 12px 2px 0;color:#666;vertical-align:top">${escapeHtml(label)}</td><td style="padding:2px 0">${escapeHtml(value)}</td></tr>`;
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#111">
<table style="border-collapse:collapse;margin-bottom:16px">
${details.map(row).join("\n")}
</table>
<div style="white-space:pre-wrap;border-left:3px solid #ff8f4f;padding:4px 0 4px 14px">${escapeHtml(message)}</div>
<p style="margin-top:20px;font-size:12px;color:#777">${footer.map(([label, value]) => `${escapeHtml(label)}: ${escapeHtml(value)}`).join("<br>")}</p>
</body></html>`;
  return { text, html };
}

// Sends one email through Resend. Returns true when Resend accepted it.
export async function sendEmail(env, fetcher, { replyTo, subject, text, html, attachments }) {
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.FROM_EMAIL,
      to: list(env.TO_EMAIL),
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: subject.slice(0, 200),
      text,
      html,
      attachments,
    }),
  });
  if (!response.ok) {
    console.error("Resend refused the email", response.status, (await response.text()).slice(0, 500));
    return false;
  }
  return true;
}

// Per-IP rate limit, shared by both routes. Returns true when the request may go ahead.
export async function withinRateLimit(request, env) {
  if (!env.LIMITER) return true;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await env.LIMITER.limit({ key: ip });
  return success;
}
