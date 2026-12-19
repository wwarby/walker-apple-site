// Support page contact form. It posts to the contact Worker (contact-worker/ in this repo), which checks the
// Cloudflare Turnstile token and emails the message and attachments to William. Turnstile runs invisibly: it is
// rendered with execution "execute" and only runs when the visitor presses Send. Its script comes from
// challenges.cloudflare.com, so it loads only once the visitor starts using the form; until then the page loads
// nothing from other domains (the privacy policy says so).
(() => {
  const ENDPOINT = "https://walker-apple-api.wwarby.com/contact";
  // The invisible Turnstile widget "Walker (Apple Watch) contact form" for walker-apple.wwarby.com (README).
  const TURNSTILE_SITE_KEY = "0x4AAAAAAGnyZOqMzeELGKxR";
  // Cloudflare's test key, which always passes, for previews on this computer (the real key only works on the site)
  const TEST_SITE_KEY = "1x00000000000000000000AA";
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const MAX_FILES = 5;
  const MAX_BYTES = 10 * 1024 * 1024;
  const EXTENSIONS = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?|mp4|mov|m4v|webm|pdf|txt|log|csv|json|fit|gpx|tcx|zip)$/i;

  const form = document.querySelector("#contact-form");
  if (!form) return;
  const sent = document.querySelector("#contact-sent");
  const errorBox = document.querySelector("#contact-error");
  const sendButton = document.querySelector("#contact-send");
  const fileInput = document.querySelector("#contact-files");
  const fileList = document.querySelector("#contact-file-list");
  const drop = form.querySelector(".drop");
  const kinds = document.querySelector("#contact-kind");
  const messages = document.querySelector("#contact-messages");
  const message = (key) => messages.querySelector(`[data-error="${key}"], [data-msg="${key}"]`);
  const say = (key) => message(key)?.textContent || key;

  let files = [];
  let widgetId = null;
  let pendingToken = null;

  // Attachments: chosen with the button or dropped on it, listed with a Remove button each
  function formatSize(bytes) {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function renderFiles() {
    fileList.replaceChildren();
    files.forEach((file, index) => {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = file.name;
      const size = document.createElement("span");
      size.className = "size";
      size.textContent = formatSize(file.size);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove";
      remove.setAttribute("aria-label", `${say("remove")} ${file.name}`);
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      remove.addEventListener("click", () => {
        files.splice(index, 1);
        renderFiles();
        fileInput.focus();
      });
      li.append(name, size, remove);
      fileList.append(li);
    });
    fileList.hidden = files.length === 0;
  }

  function addFiles(list) {
    const incoming = [...list].filter((f) => !files.some((g) => g.name === f.name && g.size === f.size));
    if (incoming.some((f) => !EXTENSIONS.test(f.name))) return showError("type");
    const next = [...files, ...incoming];
    if (next.length > MAX_FILES || next.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES) return showError("too_big");
    hideError();
    files = next;
    renderFiles();
  }

  fileInput.addEventListener("change", () => {
    addFiles(fileInput.files);
    fileInput.value = "";
  });
  for (const type of ["dragenter", "dragover"]) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add("over");
    });
  }
  for (const type of ["dragleave", "drop"]) drop.addEventListener(type, () => drop.classList.remove("over"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    addFiles(event.dataTransfer.files);
  });

  // A field marked as missing is cleared as soon as it's filled in
  form.addEventListener("input", (event) => {
    if (event.target.matches("[aria-invalid]") && event.target.value.trim()) event.target.removeAttribute("aria-invalid");
  });
  form.addEventListener("change", (event) => {
    if (event.target.name === "kind") kinds.removeAttribute("aria-invalid");
  });

  // Errors. Some messages hold a mailto link, so they are copied from the hidden templates as nodes, not text.
  function showError(key) {
    const template = message(key) || message("failed");
    errorBox.replaceChildren(...[...template.childNodes].map((n) => n.cloneNode(true)));
    errorBox.hidden = false;
  }
  function hideError() {
    errorBox.hidden = true;
  }

  // Turnstile
  let turnstileReady = null;
  function loadTurnstile() {
    turnstileReady ??= new Promise((resolve, reject) => {
      window.onWalkerTurnstile = resolve;
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onWalkerTurnstile";
      script.async = true;
      script.onerror = () => {
        turnstileReady = null;
        reject(new Error("turnstile"));
      };
      document.head.append(script);
    }).then(() => {
      widgetId = window.turnstile.render("#contact-turnstile", {
        sitekey: LOCAL ? TEST_SITE_KEY : TURNSTILE_SITE_KEY,
        action: "contact",
        execution: "execute",
        appearance: "interaction-only",
        language: document.documentElement.lang || "auto",
        callback: (token) => pendingToken?.resolve(token),
        "error-callback": () => {
          pendingToken?.reject(new Error("captcha"));
          return true;
        },
        "expired-callback": () => window.turnstile.reset(widgetId),
      });
    });
    return turnstileReady;
  }
  const warmUp = () => loadTurnstile().catch(() => {});
  form.addEventListener("focusin", warmUp, { once: true });
  form.addEventListener("pointerdown", warmUp, { once: true });

  async function getToken() {
    await loadTurnstile();
    const existing = window.turnstile.getResponse(widgetId);
    if (existing && !window.turnstile.isExpired(widgetId)) return existing;
    return new Promise((resolve, reject) => {
      pendingToken = { resolve, reject };
      window.turnstile.execute("#contact-turnstile");
    }).finally(() => (pendingToken = null));
  }

  // Sending
  const label = sendButton.querySelector("span");
  sendButton.dataset.label = label.textContent;
  function setBusy(busy) {
    sendButton.disabled = busy;
    sendButton.classList.toggle("busy", busy);
    label.textContent = busy ? say("sending") : sendButton.dataset.label;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideError();
    const data = new FormData(form);
    const text = String(data.get("message") || "").trim();
    const kind = data.get("kind");
    const messageField = form.querySelector("#contact-message");
    messageField.toggleAttribute("aria-invalid", !text);
    kinds.toggleAttribute("aria-invalid", !kind);
    if (!kind || !text) {
      showError("required");
      (kind ? messageField : kinds.querySelector("input")).focus();
      return;
    }
    const emailField = form.querySelector("#contact-email");
    const email = emailField.value.trim();
    if (email && !emailField.checkValidity()) {
      emailField.setAttribute("aria-invalid", "true");
      showError("email");
      emailField.focus();
      return;
    }

    setBusy(true);
    try {
      let token;
      try {
        token = await getToken();
      } catch {
        showError("captcha");
        return;
      }
      data.set("cf-turnstile-response", token);
      data.set("page", location.href);
      for (const file of files) data.append("attachment", file, file.name);
      // Anonymous usage statistics (i.wwarby.com/s.js): only whether the form went, never what it said.
      const report = (outcome) => window.usage?.track("form_submit", { form: "contact", outcome });
      let response;
      try {
        response = await fetch(ENDPOINT, { method: "POST", body: data });
      } catch {
        report("offline");
        showError("offline");
        return;
      }
      const result = await response.json().catch(() => ({ ok: false, error: "failed" }));
      if (!result.ok) {
        const known = { captcha: "captcha", too_big: "too_big", rate: "rate", invalid: "required" };
        report(known[result.error] || "failed");
        showError(known[result.error] || "failed");
        return;
      }
      report("sent");
      for (const p of sent.querySelectorAll("[data-when]")) p.hidden = (p.dataset.when === "reply") !== Boolean(email);
      form.reset();
      files = [];
      renderFiles();
      form.hidden = true;
      sent.hidden = false;
      sent.focus();
    } finally {
      setBusy(false);
      if (widgetId != null) window.turnstile.reset(widgetId);
    }
  });

  document.querySelector("#contact-again").addEventListener("click", () => {
    sent.hidden = true;
    form.hidden = false;
    form.querySelector("#contact-message").focus();
  });
})();
