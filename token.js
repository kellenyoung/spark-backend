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

app.get("/", (req, res) => {
  res.send("Backend running");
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
