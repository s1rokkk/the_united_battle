import { initSupabase } from "./supabaseClient.js";

/**
 * Reliable 2-player online matchmaking over Supabase Realtime (Presence + Broadcast handshake).
 * Waits up to timeoutMs (30s) for a real opponent. Only falls back to Stage Bot after 30s.
 */
export function findMatchOrBot({
  userId,
  username = "Player",
  avatarUrl = "",
  mode = "drop",
  timeoutMs = 30000,
  onTick = null,
  onMatched = null,
  onBotFallback = null,
  onStatus = null
}) {
  let lobbyChannel = null;
  let settled = false;
  let hasTracked = false;
  let inviteSentAt = 0;
  let seenPeerSince = 0;
  let remaining = Math.max(1, Math.round(timeoutMs / 1000));

  // Unique per-search peerId so two devices or even two tabs never collide or self-filter
  const randSuffix = Math.random().toString(36).slice(2, 9);
  const peerId = `${String(userId || "u").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24)}__${randSuffix}`;

  let pollInterval = null;

  const cleanup = async () => {
    clearInterval(countdown);
    clearInterval(pollInterval);
    clearTimeout(timer);
    if (lobbyChannel) {
      const ch = lobbyChannel;
      lobbyChannel = null;
      try {
        await ch.untrack();
      } catch {}
      try {
        await ch.unsubscribe();
      } catch {}
    }
  };

  const finishWithBot = async (reason = "timeout") => {
    if (settled) return;
    settled = true;
    await cleanup();
    onBotFallback?.({ reason, isBot: true });
  };

  const countdown = setInterval(() => {
    if (settled) return;
    remaining = Math.max(0, remaining - 1);
    onTick?.(remaining);
  }, 1000);

  const timer = setTimeout(() => finishWithBot("timeout"), timeoutMs);

  const tryProposeMatch = () => {
    if (settled || !hasTracked || !lobbyChannel) return;
    const presence = lobbyChannel.presenceState();
    const peers = Object.keys(presence).filter((id) => id !== peerId).sort();
    if (!peers.length) {
      seenPeerSince = 0;
      return;
    }

    const now = Date.now();
    if (!seenPeerSince) seenPeerSince = now;

    const opponentId = peers[0];
    // Deterministic proposer: smaller peerId sends match_invite immediately.
    // Safety net: if larger peerId sees opponent for > 2.5s without receiving an invite, propose anyway.
    const shouldPropose = peerId < opponentId || (now - seenPeerSince > 2500);
    if (!shouldPropose) return;
    if (now - inviteSentAt < 1100) return;

    inviteSentAt = now;
    const roomId = [peerId, opponentId].sort().join("__");
    lobbyChannel.send({
      type: "broadcast",
      event: "match_invite",
      payload: {
        roomId,
        fromPeerId: peerId,
        fromName: username,
        fromAvatar: avatarUrl,
        toPeerId: opponentId
      }
    }).catch(() => {});
  };

  (async () => {
    onStatus?.("connecting");
    const sb = await initSupabase();
    if (!sb) {
      return finishWithBot("offline");
    }

    lobbyChannel = sb.channel(`ub_mm_${mode}`, {
      config: {
        presence: { key: peerId },
        broadcast: { self: false, ack: true }
      }
    });

    lobbyChannel
      .on("presence", { event: "sync" }, () => tryProposeMatch())
      .on("presence", { event: "join" }, () => tryProposeMatch())
      .on("broadcast", { event: "match_invite" }, async ({ payload }) => {
        if (settled || !payload || payload.toPeerId !== peerId) return;
        settled = true;
        try {
          await lobbyChannel?.send({
            type: "broadcast",
            event: "match_accept",
            payload: {
              roomId: payload.roomId,
              fromPeerId: peerId,
              fromName: username,
              fromAvatar: avatarUrl,
              toPeerId: payload.fromPeerId
            }
          });
        } catch {}
        // Brief delay so match_accept flushes before leaving lobby channel
        setTimeout(async () => {
          await cleanup();
          onMatched?.({
            roomId: payload.roomId,
            opponentId: payload.fromPeerId,
            opponentName: payload.fromName || "Opponent",
            opponentAvatar: payload.fromAvatar || "",
            peerId,
            isHost: false,
            isBot: false
          });
        }, 220);
      })
      .on("broadcast", { event: "match_accept" }, async ({ payload }) => {
        if (settled || !payload || payload.toPeerId !== peerId) return;
        settled = true;
        await cleanup();
        onMatched?.({
          roomId: payload.roomId,
          opponentId: payload.fromPeerId,
          opponentName: payload.fromName || "Opponent",
          opponentAvatar: payload.fromAvatar || "",
          peerId,
          isHost: true,
          isBot: false
        });
      });

    lobbyChannel.subscribe(async (status) => {
      if (settled) return;
      if (status === "SUBSCRIBED") {
        onStatus?.("searching");
        try {
          await lobbyChannel.track({
            peerId,
            userId,
            username,
            joinedAt: Date.now()
          });
          hasTracked = true;
          tryProposeMatch();
          pollInterval = setInterval(tryProposeMatch, 1200);
        } catch {
          await finishWithBot("track_error");
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        await finishWithBot("channel_error");
      }
    });
  })();

  return {
    cancel: async () => {
      settled = true;
      await cleanup();
    }
  };
}

/**
 * Joins a synchronized Realtime match room, awaiting actual SUBSCRIBED status
 * before resolving so early broadcasts are never lost.
 */
export async function joinMatchRoom(
  roomId,
  { peerId = "", username = "Player", onPick, onHit, onRoundDone, onFinalScore, onRoundSetup, onBuzz, onDraftReady, onDraftPlay, onLeave } = {}
) {
  const sb = await initSupabase();
  if (!sb || !roomId) return null;

  const myKey = peerId || `p_${Math.random().toString(36).slice(2, 9)}`;
  let leftNotified = false;
  let leavingSelf = false;

  const room = sb.channel(`ub_room_${roomId}`, {
    config: {
      presence: { key: myKey },
      broadcast: { self: false, ack: false }
    }
  });

  room
    .on("broadcast", { event: "pick" }, (msg) => onPick?.(msg.payload))
    .on("broadcast", { event: "hit" }, (msg) => onHit?.(msg.payload))
    .on("broadcast", { event: "round_done" }, (msg) => onRoundDone?.(msg.payload))
    .on("broadcast", { event: "final_score" }, (msg) => onFinalScore?.(msg.payload))
    .on("broadcast", { event: "round_setup" }, (msg) => onRoundSetup?.(msg.payload))
    .on("broadcast", { event: "buzz" }, (msg) => onBuzz?.(msg.payload))
    .on("broadcast", { event: "draft_ready" }, (msg) => onDraftReady?.(msg.payload))
    .on("broadcast", { event: "draft_play" }, (msg) => onDraftPlay?.(msg.payload))
    .on("broadcast", { event: "leave" }, (msg) => {
      if (!leftNotified && !leavingSelf) {
        leftNotified = true;
        onLeave?.(msg.payload || { reason: "left" });
      }
    })
    .on("presence", { event: "leave" }, ({ key }) => {
      if (key && key !== myKey && !leftNotified && !leavingSelf) {
        leftNotified = true;
        onLeave?.({ reason: "disconnected", key });
      }
    });

  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      resolve();
    };
    const guard = setTimeout(finish, 4500);
    room.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try {
          await room.track({ peerId: myKey, username, at: Date.now() });
        } catch {}
        finish();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish();
      }
    });
  });

  const safeSend = (event, payload) => {
    try {
      return room.send({ type: "broadcast", event, payload });
    } catch {
      return Promise.resolve();
    }
  };

  return {
    sendPick: (payload) => safeSend("pick", payload),
    sendHit: (payload) => safeSend("hit", payload),
    sendRoundDone: (payload) => safeSend("round_done", payload),
    sendFinalScore: (payload) => safeSend("final_score", payload),
    sendRoundSetup: (payload) => safeSend("round_setup", payload),
    sendBuzz: (payload) => safeSend("buzz", payload),
    sendDraftReady: (payload) => safeSend("draft_ready", payload),
    sendDraftPlay: (payload) => safeSend("draft_play", payload),
    sendLeave: (payload) => safeSend("leave", payload || { username }),
    leave: async () => {
      leavingSelf = true;
      try { await room.untrack(); } catch {}
      try { await room.unsubscribe(); } catch {}
    }
  };
}
