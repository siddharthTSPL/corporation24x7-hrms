const openSse = (res) => {
  res.status(200);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
};

const sendEvent = (res, event, data) => {
  if (res.writableEnded || res.destroyed) return false;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data ?? {})}\n\n`);
  if (typeof res.flush === "function") res.flush();
  return true;
};

const closeSse = (res) => {
  if (!res.writableEnded && !res.destroyed) res.end();
};

module.exports = { openSse, sendEvent, closeSse };
