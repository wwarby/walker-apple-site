// Walker marketing site: scroll sky, reveals, the live watch demo and the iPhone tabs. No cookies; anonymous usage
// statistics come from the usage-analytics script (i.wwarby.com/s.js), and the privacy page's status line is below.
(() => {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // ---------- Sky: golden hour at the top of the page, night at the bottom ----------
  const header = $(".top");
  const ridges = $$(".ridges .r");
  let ticking = false;
  function onScroll() {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const y = scrollY;
    root.style.setProperty("--p", Math.min(1, y / max).toFixed(4));
    root.style.setProperty("--hero", Math.min(1, y / innerHeight).toFixed(4));
    if (header) header.classList.toggle("scrolled", y > 40);
    if (!reduce && y < innerHeight * 1.2) {
      for (const r of ridges) r.style.transform = `translateY(${(y * parseFloat(r.dataset.speed || 0)).toFixed(1)}px)`;
    }
    ticking = false;
  }
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();

  // ---------- Reveal on scroll ----------
  const io = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }) : null;
  for (const el of $$(".reveal")) io ? io.observe(el) : el.classList.add("in");

  // ---------- Clock on every watch face ----------
  const clocks = $$("[data-clock]");
  function tickClock() {
    const d = new Date();
    const t = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    for (const c of clocks) c.textContent = t;
  }
  tickClock(); setInterval(tickClock, 10000);

  // ---------- Rain bars: a light shower arriving in 12 minutes ----------
  function rain(el, n) {
    if (!el) return;
    el.innerHTML = "";
    for (let i = 0; i < n; i++) {
      const m = (i / n) * 60;
      let v = 0;
      if (m >= 12 && m < 37) v = Math.sin(((m - 12) / 25) * Math.PI) * (0.75 + 0.25 * Math.sin(m * 1.7));
      const bar = document.createElement("i");
      bar.style.height = `${Math.max(3, v * 100)}%`;
      if (v === 0) bar.style.background = "rgba(255,255,255,.12)";
      el.append(bar);
    }
  }
  rain($("#rainBars"), 30);
  rain($("#rainBars2"), 40);

  // ---------- The hero watch: live numbers and pages that turn with the crown ----------
  const watch = $("#heroWatch");
  if (watch) {
    const faces = $$(".face", watch);
    const dots = $$(".dots i", watch);
    const crown = $(".crown", watch);
    const caption = $("#watchCaption");
    let page = 0;
    function show(i) {
      page = (i + faces.length) % faces.length;
      faces.forEach((f, k) => f.classList.toggle("on", k === page));
      dots.forEach((d, k) => d.classList.toggle("on", k === page));
      if (caption) caption.innerHTML = faces[page].dataset.caption || "";
      crown.classList.add("turn"); setTimeout(() => crown.classList.remove("turn"), 450);
    }
    let timer = reduce ? null : setInterval(() => show(page + 1), 4200);
    watch.style.cursor = "pointer";
    watch.tabIndex = 0;
    const next = () => { show(page + 1); if (timer) { clearInterval(timer); timer = setInterval(() => show(page + 1), 6000); } };
    watch.addEventListener("click", next);
    watch.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(); } });

    // Live walk numbers
    let dist = 6.24, steps = 8412, hr = 112;
    const fDist = $("#fDist"), fSteps = $("#fSteps"), fHr = $("#fHr"), fPace = $("#fPace"), ring = $("#zoneRing");
    if (!reduce) setInterval(() => {
      dist += 0.002 + Math.random() * 0.0015;
      steps += 2 + Math.round(Math.random() * 2);
      hr = Math.max(98, Math.min(134, hr + Math.round((Math.random() - 0.5) * 4)));
      const pace = 13.6 + Math.random() * 1.2;
      fDist.textContent = dist.toFixed(2);
      fSteps.textContent = steps.toLocaleString("en-GB");
      fHr.textContent = hr;
      fPace.textContent = `${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, "0")}`;
      const zone = hr < 105 ? ["#7ee0a8", 38] : hr < 120 ? ["#ffcf73", 58] : ["#ff8f4f", 78];
      ring.setAttribute("stroke", zone[0]);
      ring.setAttribute("stroke-dasharray", `${zone[1]} 100`);
    }, 1000);
  }

  // ---------- Fields: race against last time, and the compass ----------
  const race = $("#ghostRace");
  const compass = $("#compass");
  if (race || compass) {
    const fio = new IntersectionObserver((es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        if (e.target === race) { $(".me", race).style.left = "8%"; $(".then", race).style.left = "8%"; setTimeout(() => { $(".me", race).style.left = "78%"; $(".then", race).style.left = "61%"; }, 200); }
        if (e.target === compass) { compass.style.setProperty("--deg", "0deg"); setTimeout(() => compass.style.setProperty("--deg", "218deg"), 250); }
        fio.unobserve(e.target);
      }
    }, { threshold: 0.6 });
    if (race && !reduce) fio.observe(race);
    if (compass && !reduce) fio.observe(compass);
  }

  // ---------- iPhone tabs ----------
  const tabs = $$('[role="tab"]');
  function select(tab) {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", on);
      t.tabIndex = on ? 0 : -1;
      $("#pane-" + t.dataset.pane).classList.toggle("on", on);
      $(`[data-copy="${t.dataset.pane}"]`).hidden = !on;
    }
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => { select(t); stopAuto(); });
    t.addEventListener("keydown", (e) => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; select(n); n.focus(); stopAuto(); }
    });
  });
  let auto = null;
  function stopAuto() { if (auto) clearInterval(auto); auto = false; }
  const phone = $(".phone");
  if (phone && tabs.length && !reduce) {
    const pio = new IntersectionObserver((es) => {
      if (es[0].isIntersecting && auto === null) {
        let k = 0;
        auto = setInterval(() => { k = (k + 1) % tabs.length; select(tabs[k]); }, 5000);
        pio.disconnect();
      }
    }, { threshold: 0.5 });
    pio.observe(phone);
  }
})();

