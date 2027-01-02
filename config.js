// Site-wide settings. Every page that talks to the backend loads this file.

// Browsers only allow the camera and microphone on https pages, so send
// anyone who arrives on plain http to the https address.
if (location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  location.replace("https://" + location.host + location.pathname + location.search + location.hash);
}

// Where the Spark backend lives. Running the site locally (localhost) uses
// the local backend from `npm start`; anywhere else uses Render.
(function () {
  const local = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  window.SPARK_API = local
    ? "http://localhost:3000"
    : "https://spark-backend-2-zl78.onrender.com";
})();

// Supabase project (teacher accounts). Both values are public by design:
// the anon key only allows what the database's row-level security permits.
// Find them in Supabase: Project Settings -> API.
window.SUPABASE_URL = "https://vuumndcneevvqbhtbixu.supabase.co";
window.SUPABASE_ANON_KEY = "sb_publishable_TImgUvSNgK10m5gIqHoTQw_kUWsIJaC";

// Wake the backend as soon as a page opens. Render's free tier sleeps when
// idle and takes 10-20s to start, so this starts it before anyone clicks
// Go Live or Join. Failures are ignored; the real request will retry.
fetch(window.SPARK_API + "/").catch(() => {});

// Keep open pages up to date. A tab left open (or restored by the phone)
// can keep running an old copy of a page after the site is updated, mixed
// with newer files, which breaks things in odd ways. Each page knows its own
// version (the ?v= on this script's address); version.json says which is
// live. If they differ, the page refreshes itself once, but never while
// you're live, in a waiting room or part-way through typing something.
// Pages can add their own rule with window.sparkCanRefresh = () => boolean.
(function () {
  const src = document.currentScript && document.currentScript.src;
  const mine = src ? new URL(src).searchParams.get("v") : null;
  if (!mine) return;
  let typed = false;
  addEventListener("input", () => { typed = true; }, true);
  let lastCheck = 0;

  async function check() {
    if (Date.now() - lastCheck < 2 * 60 * 1000) return;
    lastCheck = Date.now();
    try {
      const res = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const live = String((await res.json()).v || "");
      if (!live || live === mine) return;
      // Once per version, so a slow update on GitHub's side can't loop.
      if (sessionStorage.getItem("sparkRefreshedTo") === live) return;
      if (typed || (window.sparkCanRefresh && !window.sparkCanRefresh())) return;
      sessionStorage.setItem("sparkRefreshedTo", live);
      // Refresh the browser's stored copy of this page first, so the reload
      // can't come back with the same old one.
      await fetch(location.href, { cache: "reload" }).catch(() => {});
      location.reload();
    } catch {
      /* offline or blocked: try again next time */
    }
  }

  addEventListener("load", check);
  // A tab brought back to the front, or restored from memory.
  addEventListener("pageshow", (e) => { if (e.persisted) { lastCheck = 0; check(); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
})();
