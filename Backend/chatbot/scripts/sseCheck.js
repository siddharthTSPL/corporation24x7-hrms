const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : f; };
const url = opt("url", "http://127.0.0.1:5000/chatbot/message");
const token = opt("token", process.env.CHAT_TOKEN || "");
const message = opt("message", "holiday list dikhao aur uske saath thoda detail me batao");

if (!token) { console.error("Need --token <JWT> (or CHAT_TOKEN env)"); process.exit(2); }

(async () => {
  const t0 = Date.now();
  const arrivals = [];
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ message }) });
  console.log(`HTTP ${res.status} content-type=${res.headers.get("content-type")} content-encoding=${res.headers.get("content-encoding") || "none"}`);
  if (!res.ok) { console.log(await res.text()); process.exit(1); }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    const events = (text.match(/^event: .+$/gm) || []).length;
    arrivals.push({ at: Date.now() - t0, bytes: value.length, events });
  }
  const tokensSeen = arrivals.reduce((n, a) => n + a.events, 0);
  const spread = arrivals.length ? arrivals[arrivals.length - 1].at - arrivals[0].at : 0;
  console.log(`chunks=${arrivals.length} events=${tokensSeen} first chunk at ${arrivals[0] ? arrivals[0].at : "-"}ms, last at ${arrivals.length ? arrivals[arrivals.length - 1].at : "-"}ms`);
  const buffered = tokensSeen > 5 && (arrivals.length <= 2 || spread < 100);
  if (buffered) {
    console.log("RESULT: BUFFERED. The proxy held the whole reply and sent it at once. Fix IIS/ARR response buffering (see deploy/DEPLOY_GUIDE.md section 5).");
    process.exit(1);
  }
  console.log("RESULT: STREAMING OK (events arrived gradually).");
})().catch((e) => { console.error(e.message); process.exit(1); });
