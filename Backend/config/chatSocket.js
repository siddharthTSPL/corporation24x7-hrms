// Chat, presence and call-signalling events, attached to every authenticated
// socket by config/socket.js. Authentication already happened there
// (socket.data = { recipientModel, id, organisation_id }).
//
// Every client->server event takes an optional ack callback and answers
//   { ok: true, ...data }   or   { ok: false, error, code? }
// so the frontend can await results instead of guessing.
const chat = require("../utils/chat/chat.service");
const calls = require("../utils/chat/call.service");
const rooms = require("../utils/chat/callRooms");
const controls = require("../utils/chat/meetingControls.service");
const live = require("../utils/chat/meetingLive.service");
const sfu = require("../utils/chat/sfu.service");
const { getIceServers } = require("../utils/chat/ice.utils");
const presence = require("../utils/chat/presence");
const { resolvePeople, personKey } = require("../utils/chat/people.utils");
const { emitToOrganisation } = require("./socket");

const MAX_SIGNAL_BYTES = 64 * 1024; // an SDP offer is ~5-10 KB; 64 KB is generous

// tiny per-socket rate limiter: allow(socket, "send", 20, 10_000) => 20 per 10 s
const allow = (socket, bucket, max, windowMs) => {
  const now = Date.now();
  const b = (socket.data.buckets = socket.data.buckets || {});
  const rec = b[bucket] && now - b[bucket].start < windowMs ? b[bucket] : (b[bucket] = { start: now, n: 0 });
  rec.n += 1;
  return rec.n <= max;
};

// Outsiders (meeting guests) only get the in-meeting subset: no chat, no org presence,
// no inviting, no host controls. Everything else is refused before the handler runs.
const GUEST_EVENTS = new Set([
  "chat:whoami", "call:join", "call:leave", "call:signal", "call:media-state",
  "sfu:init", "sfu:ready", "sfu:connect", "sfu:restart-ice", "sfu:produce", "sfu:producer-close", "sfu:consumer-resume", "sfu:view",
  "call:screen-share:start", "call:screen-share:stop", "call:net-report",
  "call:hand:raise", "call:hand:lower", "call:reaction",
  "meeting:state", "meeting:lobby-leave",
  // live extras guests may use: see the room's state, captions, Q&A, pulse, whiteboard (view only)
  "meeting:live:state", "meeting:caption", "meeting:speaking", "meeting:board:state",
  "meeting:qa:list", "meeting:qa:ask", "meeting:qa:upvote", "meeting:qa:delete", "meeting:pulse:send",
]);

