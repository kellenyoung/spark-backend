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
const REQUIRED = ["LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "LIVEKIT_URL"];
const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`❌ Missing environment variables: ${missing.join(", ")}`);
  console.error("   Set them in .env locally or in the Render dashboard.");
  process.exit(1);
}

const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL } = process.env;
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

function pruneStale() {
  const cutoff = Date.now() - STALE_MS;
  for (const [room, c] of liveClasses) {
    if (c.lastSeen < cutoff) liveClasses.delete(room);
  }
}

function findWithKey(req, res) {
  const c = liveClasses.get(req.params.room);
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

// List live classes, newest first.
app.get("/classes", (req, res) => {
  pruneStale();
  const list = [...liveClasses.values()]
    .map((c) => c.info)
    .sort((x, y) => y.startedAt - x.startedAt);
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
app.post("/classes", (req, res) => {
  pruneStale();
  const body = req.body || {};
  const room = text(body.room, 64);
  if (!ROOM_RE.test(room)) return res.status(400).json({ error: "Invalid room" });
  if (liveClasses.has(room)) return res.status(409).json({ error: "Class already live" });
  if (liveClasses.size >= MAX_CLASSES) return res.status(503).json({ error: "Too many live classes" });

  let classImage = typeof body.classImage === "string" ? body.classImage : "";
  if (classImage.length > MAX_IMAGE_CHARS || !IMAGE_RE.test(classImage)) classImage = "";

  const info = {
    room,
    title: text(body.title, 120) || "Live Class",
    desc: text(body.desc, 500),
    teacherName: text(body.teacherName, 80),
    classImage,
    startedAt: Date.now(),
  };
  const endKey = crypto.randomBytes(24).toString("hex");
  liveClasses.set(room, { info, endKey, lastSeen: Date.now() });
  res.status(201).json({ endKey });
});

// Teacher's page pings this every 30s while the class is live.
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

app.get("/token", async (req, res) => {
  try {
    const room = req.query.room || "default-room";
    const name = req.query.name || "guest";

    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity: name,
      ttl: "1h",
    });
    at.addGrant({
      roomJoin: true,
      room,
      canPublish: true,
      canSubscribe: true,
    });

    res.json({ token: await at.toJwt(), url: LIVEKIT_URL });
  } catch (err) {
    console.error("❌ Token error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("🚀 Server running on port", PORT);
});
