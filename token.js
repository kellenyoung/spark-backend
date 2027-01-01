const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const { AccessToken } = require("livekit-server-sdk");

// Load a local .env file if there is one (Render sets these in its dashboard).
// process.loadEnvFile exists on Node 20.12+; older Node just skips this.
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

// Fail at startup, not on the first request, if LiveKit settings are missing.
const REQUIRED = [
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET",
  "LIVEKIT_URL",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
];
const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`❌ Missing environment variables: ${missing.join(", ")}`);
  console.error("   Set them in .env locally or in the Render dashboard.");
  process.exit(1);
}

const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL, SUPABASE_ANON_KEY } = process.env;
const SUPABASE_URL = process.env.SUPABASE_URL.replace(/\/+$/, "");
const PORT = process.env.PORT || 3000;

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/", (req, res) => {
  res.send("Backend running");
});

// ---- Live classes -------------------------------------------------------
// Kept in memory: the list clears if the server restarts or sleeps, and
// golive.html registers its class again on its next heartbeat.
// Each class has a private endKey, given only to the teacher who created it,
// that is needed to renew (heartbeat) or end it.
const crypto = require("crypto");

const liveClasses = new Map(); // room -> { info, endKey, lastSeen }
const STALE_MS = 2 * 60 * 1000; // dropped after 2 min without a heartbeat
const MAX_CLASSES = 200;
const ROOM_RE = /^[A-Za-z0-9_-]{1,64}$/;
const IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
const MAX_IMAGE_CHARS = 400 * 1024;

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// A class opens as a waiting room ("waiting") or goes straight to "live".
// startsAt is the time the teacher says they'll start (ms since 1970), shown
// to students in the waiting room. Only accepted from an hour ago to a day ahead.
function startTime(v) {
  const t = Number(v);
  if (!Number.isFinite(t)) return null;
  const now = Date.now();
  return t > now - 60 * 60 * 1000 && t < now + 24 * 60 * 60 * 1000 ? Math.round(t) : null;
}

function pruneStale() {
  const cutoff = Date.now() - STALE_MS;
  for (const [room, c] of liveClasses) {
    if (c.lastSeen < cutoff) liveClasses.delete(room);
  }
}

function findWithKey(req, res, room = req.params.room) {
  const c = liveClasses.get(room);
  if (!c) {
    res.status(404).json({ error: "Class not found" });
    return null;
  }
  const key = req.get("X-End-Key") || "";
  const a = Buffer.from(key);
  const b = Buffer.from(c.endKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: "Wrong key" });
    return null;
  }
  return c;
}

// ---- Teacher check (Supabase) --------------------------------------------
// Asks Supabase who the sign-in token belongs to, then reads that teacher's
// profile with their own token (row-level security only lets them read their
// own row). Returns { id, name } for approved teachers, otherwise sends the
// error response and returns null.
async function approvedTeacher(req, res) {
  const header = req.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    res.status(401).json({ error: "Sign in to go live" });
    return null;
  }
  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token };
  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers });
    if (!userRes.ok) {
      res.status(401).json({ error: "Sign-in expired. Sign in again." });
      return null;
    }
    const user = await userRes.json();
    const profRes = await fetch(
      `${SUPABASE_URL}/rest/v1/spark_profiles?id=eq.${encodeURIComponent(user.id)}&select=display_name,approved`,
      { headers }
    );
    const rows = profRes.ok ? await profRes.json() : [];
    const profile = rows[0];
    if (!profile || profile.approved !== true) {
      res.status(403).json({ error: "Your teacher account isn't approved yet" });
      return null;
    }
    return { id: user.id, name: text(profile.display_name, 80) };
  } catch (err) {
    console.error("❌ Supabase check failed:", err);
    res.status(502).json({ error: "Couldn't check your account. Try again." });
    return null;
  }
}

// Scheduled classes (Supabase spark_classes, see supabase/classes.sql) go
// live in room "c-<class id>", which is what their invite links point to.
// Only the teacher who scheduled the class may open that room.
const SCHEDULED_RE = /^c-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