const registerChatSocket = (io, socket) => {
  const isGuest = !!socket.data.isGuest;
  const actor = chat.toActor({ id: socket.data.id, recipientModel: socket.data.recipientModel, organisation_id: socket.data.organisation_id });
  socket.data.callRooms = new Set();

  // Lazily resolved once per socket (name/photo shown to other people in calls).
  let personPromise = null;
  const getPerson = () => {
    if (isGuest) {
      return Promise.resolve({
        key: actor.key, id: actor.id, model: "Guest", name: socket.data.guestName || "Guest",
        photo: "", role: "Guest", email: socket.data.guestEmail || "", isGuest: true,
      });
    }
    if (!personPromise) {
      personPromise = resolvePeople(actor.organisation_id, [{ model: actor.model, id: actor.id }]).then(
        (m) => m.get(actor.key) || { key: actor.key, id: actor.id, model: actor.model, name: "Unknown", photo: "" }
      );
    }
    return personPromise;
  };

  // Wraps a handler: swallow + report errors through the ack, never crash the process.
  const on = (event, handler) => {
    socket.on(event, async (payload, ack) => {
      if (typeof payload === "function") { ack = payload; payload = {}; }
      const reply = typeof ack === "function" ? ack : () => {};
      if (isGuest && !GUEST_EVENTS.has(event)) return reply({ ok: false, error: "Not available for guests.", code: "GUEST_FORBIDDEN" });
      try {
        const data = await handler(payload || {});
        reply({ ok: true, ...(data || {}) });
      } catch (err) {
        if (!err.statusCode) console.error(`[socket] ${event} failed:`, err);
        reply({ ok: false, error: err.statusCode ? err.message : "Something went wrong.", code: err.code });
      }
    });
  };

  // ----- presence -----
  if (!isGuest) {
    const flippedOnline = presence.add(actor.key, socket.id);
    // load my privacy choices first, so "hide my online status" is honoured from the very first broadcast
    presence.loadPrivacy([actor.key]).then(() => {
      if (flippedOnline) emitToOrganisation(actor.organisation_id, "presence:update", { key: actor.key, ...presence.publicState(actor.key) });
    });
  }
  // everything people sent me while I was away is now "delivered" (grey double tick for them)
  if (!isGuest) chat.markDeliveredForActor(actor).catch((err) => console.error("[socket] mark delivered failed:", err.message));
  // calls that started while this person was offline / reconnecting
  for (const room of isGuest ? [] : rooms.ringingFor(actor.key)) {
    socket.emit("call:incoming", {
      callId: room.callId, roomKey: room.roomKey, kind: room.kind, media: room.media, to: actor.key,
      conversationId: room.conversationId, conversationName: room.title || room.initiatorName || "",
      from: { key: room.initiatorKey, name: room.initiatorName || "", photo: room.initiatorPhoto || "" }, ringSeconds: calls.RING_SECONDS,
      startedAt: new Date(room.createdAt),
    });
  }

  // Who am I? (lets the client rebuild its identity even if it missed "socket:ready")
  on("chat:whoami", async () => ({ key: actor.key, model: actor.model, id: actor.id }));

  on("presence:query", async ({ keys }) => {
    const list = Array.isArray(keys) ? keys.filter((k) => typeof k === "string").slice(0, 200) : [];
    await presence.hydrate(list);
    return { presence: presence.snapshot(list, actor.key) };
  });

  // ----- chat -----
  on("chat:send", async ({ conversationId, text, replyTo, clientId, sticker, mentions }) => {
    if (!allow(socket, "send", 20, 10000)) throw Object.assign(new Error("You're sending messages too fast."), { statusCode: 429 });
    const { message } = await chat.sendMessage(actor, conversationId, { text, replyTo, clientId, sticker, mentions: Array.isArray(mentions) ? mentions : [] });
    return { message };
  });

  on("chat:read", async ({ conversationId }) => {
    await chat.markRead(actor, conversationId);
  });

  // Typing indicator. Membership is cached 60 s so a keystroke doesn't hit the DB.
  const memberCache = (socket.data.memberCache = new Map());
  const memberKeysOf = async (conversationId) => {
    const hit = memberCache.get(String(conversationId));
    if (hit && Date.now() - hit.at < 60000) return hit.keys;
    const conv = await chat.loadConversation(actor, conversationId);
    memberCache.set(String(conversationId), { keys: conv.participantKeys, at: Date.now() });
    if (memberCache.size > 200) memberCache.delete(memberCache.keys().next().value);
    return conv.participantKeys;
  };
  on("chat:typing", async ({ conversationId, isTyping }) => {
    if (!allow(socket, "typing", 30, 10000)) return;
    if (!presence.typingEnabled(actor.key)) return; // I turned the typing indicator off
    const keys = await memberKeysOf(conversationId);
    const person = await getPerson();
    chat.emitToKeys(keys.filter((k) => k !== actor.key), "chat:typing", {
      conversationId: String(conversationId), key: actor.key, name: person.name, isTyping: !!isTyping,
    });
  });

  // ----- calls: lifecycle -----
  on("call:start", async ({ conversationId, media }) => {
    const person = await getPerson();
    const { room, existing } = await calls.startConversationCall(actor, person, { conversationId, media });
    const joined = await calls.joinRoom(socket, actor, person, room.roomKey, { audio: true, video: room.media === "video" });
    return { ...joined, alreadyActive: existing };
  });

  on("call:join", async ({ roomKey, audio, video }) => {
    if (!roomKey) throw Object.assign(new Error("roomKey is required."), { statusCode: 400 });
    // a guest token is good for exactly one meeting
    if (isGuest && String(roomKey) !== `meeting:${socket.data.guestMeetingId}`) throw Object.assign(new Error("This invitation is for a different meeting."), { statusCode: 403, code: "GUEST_WRONG_MEETING" });
    return calls.joinRoom(socket, actor, await getPerson(), String(roomKey), { audio: audio !== false, video });
  });

  on("call:invite", async ({ roomKey, keys }) => {
    if (!allow(socket, "callInvite", 10, 10000)) throw Object.assign(new Error("You're inviting people too quickly."), { statusCode: 429 });
    return calls.inviteToGroupCall(socket, actor, await getPerson(), String(roomKey || ""), keys);
  });

  on("call:decline", async ({ roomKey, reason }) => {
    await calls.declineCall(actor, String(roomKey), reason === "busy" ? "busy" : "declined");
  });

  on("call:leave", async ({ roomKey }) => {
    await calls.leaveRoom(socket, String(roomKey), "hangup");
  });

  on("call:end", async ({ roomKey }) => {
    await calls.endForAll(socket, actor, String(roomKey));
  });

  // Is there a live call in this conversation? (powers the "Join call" banner)
  on("call:active", async ({ conversationId }) => {
    await chat.loadConversation(actor, conversationId);
    const room = rooms.get(rooms.conversationRoomKey(conversationId));
    return { call: room ? rooms.summary(room) : null };
  });

  // ----- calls: WebRTC signalling (server only relays; media goes peer-to-peer) -----
  on("call:signal", async ({ roomKey, to, data }) => {
    if (!allow(socket, "signal", 400, 10000)) throw Object.assign(new Error("Too many signalling messages."), { statusCode: 429 });
    const room = rooms.get(String(roomKey));
    if (!room || !room.peers.has(socket.id)) throw Object.assign(new Error("You are not in this call."), { statusCode: 403 });
    if (!room.peers.has(to)) throw Object.assign(new Error("That participant is no longer in the call."), { statusCode: 404 });
    if (!live.canSignal(room, socket.id, to)) throw Object.assign(new Error("You are in a different breakout room."), { statusCode: 403, code: "BREAKOUT_SEPARATED" });
    if (!data || typeof data !== "object" || JSON.stringify(data).length > MAX_SIGNAL_BYTES) {
      throw Object.assign(new Error("Invalid signal."), { statusCode: 400 });
    }
    io.to(to).emit("call:signal", { roomKey: room.roomKey, from: socket.id, key: actor.key, data });
  });

  // ----- calls: media server (mediasoup SFU). Audio / video go client <-> server, never peer-to-peer -----
  const inCall = (roomKey) => {
    const room = rooms.get(String(roomKey));
    if (!room || !room.peers.has(socket.id)) throw Object.assign(new Error("You are not in this call."), { statusCode: 403 });
    return room.roomKey;
  };
  const tooMany = () => Object.assign(new Error("Too many requests."), { statusCode: 429 });

  on("sfu:init", async ({ roomKey }) => {
    if (!allow(socket, "sfuinit", 10, 60000)) throw tooMany();
    // iceServers (STUN + TURN) are handed to the client so media still connects on networks that block UDP / odd ports.
    const media = await sfu.init(inCall(roomKey), socket.id);
    return { ...media, iceServers: getIceServers(actor.key) };
  });
  on("sfu:connect", async (p) => sfu.connectTransport(inCall(p.roomKey), socket.id, { transportId: String(p.transportId || ""), dtlsParameters: p.dtlsParameters }));
  on("sfu:restart-ice", async (p) => {
    if (!allow(socket, "sfuice", 20, 60000)) throw tooMany();
    return sfu.restartIce(inCall(p.roomKey), socket.id, { transportId: String(p.transportId || "") });
  });
  on("sfu:view", async (p) => sfu.setView(inCall(p.roomKey), socket.id, { maxVideos: p.maxVideos }));
  on("sfu:ready", async (p) => sfu.ready(inCall(p.roomKey), socket.id, { rtpCapabilities: p.rtpCapabilities }));

  // Network health sample from the client (about every 10 s while in a call), logged as ONE json line per sample:
  //   grep "[net-report]" in your node log. Set NET_REPORT_LOG=0 to switch it off.
  //   up = upload estimate (bps), rtt (ms), tp = connection path e.g. "relay/tcp", loss / jit = what the server saw of this
  //   user's audio, conceal = % of received audio that had to be faked (audible glitches), held = camera paused for weak upload.
  on("call:net-report", async (p) => {
    if (process.env.NET_REPORT_LOG === "0") return;
    if (!allow(socket, "netrep", 12, 60000)) return;
    const n = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null);
    const s = (v, len = 24) => String(v == null ? "" : v).slice(0, len);
    console.log("[net-report]", JSON.stringify({ u: s(actor.key, 40), r: s(p.roomKey, 48), up: n(p.upBps), rtt: n(p.rttMs), tp: s(p.path), loss: n(p.audioLossPct), jit: n(p.audioJitterMs), conceal: n(p.concealPct), held: !!p.uplinkHeld, low: !!p.lowBw, net: s(p.netType) }));
  });
  on("sfu:produce", async (p) => {
    if (!allow(socket, "sfuproduce", 30, 10000)) throw tooMany();
    return sfu.produce(inCall(p.roomKey), socket.id, { transportId: String(p.transportId || ""), kind: p.kind, rtpParameters: p.rtpParameters, appData: p.appData });
  });
  on("sfu:producer-close", async (p) => sfu.closeProducerById(inCall(p.roomKey), socket.id, { producerId: p.producerId }));
  on("sfu:consumer-resume", async (p) => {
    if (!allow(socket, "sfuresume", 300, 10000)) throw tooMany();
    return sfu.resumeConsumer(inCall(p.roomKey), socket.id, { consumerId: p.consumerId });
  });

  on("call:media-state", async ({ roomKey, audio, video, screen, weak }) => {
    const room = rooms.get(String(roomKey));
    const peer = room && room.peers.get(socket.id);
    if (!peer) throw Object.assign(new Error("You are not in this call."), { statusCode: 403 });
    if (typeof audio === "boolean") peer.audio = audio;
    if (typeof video === "boolean") peer.video = video;
    if (typeof screen === "boolean") peer.screen = screen;
    if (typeof weak === "boolean") peer.weak = weak; // sender's upload is weak: camera is switched off automatically
    socket.to(`call:${room.roomKey}`).emit("call:media-state", { roomKey: room.roomKey, socketId: socket.id, key: actor.key, audio: peer.audio, video: peer.video, screen: peer.screen, weak: !!peer.weak });
  });

  // One presenter at a time. The share itself is just another video track the
  // client adds to its peer connections; the server only arbitrates who may.
  on("call:screen-share:start", async ({ roomKey }) => {
    const room = rooms.get(String(roomKey));
    const peer = room && room.peers.get(socket.id);
    if (!peer) throw Object.assign(new Error("You are not in this call."), { statusCode: 403 });
    controls.assertCanShare(room, actor.key);
    if (room.presenterSocketId && room.presenterSocketId !== socket.id) {
      const cur = room.peers.get(room.presenterSocketId);
      throw Object.assign(new Error(`${cur ? cur.name : "Someone"} is already sharing their screen.`), { statusCode: 409, code: "SHARE_IN_USE" });
    }
    room.presenterSocketId = socket.id;
    peer.screen = true;
    io.to(`call:${room.roomKey}`).emit("call:screen-share", { roomKey: room.roomKey, socketId: socket.id, key: actor.key, name: peer.name, sharing: true });
  });

  on("call:screen-share:stop", async ({ roomKey }) => {
    const room = rooms.get(String(roomKey));
    const peer = room && room.peers.get(socket.id);
    if (!peer) return;
    peer.screen = false;
    if (room.presenterSocketId === socket.id) {
      room.presenterSocketId = null;
      io.to(`call:${room.roomKey}`).emit("call:screen-share", { roomKey: room.roomKey, socketId: socket.id, key: actor.key, name: peer.name, sharing: false });
    }
  });

  // ----- calls: host controls -----
  on("call:kick", async ({ roomKey, socketId }) => {
    await calls.kickPeer(socket, actor, String(roomKey), String(socketId));
  });

  on("call:mute-request", async ({ roomKey, socketId }) => {
    const room = rooms.get(String(roomKey));
    if (!room) throw Object.assign(new Error("This call has ended."), { statusCode: 404 });
    calls.assertModerator(room, socket, actor);
    if (!room.peers.has(socketId)) throw Object.assign(new Error("That participant is not in the call."), { statusCode: 404 });
    io.to(socketId).emit("call:mute-request", { roomKey: room.roomKey, by: actor.key });
  });

  // ----- meeting: hands, reactions, lobby, host controls -----
  const meetingRoom = (roomKey) => controls.requireMeetingRoom(roomKey);
  const anyRoom = (roomKey) => controls.requireRoom(roomKey);

  on("call:hand:raise", async ({ roomKey }) => controls.raiseHand(anyRoom(roomKey), socket, actor));

  on("call:hand:lower", async ({ roomKey, key }) => controls.lowerHand(anyRoom(roomKey), socket, actor, key));

  on("call:hand:lower-all", async ({ roomKey }) => controls.lowerAllHands(anyRoom(roomKey), socket, actor));

  on("call:reaction", async ({ roomKey, emoji }) => {
    if (!allow(socket, "reaction", 12, 10000)) throw Object.assign(new Error("You're reacting too fast."), { statusCode: 429 });
    controls.sendReaction(anyRoom(roomKey), socket, actor, String(emoji || ""));
  });

  on("meeting:state", async ({ roomKey }) => {
    const room = meetingRoom(roomKey);
    if (!room.peers.has(socket.id)) throw Object.assign(new Error("You are not in this call."), { statusCode: 403 });
    return { state: controls.liveState(room, { forModerator: rooms.isModerator(room, actor.key) }) };
  });

  on("meeting:lobby-leave", async ({ roomKey }) => {
    controls.leaveLobby(rooms.get(String(roomKey)), socket);
  });

  on("meeting:lobby-admit", async ({ roomKey, socketId, all }) => controls.admit(meetingRoom(roomKey), socket, actor, { socketId: socketId ? String(socketId) : null, all: !!all }));

  on("meeting:lobby-deny", async ({ roomKey, socketId, all, block }) => controls.deny(meetingRoom(roomKey), socket, actor, { socketId: socketId ? String(socketId) : null, all: !!all, block: !!block }));

  on("meeting:lock", async ({ roomKey, locked }) => controls.setLocked(meetingRoom(roomKey), socket, actor, locked !== false));

  on("meeting:settings", async ({ roomKey, settings }) => {
    const next = await controls.updateSettingsFromSocket(meetingRoom(roomKey), socket, actor, settings);
    return { settings: next };
  });

  on("meeting:set-cohost", async ({ roomKey, key, cohost }) => controls.setCoHost(meetingRoom(roomKey), socket, actor, key, cohost !== false));

  on("call:mute-all", async ({ roomKey }) => controls.muteAll(anyRoom(roomKey), socket, actor));

  on("call:screen-share:force-stop", async ({ roomKey }) => controls.stopShareByHost(anyRoom(roomKey), socket, actor));

  // ----- meeting live extras: breakouts, whiteboard, captions, Q&A, pulse, wheel, kudos, timer, agenda ... -----
  // (all logic in utils/chat/meetingLive.service.js; every one of these only works inside a scheduled meeting)
  const tooFast = (msg = "Slow down a little.") => Object.assign(new Error(msg), { statusCode: 429 });
  const L = (fn) => async ({ roomKey, ...rest }) => fn(String(roomKey || ""), socket, actor, rest);

  on("meeting:live:state", L(live.liveState));
  on("meeting:flags", L(live.setFlags));
  on("meeting:spotlight", L(live.spotlight));
  on("meeting:recording", L(live.setRecording));
  on("meeting:burst", L(live.burst));

  on("meeting:timer:start", L(live.timerStart));
  on("meeting:timer:control", L(live.timerControl));

  on("meeting:agenda:set", L(live.agendaSet));
  on("meeting:agenda:advance", L(live.agendaAdvance));

  on("meeting:pulse:start", L(live.pulseStart));
  on("meeting:pulse:send", async (p) => { if (!allow(socket, "pulse", 10, 10000)) throw tooFast(); return live.pulseSend(String(p.roomKey || ""), socket, actor, { score: p.score }); });
  on("meeting:pulse:stop", L(live.pulseStop));

  on("meeting:wheel:spin", L(live.wheelSpin));

  on("meeting:breakout:create", L(live.breakoutCreate));
  on("meeting:breakout:join", L(live.breakoutJoin));
  on("meeting:breakout:leave", L(live.breakoutLeave));
  on("meeting:breakout:move", L(live.breakoutMove));
  on("meeting:breakout:broadcast", L(live.breakoutBroadcast));
  on("meeting:breakout:help", async (p) => { if (!allow(socket, "bohelp", 3, 30000)) throw tooFast(); return live.breakoutHelp(String(p.roomKey || ""), socket, actor, { text: p.text }); });
  on("meeting:breakout:close", L(live.breakoutClose));

  on("meeting:board:state", L(live.boardState));
  on("meeting:board:stroke", async (p) => { if (!allow(socket, "stroke", 150, 10000)) throw tooFast(); return live.boardStroke(String(p.roomKey || ""), socket, actor, { stroke: p.stroke }); });
  on("meeting:board:undo", async (p) => { if (!allow(socket, "boardundo", 20, 10000)) throw tooFast(); return live.boardUndo(String(p.roomKey || ""), socket, actor, {}); });
  on("meeting:board:clear", L(live.boardClear));
  on("meeting:board:view", L(live.boardView));

  on("meeting:caption", async (p) => { if (!allow(socket, "caption", 40, 10000)) throw tooFast(); return live.caption(String(p.roomKey || ""), socket, actor, { text: p.text, final: p.final, lang: p.lang }); });
  on("meeting:speaking", async (p) => { if (!allow(socket, "speaking", 30, 10000)) return {}; return live.speaking(String(p.roomKey || ""), socket, actor, { speaking: p.speaking }); });
  on("meeting:talktime", L(live.talkTime));

  on("meeting:decision:add", L(live.decisionAdd));
  on("meeting:decision:remove", L(live.decisionRemove));

  on("meeting:kudos:give", async (p) => { if (!allow(socket, "kudos", 8, 60000)) throw tooFast("Easy there - too many kudos at once."); return live.kudosGive(String(p.roomKey || ""), socket, actor, { toKey: p.toKey, message: p.message, badge: p.badge }); });

  on("meeting:qa:list", L(live.qaList));
  on("meeting:qa:ask", async (p) => { if (!allow(socket, "qaask", 6, 60000)) throw tooFast("You are asking too many questions at once."); return live.qaAsk(String(p.roomKey || ""), socket, actor, { text: p.text, anonymous: p.anonymous }); });
  on("meeting:qa:upvote", async (p) => { if (!allow(socket, "qaup", 30, 10000)) throw tooFast(); return live.qaUpvote(String(p.roomKey || ""), socket, actor, { id: p.id }); });
  on("meeting:qa:answer", L(live.qaAnswer));
  on("meeting:qa:pin", L(live.qaPin));
  on("meeting:qa:delete", L(live.qaDelete));

  // ----- disconnect: leave every call, flip presence -----
  socket.on("disconnect", async (reason) => {
    controls.leaveAllLobbies(socket);
    // why did the socket die? ("ping timeout", "transport close", "transport error"...) - the key to weak-network debugging
    if (socket.data.callRooms && socket.data.callRooms.size) console.log(`[net] ${actor.key} socket closed while in a call: reason=${reason}`);
    // Do NOT drop the person from the call the moment their socket dies (weak network = "kicked").
    // They keep their place for a grace period and are swapped in place when they reconnect.
    try {
      calls.scheduleLeaveOnDisconnect(socket, actor.key);
    } catch (err) {
      console.error("[socket] schedule leave failed:", err.message);
    }
    if (!isGuest && presence.remove(actor.key, socket.id)) {
      emitToOrganisation(actor.organisation_id, "presence:update", { key: actor.key, ...presence.publicState(actor.key) });
    }
  });
};

module.exports = { registerChatSocket };