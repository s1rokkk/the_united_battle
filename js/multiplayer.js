import { initSupabase } from "./supabaseClient.js";

/**
 * Matches two players in a Supabase Realtime Presence channel for up to 20 seconds.
 * If no opponent appears in time (or Supabase is unconfigured), falls back to bot mode.
 */
export function findMatchOrBot({
  userId,
  username = "Player",
  mode = "drop",
  timeoutMs = 20000,
  onTick = null,
  onMatched = null,
  onBotFallback = null,
  onStatus = null
}) {
  let lobbyChannel = null;
  let settled = false;
  let remaining = Math.max(1, Math.round(timeoutMs / 1000));

  const cleanup = async () => {
    clearInterval(countdown);
    clearTimeout(timer);
    if (lobbyChannel) {
      try {
        await lobbyChannel.unsubscribe();
      } catch {}
      lobbyChannel = null;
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

  (async () => {
    onStatus?.("connecting");
    const sb = await initSupabase();
    if (!sb) {
      return finishWithBot("offline");
    }

    lobbyChannel = sb.channel(`ub_mm_${mode}`, {
      config: { presence: { key: userId } }
    });

    lobbyChannel.on("presence", { event: "sync" }, () => {
      if (settled) return;
      const presence = lobbyChannel.presenceState();
      const peers = Object.keys(presence).filter((id) => id !== userId);
      if (peers.length === 0) return;

      const opponentId = peers.sort()[0];
      const peerMeta = presence[opponentId]?.[0] || {};
      const roomId = [userId, opponentId].sort().join("__");

      settled = true;
      cleanup().then(() => {
        onMatched?.({
          roomId,
          opponentId,
          opponentName: peerMeta.username || "Opponent",
          isBot: false
        });
      });
    });

    lobbyChannel.subscribe(async (status) => {
      if (settled) return;
      if (status === "SUBSCRIBED") {
        onStatus?.("searching");
        await lobbyChannel.track({
          userId,
          username,
          joinedAt: Date.now()
        });
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        await finishWithBot("channel_error");
      }
    });
  })();

  return {
    cancel: async () => {
      settled = true;
      await cleanup();
    },
    forceBot: () => finishWithBot("manual")
  };
}

/**
 * Creates a Realtime Broadcast room for exchanging live hits & scores during a match.
 */
export async function joinMatchRoom(roomId, { onHit, onScore, onLeave } = {}) {
  const sb = await initSupabase();
  if (!sb || !roomId) return null;

  const room = sb.channel(`ub_room_${roomId}`, {
    config: { broadcast: { self: false } }
  });

  room
    .on("broadcast", { event: "hit" }, (msg) => onHit?.(msg.payload))
    .on("broadcast", { event: "score" }, (msg) => onScore?.(msg.payload))
    .on("broadcast", { event: "leave" }, (msg) => onLeave?.(msg.payload));

  await room.subscribe();

  return {
    sendHit: (payload) => room.send({ type: "broadcast", event: "hit", payload }),
    sendScore: (payload) => room.send({ type: "broadcast", event: "score", payload }),
    sendLeave: (payload) => room.send({ type: "broadcast", event: "leave", payload }),
    leave: async () => {
      try {
        await room.unsubscribe();
      } catch {}
    }
  };
}