// ---------- Year heatmap: a believable year of walks, more in summer ----------
(() => {
  const heat = document.getElementById("heat");
  if (!heat) return;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cols = ["rgba(255,255,255,.06)", "rgba(255,207,115,.25)", "rgba(255,207,115,.5)", "rgba(255,143,79,.75)", "#ff8f4f"];
  let html = "";
  for (let d = 0; d < 52 * 7; d++) {
    const season = 0.45 + 0.35 * Math.sin(((d / 364) * 2 - 0.5) * Math.PI);
    const weekend = d % 7 >= 5 ? 0.25 : 0;
    const r = rnd();
    const level = r < 1 - season - weekend * 0.5 ? 0 : Math.min(4, 1 + Math.floor(rnd() * (2 + weekend * 8 + season * 2)));
    html += `<i style="background:${cols[level]}"></i>`;
  }
  heat.innerHTML = html;
})();

// ---------- Heart rate columns in zone colours ----------
(() => {
  const el = document.getElementById("hrCols");
  if (!el) return;
  const zone = (h) => (h < 105 ? "#6ec8ff" : h < 118 ? "#7ee0a8" : h < 130 ? "#ffcf73" : "#ff8f4f");
  let html = "";
  for (let i = 0; i < 30; i++) {
    const h = 96 + 34 * Math.sin(i / 7) * Math.sin(i / 7) + (i % 3) * 3 + i * 0.6;
    html += `<i style="height:${Math.round(((h - 85) / 60) * 100)}%;background:${zone(h)}"></i>`;
  }
  el.innerHTML = html;
})();

// Privacy page: say whether this browser's visits are counted, after the opt-out or opt-in link is used.
(() => {
  const status = document.getElementById("usage-status");
  if (!status) return;
  const show = () => {
    if (navigator.globalPrivacyControl === true) status.textContent = "Global Privacy Control is on in this browser, so nothing is counted.";
    else if (window.usage) status.textContent = window.usage.isOptedOut() ? "This browser's visits aren't counted." : "This browser's visits are counted anonymously.";
  };
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest("[data-analytics-opt-out], [data-analytics-opt-in]")) return;
    event.preventDefault();
    setTimeout(show, 0);
  });
  window.addEventListener("load", show);
})();