async function ownsScheduledClass(req, classId, teacherId) {
  const token = (req.get("Authorization") || "").slice(7);
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/spark_classes?id=eq.${classId}&select=teacher_id`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token } }
    );
    const rows = r.ok ? await r.json() : [];
    return !!rows[0] && rows[0].teacher_id === teacherId;
  } catch (err) {
    console.error("Scheduled class check failed:", err);
    return false;
  }
}

// List classes: live ones first (newest first), then waiting rooms (soonest first).
app.get("/classes", (req, res) => {
  pruneStale();
  const list = [...liveClasses.values()]
    .map((c) => c.info)
    .sort((x, y) => {
      if ((x.status === "waiting") !== (y.status === "waiting")) return x.status === "waiting" ? 1 : -1;
      if (x.status === "waiting") return (x.startsAt || Infinity) - (y.startsAt || Infinity);
      return y.startedAt - x.startedAt;
    });
  res.json(list);
});

// One class, for the Join page's title and teacher name.
app.get("/classes/:room", (req, res) => {
  pruneStale();
  const c = liveClasses.get(req.params.room);
  if (!c) return res.status(404).json({ error: "Class not found" });
  res.json(c.info);
});

// Register a class when the teacher goes live. Returns the private endKey.
app.post("/classes", async (req, res) => {
  const teacher = await approvedTeacher(req, res);
  if (!teacher) return;
  pruneStale();
  const body = req.body || {};
  const room = text(body.room, 64);
  if (!ROOM_RE.test(room)) return res.status(400).json({ error: "Invalid room" });
  if (liveClasses.has(room)) return res.status(409).json({ error: "Class already live" });
  if (room.startsWith("c-")) {
    const m = SCHEDULED_RE.exec(room);
    if (!m || !(await ownsScheduledClass(req, m[1], teacher.id))) {
      return res.status(403).json({ error: "This scheduled class belongs to another teacher" });
    }
  }
  if (liveClasses.size >= MAX_CLASSES) return res.status(503).json({ error: "Too many live classes" });

  let classImage = typeof body.classImage === "string" ? body.classImage : "";
  if (classImage.length > MAX_IMAGE_CHARS || !IMAGE_RE.test(classImage)) classImage = "";

  const info = {
    room,
    title: text(body.title, 120) || "Live Class",
    desc: text(body.desc, 500),
    teacherName: teacher.name,
    classImage,
    status: body.status === "waiting" ? "waiting" : "live",
    startsAt: startTime(body.startsAt),
    startedAt: Date.now(),
  };
  const endKey = crypto.randomBytes(24).toString("hex");
  liveClasses.set(room, { info, endKey, teacherId: teacher.id, lastSeen: Date.now() });
  res.status(201).json({ endKey });
});

// Teacher changes the start time, or starts a class from its waiting room.
// Body: { startsAt?: number, status?: "live" }
app.patch("/classes/:room", (req, res) => {
  const c = findWithKey(req, res);
  if (!c) return;
  const body = req.body || {};
  if ("startsAt" in body) c.info.startsAt = startTime(body.startsAt);
  if (body.status === "live" && c.info.status !== "live") {
    c.info.status = "live";
    c.info.startedAt = Date.now();
  }
  c.lastSeen = Date.now();
  res.json(c.info);
});

// Teacher's page pings this every 30s while the class is listed.
app.post("/classes/:room/heartbeat", (req, res) => {
  const c = findWithKey(req, res);
  if (!c) return;
  c.lastSeen = Date.now();
  res.status(204).end();
});

// Teacher ends the class.
app.delete("/classes/:room", (req, res) => {
  const c = findWithKey(req, res);
  if (!c) return;
  liveClasses.delete(req.params.room);
  res.status(204).end();
});

// ---- Tokens -------------------------------------------------------------
// Teacher: GET /token?room=R&role=teacher with the class's X-End-Key header.
//   Only the page that registered the class gets the "teacher" identity.
// Student: GET /token?room=R&name=Maya. The class must be live (409 while
//   it's still a waiting room). The server
//   picks a random identity; the name is only a display name.
const MAX_NAME = 40;

async function makeToken(room, identity, name) {
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name,
    ttl: "1h",
  });
  at.addGrant({
    roomJoin: true,
    room,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });
  return at.toJwt();
}

app.get("/token", async (req, res) => {
  try {
    pruneStale();
    const room = text(req.query.room, 64);
    if (!ROOM_RE.test(room)) return res.status(400).json({ error: "Invalid room" });

    if (req.query.role === "teacher") {
      const c = findWithKey(req, res, room);
      if (!c) return;
      const token = await makeToken(room, "teacher", c.info.teacherName || "Teacher");
      return res.json({ token, url: LIVEKIT_URL });
    }

    const c = liveClasses.get(room);
    if (!c) return res.status(404).json({ error: "Class isn't live" });
    // Waiting room: students wait on the join page until the teacher starts.
    if (c.info.status === "waiting") {
      return res.status(409).json({ error: "Class hasn't started", waiting: true, startsAt: c.info.startsAt });
    }

    const name = text(req.query.name, MAX_NAME).replace(/[\u0000-\u001f\u007f]/g, "");
    if (!name) return res.status(400).json({ error: "Name required" });
    if (/teacher/i.test(name)) return res.status(400).json({ error: "Please pick a different name" });

    const identity = "student-" + crypto.randomBytes(6).toString("hex");
    res.json({ token: await makeToken(room, identity, name), url: LIVEKIT_URL });
  } catch (err) {
    console.error("❌ Token error:", err);
    res.status(500).json({ error: "Could not create token" });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("🚀 Server running on port", PORT);
});
