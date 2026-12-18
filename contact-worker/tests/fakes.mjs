// Shared fakes for the Worker tests: Turnstile, Resend and the rate limiter. Nothing here touches the network.

export const env = {
  TO_EMAIL: "walker-apple@wwarby.com",
  FROM_EMAIL: "Walker website <walker-apple-site@wwarby.com>",
  ALLOWED_ORIGINS: "https://walker-apple.wwarby.com",
  TURNSTILE_HOSTNAMES: "walker-apple.wwarby.com",
  APP_NAME: "Walker",
  TURNSTILE_SECRET: "secret",
  RESEND_API_KEY: "re_test",
};

export const SITE = "https://walker-apple.wwarby.com";
export const API = "https://walker-apple-api.wwarby.com";

// Records every outgoing call. Turnstile answers with { success, hostname }; Resend with 200 or 422.
export function fakes({ captcha = true, hostname = "walker-apple.wwarby.com", resendOk = true } = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    if (url.includes("siteverify")) return Response.json({ success: captcha, hostname });
    if (url.includes("api.resend.com")) return new Response(resendOk ? '{"id":"x"}' : '{"message":"no"}', { status: resendOk ? 200 : 422 });
    throw new Error(`Unexpected fetch to ${url}`);
  };
  const emails = () => calls.filter((c) => c.url.includes("api.resend.com")).map((c) => JSON.parse(c.init.body));
  return { calls, fetcher, emails };
}

// A rate limiter like Cloudflare's: allows `limit` calls per key, then refuses
export function limiter(limit = 5) {
  const counts = new Map();
  const keys = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      const n = (counts.get(key) || 0) + 1;
      counts.set(key, n);
      return { success: n <= limit };
    },
  };
}

export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
