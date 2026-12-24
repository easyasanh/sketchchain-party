import {
  ref,
  set,
  remove,
  onChildAdded,
  onValue,
  onDisconnect,
} from 'firebase/database';
import { db, sanitizeForRtdb } from './firebaseConfig';
import { clearLobbyLaunch, LOBBY_URL } from './lobbyHandoff';

export { LOBBY_URL };

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class HostNetwork {
  constructor({ roomCode, onReady, onError, onPlayerMessage, onPlayerDisconnect }) {
    this.roomCode = roomCode.toUpperCase().trim();
    this.roomPath = `rooms_sketchchain/${this.roomCode}`;
    this.onReady = onReady;
    this.onError = onError;
    this.onPlayerMessage = onPlayerMessage;
    this.onPlayerDisconnect = onPlayerDisconnect;

    this.destroyed = false;
    this.unsubs = [];
    this.knownOnline = new Set();

    this._init();
  }

  async _init() {
    try {
      const metaRef = ref(db, `${this.roomPath}/meta`);
      const viewsRef = ref(db, `${this.roomPath}/views`);
      const inboxRef = ref(db, `${this.roomPath}/inbox`);
      const presenceRef = ref(db, `${this.roomPath}/presence`);

      // Clear stale views WITHOUT wiping inbox so early-arriving phones are never dropped!
      await remove(viewsRef).catch(() => {});

      // Write fresh meta (createdAt change also prompts waiting clients to auto-rejoin)
      await set(metaRef, {
        roomCode: this.roomCode,
        game: 'sketchchain',
        hostOnline: true,
        createdAt: Date.now(),
      });

      onDisconnect(metaRef).update({ hostOnline: false }).catch(() => {});

      if (this.destroyed) return;
      this.onReady?.(this.roomCode);

      // Listen for incoming player messages (JOIN, ACTION)
      const unsubInbox = onChildAdded(
        inboxRef,
        (snap) => {
          if (this.destroyed) return;
          const msg = snap.val();
          remove(snap.ref).catch(() => {});
          if (!msg || typeof msg !== 'object') return;
          if (msg.playerId) {
            this.knownOnline.add(msg.playerId);
          }
          this.onPlayerMessage?.(msg.playerId, msg);
        },
        (err) => {
          if (!this.destroyed) this.onError?.(err);
        }
      );
      this.unsubs.push(unsubInbox);

      // Track live presence disconnects
      const unsubPresence = onValue(presenceRef, (snap) => {
        if (this.destroyed) return;
        const map = snap.val() || {};
        for (const [playerId, isOnline] of Object.entries(map)) {
          if (isOnline === false && this.knownOnline.has(playerId)) {
            this.knownOnline.delete(playerId);
            this.onPlayerDisconnect?.(playerId);
          } else if (isOnline === true) {
            this.knownOnline.add(playerId);
          }
        }
      });
      this.unsubs.push(unsubPresence);
    } catch (err) {
      if (!this.destroyed) this.onError?.(err);
    }
  }

  sendToPlayer(playerId, payload) {
    if (this.destroyed || !playerId) return;
    const viewRef = ref(db, `${this.roomPath}/views/${playerId}`);
    set(viewRef, sanitizeForRtdb(payload)).catch(() => {});
  }

  async returnAllToLobby(playerIds, lang = 'en') {
    await clearLobbyLaunch(this.roomCode);
    const promises = (playerIds || []).map((pid) => {
      const viewRef = ref(db, `${this.roomPath}/views/${pid}`);
      return set(
        viewRef,
        sanitizeForRtdb({
          type: 'RETURN_LOBBY',
          lobbyUrl: LOBBY_URL,
          roomCode: this.roomCode,
          ts: Date.now(),
        })
      ).catch(() => {});
    });
    await Promise.all(promises);
    if (window.self !== window.top) {
      window.parent.postMessage({ type: 'HARIZ_RETURN_LOBBY' }, '*');
      return;
    }
    await new Promise((r) => setTimeout(r, 400));
    window.location.href = `${LOBBY_URL}/?host=1&room=${encodeURIComponent(this.roomCode)}&lang=${encodeURIComponent(lang)}`;
  }

  kickPlayer(playerId) {
    if (!playerId) return;
    const viewRef = ref(db, `${this.roomPath}/views/${playerId}`);
    set(viewRef, { type: 'KICKED', ts: Date.now() }).catch(() => {});
    this.knownOnline.delete(playerId);
  }

  destroy() {
    this.destroyed = true;
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // Ignore
      }
    }
    this.unsubs = [];
    const metaRef = ref(db, `${this.roomPath}/meta`);
    set(metaRef, { roomCode: this.roomCode, game: 'sketchchain', hostOnline: false }).catch(() => {});
  }
}
