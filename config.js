// Where the Spark backend lives. Every page that needs a token loads this file.
// Running the site locally (localhost) uses the local backend from `npm start`;
// anywhere else uses the deployed backend on Render.
(function () {
  const local = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  window.SPARK_API = local
    ? "http://localhost:3000"
    : "https://spark-backend-2-zl78.onrender.com";
})();

// Wake the backend as soon as a page opens. Render's free tier sleeps when
// idle and takes 10-20s to start, so this starts it before anyone clicks
// Go Live or Join. Failures are ignored; the real request will retry.
fetch(window.SPARK_API + "/").catch(() => {});
