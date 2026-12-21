import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { FaQuestion, FaTimes, FaMapSigns, FaHeadset, FaBook, FaRobot, FaPaperPlane, FaThumbsUp, FaThumbsDown, FaTrashAlt } from "react-icons/fa";
import { ClaimForm, ClaimsReview, Reminders } from "./ChatActions";

const SIZE = 56;
const MARGIN = 20;
const DRAG_THRESHOLD = 6; // px of movement before a press counts as a drag, not a click
const STORAGE_KEY = "floatingHelpPos_v2"; // bumped: invalidates any stale/overlapping saved positions from before the clamp fix

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

// Shows the bot's **bold** text and ### headings. Lists and line breaks are kept by whitespace-pre-wrap.
const renderRich = (text) =>
  text.split("\n").map((line, i) => {
    const heading = line.startsWith("### ");
    const parts = (heading ? line.slice(4) : line).split(/\*\*(.+?)\*\*/g);
    return (
      <span key={i} className={heading ? "block font-bold text-[#730042] mb-1" : "block min-h-[1em]"}>
        {parts.map((part, j) => (j % 2 ? <strong key={j}>{part}</strong> : part))}
      </span>
    );
  });

// Default resting spot: bottom-right corner, same place the old static
// button used to sit.
function defaultPos() {
  return {
    x: window.innerWidth - SIZE - MARGIN,
    y: window.innerHeight - SIZE - MARGIN,
  };
}

function loadSavedPos() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null;
    return p;
  } catch {
    return null;
  }
}

function safePos(candidate) {
  const base = candidate && Number.isFinite(candidate.x) && Number.isFinite(candidate.y)
    ? candidate
    : defaultPos();
  return {
    x: clamp(base.x, MARGIN, Math.max(MARGIN, window.innerWidth - SIZE - MARGIN)),
    y: clamp(base.y, MARGIN, Math.max(MARGIN, window.innerHeight - SIZE - MARGIN)),
  };
}

const CHAT_API = (import.meta.env.VITE_API_URL || "http://localhost:5000/").replace(/\/+$/, "");
const CHAT_MAX_LEN = 1000;
const CHAT_SUGGESTIONS = [
  "What is my leave balance?",
  "Show my attendance today",
  "Upcoming holidays",
  "Show my payslip",
];

async function readSse(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let ev = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) ev = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (data) {
        try {
          onEvent(ev, JSON.parse(data));
        } catch {
          continue;
        }
      }
    }
  }
}

