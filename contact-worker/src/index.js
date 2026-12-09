// Walker's support back end, at walker-apple-api.wwarby.com. Two routes, both of which email William through Resend:
//   POST /contact  the website's contact form (src/contact.js), Turnstile-checked, CORS for the site only
//   POST /support  the iPhone app's in-app support form (src/support.js), JSON, never from a browser
import { corsHeaders, handleContact, reply } from "./contact.js";
import { handleSupport, supportResponse } from "./support.js";
import { list } from "./common.js";

// The fetcher is injectable so tests can fake Turnstile and Resend
export function createWorker(fetcher = (...args) => fetch(...args)) {
  async function contact(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    if (request.method !== "POST") return reply(request, env, 405, { ok: false, error: "invalid" });
    const origin = request.headers.get("Origin") || "";
    if (!list(env.ALLOWED_ORIGINS).includes(origin)) return reply(request, env, 403, { ok: false, error: "invalid" });
    try {
      return await handleContact(request, env, fetcher);
    } catch (error) {
      console.error("Contact form error", error?.stack || error);
      return reply(request, env, 500, { ok: false, error: "failed" });
    }
  }

  async function support(request, env) {
    if (request.method !== "POST") return supportResponse(405, { ok: false, error: "invalid" });
    try {
      return await handleSupport(request, env, fetcher);
    } catch (error) {
      console.error("Support form error", error?.stack || error);
      return supportResponse(500, { ok: false, error: "failed" });
    }
  }

  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname === "/contact") return contact(request, env);
      if (pathname === "/support") return support(request, env);
      return new Response("Not found", { status: 404 });
    },
  };
}

export default createWorker();
