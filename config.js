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