function ChatCard({ card }) {
  if (!card || !card.data) return null;
  const { type, data } = card;
  if (type === "claim_form") return <ClaimForm api={CHAT_API} data={data} />;
  if (type === "claims_review") return <ClaimsReview api={CHAT_API} data={data} />;
  const wrap = "mt-2 rounded-xl border border-[#F4C0D1] bg-[#FFF8FB] overflow-hidden text-xs";
  const title = data.title ? (
    <div className="px-3 py-2 font-semibold text-[#730042] border-b border-[#F4C0D1] bg-[#FBEAF0]">{data.title}</div>
  ) : null;

  if (type === "table" && Array.isArray(data.columns)) {
    return (
      <div className={wrap}>
        {title}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                {data.columns.map((c, i) => (
                  <th key={i} className="px-3 py-1.5 font-medium text-gray-500 whitespace-nowrap">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data.rows || []).map((r, i) => (
                <tr key={i} className="border-t border-[#F4C0D1]/60">
                  {r.map((c, j) => (
                    <td key={j} className="px-3 py-1.5 text-gray-700 whitespace-nowrap">{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.footnote && <div className="px-3 py-1.5 text-[11px] text-gray-400 border-t border-[#F4C0D1]/60">{data.footnote}</div>}
      </div>
    );
  }

  if (type === "leave_balance" && Array.isArray(data.balances)) {
    return (
      <div className={wrap}>
        {title}
        {data.balances.map((b, i) => (
          <div key={i} className="flex items-center justify-between px-3 py-2 border-t first:border-t-0 border-[#F4C0D1]/60">
            <span className="text-gray-700">{b.type}</span>
            <span className="text-gray-500">
              {b.used != null && b.total != null ? `${b.used} used / ${b.total} · ` : ""}
              <span className="font-semibold text-[#730042]">{b.available}</span> left
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (type === "holidays" && Array.isArray(data.items)) {
    return (
      <div className={wrap}>
        {title}
        {data.items.map((h, i) => (
          <div key={i} className="flex items-center justify-between px-3 py-2 border-t first:border-t-0 border-[#F4C0D1]/60">
            <span className="text-gray-700">{h.name}</span>
            <span className="text-gray-500">{[h.date, h.day].filter(Boolean).join(" · ")}</span>
          </div>
        ))}
      </div>
    );
  }

  if (Array.isArray(data.items)) {
    return (
      <div className={wrap}>
        {title}
        {data.items.map((it, i) =>
          it && it.label !== undefined ? (
            <div key={i} className="flex items-start justify-between gap-3 px-3 py-2 border-t first:border-t-0 border-[#F4C0D1]/60">
              <span className="text-gray-500">{it.label}</span>
              <span className="text-gray-800 font-medium text-right">{it.value}</span>
            </div>
          ) : (
            <div key={i} className="flex items-start justify-between gap-3 px-3 py-2 border-t first:border-t-0 border-[#F4C0D1]/60">
              <span>
                <span className="block text-gray-800 font-medium">{it.title || it.name}</span>
                {it.subtitle && <span className="block text-[11px] text-gray-500">{it.subtitle}</span>}
                {it.meta && <span className="block text-[11px] text-gray-400">{it.meta}</span>}
              </span>
              {it.badge && <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FBEAF0] text-[#730042] whitespace-nowrap">{it.badge}</span>}
            </div>
          )
        )}
      </div>
    );
  }

  return null;
}

function ChatPanel({ onClose }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const sessionRef = useRef(null);
  const abortRef = useRef(null);
  const idRef = useRef(0);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const [actionsInfo, setActionsInfo] = useState(null); // { canEdit, writeOn, locked } for admins only
  const [actionsBusy, setActionsBusy] = useState(false);

  const nextId = () => {
    idRef.current += 1;
    return `m${idRef.current}`;
  };

  const patch = useCallback((id, change) => {
    setMessages((list) =>
      list.map((m) => (m.id === id ? { ...m, ...(typeof change === "function" ? change(m) : change) } : m))
    );
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`${CHAT_API}/chatbot/admin/rollout`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j?.rollout) return;
        setActionsInfo({ canEdit: !!j.canEdit, writeOn: !!j.rollout.writeEnabled, locked: j.envLocks?.writeToolsEnabled === false });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const toggleActions = async () => {
    if (!actionsInfo?.canEdit || actionsBusy) return;
    setActionsBusy(true);
    try {
      const res = await fetch(`${CHAT_API}/chatbot/admin/rollout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ writeEnabled: !actionsInfo.writeOn }),
      });
      const j = await res.json().catch(() => null);
      if (res.ok && j?.rollout) setActionsInfo((a) => ({ ...a, writeOn: !!j.rollout.writeEnabled }));
    } finally {
      setActionsBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${CHAT_API}/chatbot/history`, { credentials: "include" });
        const j = await res.json().catch(() => ({}));
        if (!alive || !res.ok) return;
        sessionRef.current = j.sessionId || null;
        setMessages(
          (j.messages || []).map((m) => ({
            id: nextId(),
            messageId: m.messageId,
            role: m.role,
            content: m.content,
            feedback: m.feedback ? m.feedback.rating : null,
          }))
        );
      } catch {
        return;
      } finally {
        if (alive) setLoadingHistory(false);
      }
    })();
    return () => {
      alive = false;
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loadingHistory]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [loadingHistory]);

  const runStream = useCallback(
    async (path, body, targetId) => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      try {
        const res = await fetch(`${CHAT_API}${path}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        const ct = res.headers.get("content-type") || "";
        if (!res.ok || !ct.includes("text/event-stream")) {
          const j = await res.json().catch(() => ({}));
          patch(targetId, { content: j.message || "Something went wrong. Please try again in a little while.", error: true });
          return;
        }
        await readSse(res, (ev, d) => {
          if (ev === "token") patch(targetId, (m) => ({ content: m.content + (d.text || "") }));
          else if (ev === "card") patch(targetId, { card: { type: d.type, data: d.data } });
          else if (ev === "confirm") patch(targetId, { confirm: { ...d, state: "pending" } });
          else if (ev === "done") {
            if (d.sessionId) sessionRef.current = d.sessionId;
            patch(targetId, { messageId: d.messageId || null });
          } else if (ev === "error") patch(targetId, { content: d.message || "Something went wrong. Please try again.", error: true });
        });
      } catch (e) {
        if (e.name !== "AbortError") patch(targetId, { content: "Unable to reach the server. Please try again.", error: true });
      } finally {
        patch(targetId, { streaming: false });
        setBusy(false);
      }
    },
    [patch]
  );

  const send = useCallback(
    (raw) => {
      const text = (raw ?? input).trim();
      if (!text || busy) return;
      setInput("");
      const botId = nextId();
      setMessages((list) => [
        ...list,
        { id: nextId(), role: "user", content: text },
        { id: botId, role: "assistant", content: "", streaming: true },
      ]);
      runStream("/chatbot/message", { message: text, sessionId: sessionRef.current }, botId);
    },
    [input, busy, runStream]
  );

  const decide = (msg, decision) => {
    if (busy || !msg.confirm || msg.confirm.state !== "pending") return;
    patch(msg.id, (m) => ({ confirm: { ...m.confirm, state: decision } }));
    const botId = nextId();
    setMessages((list) => [...list, { id: botId, role: "assistant", content: "", streaming: true }]);
    runStream("/chatbot/confirm", { sessionId: sessionRef.current, actionId: msg.confirm.actionId, decision }, botId);
  };

  const rate = (msg, rating) => {
    if (!msg.messageId || msg.feedback || !sessionRef.current) return;
    patch(msg.id, { feedback: rating });
    fetch(`${CHAT_API}/chatbot/feedback`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: sessionRef.current, messageId: msg.messageId, rating }),
    }).catch(() => {});
  };

  const clearChat = async () => {
    setConfirmClear(false);
    if (abortRef.current) abortRef.current.abort();
    setBusy(false);
    setMessages([]);
    sessionRef.current = null;
    try {
      await fetch(`${CHAT_API}/chatbot/clear`, { method: "POST", credentials: "include" });
    } catch {
      /* chat is already cleared on screen; server copy is removed on next successful clear */
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return createPortal(
    <div
      className="fixed z-[1000] right-3 bottom-[88px] w-[380px] max-w-[calc(100vw-24px)] h-[560px] max-h-[calc(100vh-110px)] flex flex-col bg-white rounded-2xl shadow-2xl border border-[#F4C0D1] overflow-hidden animate-[floatIn_0.16s_ease]"
    >
      <div
        className="flex items-center justify-between px-4 py-3 text-white"
        style={{ background: "linear-gradient(135deg, #730042 0%, #9B2554 100%)" }}
      >
        <div className="flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
            <FaRobot size={16} />
          </span>
          <span>
            <span className="block text-sm font-semibold leading-tight">TorchX Assistant</span>
            <span className="block text-[11px] text-white/80 leading-tight">Leave, attendance, payslip and more</span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          {actionsInfo && (
            <button
              onClick={toggleActions}
              disabled={!actionsInfo.canEdit || actionsBusy}
              title={actionsInfo.locked ? "Actions are disabled in the server .env" : actionsInfo.canEdit ? "Switch chatbot actions on or off" : "Chatbot actions status"}
              className={`mr-1 flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${actionsInfo.canEdit ? "hover:bg-white/30" : ""} bg-white/20`}
            >
              <span className={`w-2 h-2 rounded-full ${actionsInfo.writeOn && !actionsInfo.locked ? "bg-green-300" : "bg-red-300"}`} />
              Actions {actionsInfo.writeOn && !actionsInfo.locked ? "ON" : "OFF"}
            </button>
          )}
          {confirmClear ? (
            <span className="flex items-center gap-1 text-[11px]">
              <span className="text-white/90">Clear chat?</span>
              <button onClick={clearChat} className="px-2 py-0.5 rounded-full bg-white text-[#730042] font-semibold hover:bg-white/90">Yes</button>
              <button onClick={() => setConfirmClear(false)} className="px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30">No</button>
            </span>
          ) : (
            messages.length > 0 && (
              <button
                onClick={() => setConfirmClear(true)}
                aria-label="Clear chat"
                title="Clear chat"
                className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
              >
                <FaTrashAlt size={13} />
              </button>
            )
          )}
          <button onClick={onClose} aria-label="Close chat" className="p-1.5 rounded-full hover:bg-white/20 transition-colors">
            <FaTimes size={14} />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-3 bg-[#FFFAFC]">
        {loadingHistory && <div className="text-center text-xs text-gray-400 py-6">Loading...</div>}

        {!loadingHistory && <Reminders api={CHAT_API} onPick={send} disabled={busy} />}

        {!loadingHistory && messages.length === 0 && (
          <div className="pt-4">
            <div className="text-center">
              <div className="mx-auto w-12 h-12 rounded-full bg-[#FBEAF0] text-[#730042] flex items-center justify-center mb-2">
                <FaRobot size={20} />
              </div>
              <div className="text-sm font-semibold text-gray-800">Hello! How can I help you today?</div>
              <div className="text-xs text-gray-500 mt-1">Choose a suggestion below or type your question.</div>
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {CHAT_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="text-xs px-3 py-1.5 rounded-full border border-[#F4C0D1] text-[#730042] bg-white hover:bg-[#FBEAF0] transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={m.role === "user" ? "max-w-[85%]" : "max-w-[92%] w-full"}>
              <div
                className={
                  m.role === "user"
                    ? "px-3 py-2 rounded-2xl rounded-br-sm text-sm text-white whitespace-pre-wrap break-words"
                    : `px-3 py-2 rounded-2xl rounded-bl-sm text-sm whitespace-pre-wrap break-words border ${
                        m.error ? "bg-red-50 border-red-200 text-red-700" : "bg-white border-[#F4C0D1]/70 text-gray-800"
                      }`
                }
                style={m.role === "user" ? { background: "linear-gradient(135deg, #730042 0%, #9B2554 100%)" } : undefined}
              >
                {(m.role === "assistant" && m.content ? renderRich(m.content) : m.content) || (m.streaming ? <span className="inline-block animate-pulse text-gray-400">Thinking...</span> : null)}
              </div>

              {m.role === "assistant" && <ChatCard card={m.card} />}

              {m.confirm && (
                <div className="mt-2 rounded-xl border border-[#F4C0D1] bg-white p-3 text-xs">
                  <div className="font-semibold text-[#730042] mb-1">{m.confirm.title}</div>
                  <ul className="space-y-0.5 text-gray-600 mb-2">
                    {(m.confirm.details || []).map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                  {m.confirm.state === "pending" ? (
                    <div className="flex gap-2">
                      <button
                        onClick={() => decide(m, "yes")}
                        disabled={busy}
                        className="px-3 py-1.5 rounded-lg text-white text-xs font-medium disabled:opacity-50"
                        style={{ background: "linear-gradient(135deg, #730042 0%, #9B2554 100%)" }}
                      >
                        Yes, confirm
                      </button>
                      <button
                        onClick={() => decide(m, "no")}
                        disabled={busy}
                        className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 text-xs font-medium hover:bg-gray-50 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="text-gray-400">{m.confirm.state === "yes" ? "Confirmed" : "Cancelled"}</div>
                  )}
                </div>
              )}

              {m.role === "assistant" && m.messageId && !m.streaming && !m.error && (
                <div className="mt-1 flex gap-1 text-gray-300">
                  <button
                    onClick={() => rate(m, "up")}
                    disabled={!!m.feedback}
                    aria-label="Helpful"
                    className={`p-1 rounded hover:text-[#730042] ${m.feedback === "up" ? "text-[#730042]" : ""}`}
                  >
                    <FaThumbsUp size={11} />
                  </button>
                  <button
                    onClick={() => rate(m, "down")}
                    disabled={!!m.feedback}
                    aria-label="Not helpful"
                    className={`p-1 rounded hover:text-[#730042] ${m.feedback === "down" ? "text-[#730042]" : ""}`}
                  >
                    <FaThumbsDown size={11} />
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-[#F4C0D1]/70 bg-white p-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, CHAT_MAX_LEN))}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder="Type your message..."
            className="flex-1 resize-none max-h-28 px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:border-[#9B2554]"
          />
          <button
            onClick={() => send()}
            disabled={busy || !input.trim()}
            aria-label="Send"
            className="w-9 h-9 rounded-full flex items-center justify-center text-white disabled:opacity-40 flex-shrink-0"
            style={{ background: "linear-gradient(135deg, #730042 0%, #9B2554 100%)" }}
          >
            <FaPaperPlane size={13} />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/**
 * Bottom-right floating help launcher, portal-rendered straight to
 * document.body so it always sits fixed to the real viewport — even though
 * Sidebar's own container carries a CSS transform (for its slide-in/out
 * animation) that would otherwise trap a "fixed" child inside its own
 * bounds instead of the screen corner.
 *
 * Fully draggable: press and drag it anywhere on screen, drop it wherever
 * is most comfortable, and it remembers that spot (localStorage) next time.
 * A quick tap/click (no real movement) still opens the two options —
 * "Take a Tour" (replays HelpTour) and "Help" (opens TechnicalSupportModal).
 */
export default function FloatingHelp({ onTakeTour, onTechnicalSupport, onDocumentation }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(() => safePos(loadSavedPos()));
  const [dragging, setDragging] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatEnabled, setChatEnabled] = useState(false);
  const rootRef = useRef(null);
  const dragState = useRef(null); // { startX, startY, originX, originY, moved }

  useEffect(() => {
    let alive = true;
    fetch(`${CHAT_API}/chatbot/health`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive) setChatEnabled(j?.chatbot?.enabled === true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Re-validate once more right after mount, in case innerWidth/innerHeight
  // at the moment of the very first render (before scrollbars, browser
  // chrome, or a not-yet-settled layout) differed from the real viewport.
  useEffect(() => {
    setPos((p) => safePos(p));
  }, []);

  // Keep the button on-screen if the window gets resized/rotated.
  useEffect(() => {
    const onResize = () => setPos((p) => safePos(p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onEsc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const onPointerMove = useCallback((e) => {
    const d = dragState.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) d.moved = true;
    if (!d.moved) return;
    setDragging(true);
    setPos({
      x: clamp(d.originX + dx, MARGIN, window.innerWidth - SIZE - MARGIN),
      y: clamp(d.originY + dy, MARGIN, window.innerHeight - SIZE - MARGIN),
    });
  }, []);

  const onPointerUp = useCallback(() => {
    const d = dragState.current;
    dragState.current = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    setDragging(false);

    if (d?.moved) {
      // Was a drag — save the drop spot, don't toggle the menu.
      setPos((p) => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
        } catch {
          /* ignore quota/private-mode errors */
        }
        return p;
      });
    } else {
      // Was a genuine click/tap — toggle the menu.
      setOpen((v) => !v);
    }
  }, [onPointerMove]);

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return; // left click / touch only
    dragState.current = { startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y, moved: false };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  // Smart popup direction so the menu never opens off-screen: flip up/down
  // and left/right depending on which quadrant the button currently sits in.
  const openUp = pos.y > window.innerHeight / 2;
  const openLeft = pos.x > window.innerWidth / 2;

  return createPortal(
    <div
      ref={rootRef}
      className="fixed z-[999]"
      style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE }}
    >
      {open && (
        <div
          className="absolute w-64 bg-white rounded-2xl shadow-2xl border border-[#F4C0D1] overflow-hidden animate-[floatIn_0.16s_ease]"
          style={{
            ...(openUp ? { bottom: SIZE + 12 } : { top: SIZE + 12 }),
            ...(openLeft ? { right: 0 } : { left: 0 }),
          }}
        >
          {chatEnabled && (
            <button
              onClick={() => { setOpen(false); setChatOpen(true); }}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-[#FBEAF0] hover:text-[#730042] transition-colors text-left"
            >
              <FaRobot className="text-[#730042] flex-shrink-0" />
              <span>
                <span className="block font-medium">Ask Assistant</span>
                <span className="block text-[11px] text-gray-400">Leave, attendance, payslip & more</span>
              </span>
            </button>
          )}
          <button
            onClick={() => { setOpen(false); onTakeTour?.(); }}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-[#FBEAF0] hover:text-[#730042] transition-colors text-left ${chatEnabled ? "border-t border-gray-100" : ""}`}
          >
            <FaMapSigns className="text-[#730042] flex-shrink-0" />
            <span>
              <span className="block font-medium">Take a Tour</span>
              <span className="block text-[11px] text-gray-400">A quick walkthrough of where everything is</span>
            </span>
          </button>
          <button
            onClick={() => { setOpen(false); onDocumentation?.(); }}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-[#FBEAF0] hover:text-[#730042] transition-colors border-t border-gray-100 text-left"
          >
            <FaBook className="text-[#730042] flex-shrink-0" />
            <span>
              <span className="block font-medium">Documentation</span>
              <span className="block text-[11px] text-gray-400">Guides & frequently asked questions</span>
            </span>
          </button>
          <button
            onClick={() => { setOpen(false); onTechnicalSupport?.(); }}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-[#FBEAF0] hover:text-[#730042] transition-colors border-t border-gray-100 text-left"
          >
            <FaHeadset className="text-[#730042] flex-shrink-0" />
            <span>
              <span className="block font-medium">Help</span>
              <span className="block text-[11px] text-gray-400">Report a problem </span>
            </span>
          </button>
        </div>
      )}

      <button
        data-tour="help-button"
        onPointerDown={onPointerDown}
        aria-label="Help"
        className="relative w-14 h-14 rounded-full flex items-center justify-center text-white select-none"
        style={{
          background: "linear-gradient(135deg, #730042 0%, #9B2554 100%)",
          boxShadow: dragging ? "0 10px 28px rgba(115,0,66,0.5)" : "0 6px 20px rgba(115,0,66,0.4)",
          cursor: dragging ? "grabbing" : "grab",
          transform: dragging ? "scale(1.06)" : "scale(1)",
          transition: dragging ? "box-shadow 0.15s ease" : "transform 0.15s ease, box-shadow 0.15s ease",
          touchAction: "none",
        }}
      >
        {!dragging && !open && (
          <span
            className="absolute inset-0 rounded-full animate-ping"
            style={{ background: "#9B2554", opacity: 0.35 }}
          />
        )}
        {open ? <FaTimes size={18} /> : <FaQuestion size={20} />}
      </button>

      {chatOpen && <ChatPanel onClose={() => setChatOpen(false)} />}

      <style>{`
        @keyframes floatIn {
          from { opacity: 0; transform: translateY(8px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </div>,
    document.body
  );
}