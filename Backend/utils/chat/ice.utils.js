require("dotenv").config(); // make sure .env is loaded before the CF_TURN_* values below are read
const crypto = require("crypto");
const https = require("https");

// WebRTC needs STUN (find your public address) and, for people behind strict
// firewalls / mobile networks / corporate NAT, a TURN relay. Without TURN,
// roughly 10-20% of calls between offices and homes will fail to connect.
//
// .env options (all optional):
//   STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302
//   TURN_URLS=turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp
//   TURN_SECRET=<coturn static-auth-secret>   -> short-lived per-user credentials (recommended)
//   TURN_USERNAME / TURN_CREDENTIAL            -> or one fixed username+password
//
// Managed TURN with NO server of your own (Cloudflare Realtime TURN, first 1,000 GB / month free):
//   CF_TURN_KEY_ID=<TURN key id from the Cloudflare dashboard>
//   CF_TURN_API_TOKEN=<TURN key API token>
//   -> credentials are fetched on start-up and refreshed every 6 hours; turns:443 (TCP/TLS) is included, which
//      passes almost every office firewall.
const csv = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

const CRED_TTL_SEC = 24 * 60 * 60;

// ---- Cloudflare Realtime TURN (managed) ----
const CF_KEY_ID = process.env.CF_TURN_KEY_ID || "";
const CF_TOKEN = process.env.CF_TURN_API_TOKEN || "";
const CF_REFRESH_MS = 6 * 60 * 60 * 1000; // credentials live 24h, refreshed every 6h => always >= 18h left
let cfServers = []; // last good answer, served synchronously to everybody

const cfRequest = () =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({ ttl: CRED_TTL_SEC });
    const req = https.request(
      {
        hostname: "rtc.live.cloudflare.com",
        path: `/v1/turn/keys/${encodeURIComponent(CF_KEY_ID)}/credentials/generate-ice-servers`,
        method: "POST",
        headers: { Authorization: `Bearer ${CF_TOKEN}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
        timeout: 10000,
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode} ${data.slice(0, 200)}`));
          try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(body);
  });

const refreshCloudflare = async () => {
  try {
    const out = await cfRequest();
    const list = Array.isArray(out.iceServers) ? out.iceServers : out.iceServers ? [out.iceServers] : [];
    // port 53 is blocked by browsers (the URL would just time out), so drop it
    const cleaned = list
      .map((s) => ({ ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => u && !/:53(\?|$)/.test(u)) }))
      .filter((s) => s.urls.length);
    if (cleaned.length) {
      cfServers = cleaned;
      console.log(`[ice] Cloudflare TURN credentials refreshed (${cleaned.length} entries)`);
    }
  } catch (e) {
    console.error("[ice] Cloudflare TURN refresh failed:", e.message); // keep serving the last good credentials
  }
};

if (CF_KEY_ID && CF_TOKEN) {
  refreshCloudflare();
  const timer = setInterval(refreshCloudflare, CF_REFRESH_MS);
  if (timer.unref) timer.unref();
}

const getIceServers = (userKey = "anon") => {
  const stun = csv(process.env.STUN_URLS);
  const servers = [{ urls: stun.length ? stun : ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

  const turnUrls = csv(process.env.TURN_URLS);
  if (turnUrls.length) {
    if (process.env.TURN_SECRET) {
      // coturn "use-auth-secret": username = expiry:label, credential = base64(HMAC-SHA1(secret, username))
      const username = `${Math.floor(Date.now() / 1000) + CRED_TTL_SEC}:${String(userKey).replace(/[^\w:-]/g, "")}`;
      const credential = crypto.createHmac("sha1", process.env.TURN_SECRET).update(username).digest("base64");
      servers.push({ urls: turnUrls, username, credential });
    } else if (process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
      servers.push({ urls: turnUrls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
    }
  }
  if (cfServers.length) servers.push(...cfServers);
  return servers;
};

module.exports = { getIceServers, hasTurn: () => csv(process.env.TURN_URLS).length > 0 || cfServers.length > 0 };
