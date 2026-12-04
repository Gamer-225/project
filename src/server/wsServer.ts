import type http from 'http';
import {WebSocket, WebSocketServer} from 'ws';
import {EphemeralRateLimiter} from './rateLimit.ts';
import {
  ALLOWED_EXPIRATION_SECONDS,
  type RamRoomStore,
  type RelayedCipherEnvelope,
} from './roomStore.ts';

interface SocketBinding {
  roomCode: string;
  participantId: string;
  limiter: EphemeralRateLimiter;
}

const MAX_WS_PAYLOAD_BYTES = 48 * 1024;
const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{4,64}$/;
const SAFE_CODE_REGEX = /^[A-Z0-9-]{6,24}$/;
const SAFE_BASE64_REGEX = /^[A-Za-z0-9+/=_-]{8,16384}$/;

function safeSend(ws: WebSocket | null, payload: unknown): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return false;
  }
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function broadcastRoomState(store: RamRoomStore, roomCode: string): void {
  const room = store.getRoom(roomCode);
  if (!room) return;
  const participants = store.listPublicParticipants(room);
  for (const member of room.participants.values()) {
    safeSend(member.ws, {
      type: 'room:state',
      roomCode: room.roomCode,
      expiresAt: room.expiresAt,
      defaultMessageTtlSeconds: room.defaultMessageTtlSeconds,
      participants,
    });
  }
}

export function attachWebSocketRelay(
  httpServer: http.Server,
  store: RamRoomStore,
  allowedOrigins: string[],
  isProduction: boolean,
) {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const bindings = new WeakMap<WebSocket, SocketBinding>();
  const connectionLimiter = new EphemeralRateLimiter({windowMs: 60_000, maxRequests: 60});

  // Keepalive ping + expired room cleanup sweeper every 5 seconds
  const sweepTimer = setInterval(() => {
    const expiredRooms = store.sweepExpired();
    for (const {sockets} of expiredRooms) {
      for (const sock of sockets) {
        safeSend(sock, {type: 'room:expired'});
        sock.close(4001, 'Room expired');
      }
    }
  }, 5000);

  const heartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(sweepTimer);
    clearInterval(heartbeatTimer);
  });

  wss.on('connection', (ws, req) => {
    const remoteKey = req.socket.remoteAddress || 'unknown';
    if (!connectionLimiter.consume(remoteKey).allowed) {
      ws.close(1008, 'Rate limit exceeded');
      return;
    }

    // Strict origin verification in production
    const origin = req.headers.origin;
    if (isProduction && origin && allowedOrigins.length > 0 && !allowedOrigins.includes(origin)) {
      ws.close(1008, 'Origin not permitted');
      return;
    }

    const frameLimiter = new EphemeralRateLimiter({windowMs: 10_000, maxRequests: 50});

    ws.on('message', (rawData) => {
      if (!frameLimiter.consume('socket').allowed) {
        safeSend(ws, {type: 'error', code: 'RATE_LIMITED', message: 'Message rate exceeded'});
        return;
      }

      let message: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        message = JSON.parse(text) as Record<string, unknown>;
      } catch {
        safeSend(ws, {type: 'error', code: 'INVALID_JSON', message: 'Malformed payload'});
        return;
      }

      const type = typeof message.type === 'string' ? message.type : '';

      if (type === 'room:join') {
        const roomCode =
          typeof message.roomCode === 'string' ? message.roomCode.trim().toUpperCase() : '';
        const inviteToken =
          typeof message.inviteToken === 'string' ? message.inviteToken.trim() : '';
        const participantId =
          typeof message.participantId === 'string' ? message.participantId.trim() : '';
        const alias =
          typeof message.alias === 'string' && message.alias.trim()
            ? message.alias.trim().slice(0, 24)
            : 'Anonymous';
        const identityPublicKey =
          typeof message.identityPublicKey === 'string' ? message.identityPublicKey : '';
        const ecdhPublicKey =
          typeof message.ecdhPublicKey === 'string' ? message.ecdhPublicKey : '';
        const keySignature =
          typeof message.keySignature === 'string' ? message.keySignature : '';
        const safetyFingerprint =
          typeof message.safetyFingerprint === 'string' ? message.safetyFingerprint : '';

        if (
          !SAFE_CODE_REGEX.test(roomCode) ||
          !SAFE_ID_REGEX.test(participantId) ||
          !identityPublicKey ||
          !ecdhPublicKey ||
          !keySignature ||
          !safetyFingerprint
        ) {
          safeSend(ws, {
            type: 'error',
            code: 'INVALID_JOIN',
            message: 'Missing or invalid session credentials',
          });
          return;
        }

        const room = store.validateRoomAccess(roomCode, inviteToken);
        if (!room) {
          safeSend(ws, {
            type: 'error',
            code: 'UNAUTHORIZED_ROOM',
            message: 'Room does not exist, has expired, or invitation token is invalid',
          });
          return;
        }

        const joinResult = store.upsertParticipant(room, {
          participantId,
          alias,
          identityPublicKey,
          ecdhPublicKey,
          keySignature,
          safetyFingerprint,
          ws,
        });

        if (!joinResult.ok) {
          safeSend(ws, {
            type: 'error',
            code: 'ROOM_FULL',
            message: joinResult.reason ?? 'Room capacity reached',
          });
          return;
        }

        bindings.set(ws, {
          roomCode: room.roomCode,
          participantId,
          limiter: frameLimiter,
        });

        safeSend(ws, {
          type: 'room:joined',
          roomCode: room.roomCode,
          expiresAt: room.expiresAt,
          defaultMessageTtlSeconds: room.defaultMessageTtlSeconds,
          participants: joinResult.participants,
        });

        // Deliver any transient queued ciphertext envelopes addressed to this participant
        const pending = store.popPendingForRecipient(room, participantId);
        for (const envelope of pending) {
          safeSend(ws, {type: 'cipher:deliver', envelope});
        }

        broadcastRoomState(store, room.roomCode);
        return;
      }

      const binding = bindings.get(ws);
      if (!binding) {
        safeSend(ws, {
          type: 'error',
          code: 'NOT_AUTHENTICATED',
          message: 'Join a valid room before transmitting envelopes',
        });
        return;
      }

      const room = store.getRoom(binding.roomCode);
      if (!room) {
        safeSend(ws, {type: 'room:expired'});
        ws.close(4001, 'Room expired');
        return;
      }

      if (type === 'cipher:send') {
        const messageId = typeof message.messageId === 'string' ? message.messageId.trim() : '';
        const recipientId =
          typeof message.recipientId === 'string' ? message.recipientId.trim() : '';
        const senderRatchetPublicKey =
          typeof message.senderRatchetPublicKey === 'string'
            ? message.senderRatchetPublicKey
            : '';
        const iv = typeof message.iv === 'string' ? message.iv : '';
        const ciphertext = typeof message.ciphertext === 'string' ? message.ciphertext : '';
        const counter = typeof message.counter === 'number' ? message.counter : -1;
        const previousCounter =
          typeof message.previousCounter === 'number' ? message.previousCounter : 0;
        const ttlSeconds =
          typeof message.ttlSeconds === 'number' && ALLOWED_EXPIRATION_SECONDS.has(message.ttlSeconds)
            ? message.ttlSeconds
            : room.defaultMessageTtlSeconds;
        const sentAt = typeof message.sentAt === 'number' ? message.sentAt : Date.now();
        const expiresAt =
          typeof message.expiresAt === 'number'
            ? Math.min(message.expiresAt, room.expiresAt)
            : Math.min(Date.now() + ttlSeconds * 1000, room.expiresAt);

        // Enforce strict ciphertext-only relay: reject invalid fields or non-positive counters
        if (
          !SAFE_ID_REGEX.test(messageId) ||
          !SAFE_ID_REGEX.test(recipientId) ||
          !senderRatchetPublicKey ||
          !SAFE_BASE64_REGEX.test(iv) ||
          !SAFE_BASE64_REGEX.test(ciphertext) ||
          !Number.isInteger(counter) ||
          counter < 0 ||
          !Number.isInteger(previousCounter) ||
          previousCounter < 0
        ) {
          safeSend(ws, {
            type: 'error',
            code: 'INVALID_ENVELOPE',
            message: 'Encrypted envelope format rejected',
          });
          return;
        }

        // Reject plaintext property leaks if a modified client ever attempts to attach them
        if ('plaintext' in message || 'body' in message || 'text' in message) {
          safeSend(ws, {
            type: 'error',
            code: 'PLAINTEXT_FORBIDDEN',
            message: 'Server relay only accepts encrypted ciphertext envelopes',
          });
          return;
        }

        const recipient = room.participants.get(recipientId);
        if (!recipient) {
          safeSend(ws, {
            type: 'error',
            code: 'UNKNOWN_RECIPIENT',
            message: 'Target participant is not in this room',
          });
          return;
        }

        const nonceKey = `${binding.participantId}:${recipientId}:${messageId}:${counter}`;
        if (!store.recordNonceIfFresh(room, nonceKey)) {
          safeSend(ws, {
            type: 'error',
            code: 'REPLAY_DETECTED',
            message: 'Duplicate message counter or identifier rejected',
          });
          return;
        }

        const envelope: RelayedCipherEnvelope = {
          messageId,
          roomCode: room.roomCode,
          senderId: binding.participantId,
          recipientId,
          senderRatchetPublicKey,
          counter,
          previousCounter,
          iv,
          ciphertext,
          ttlSeconds,
          sentAt,
          expiresAt,
        };

        const deliveredNow = safeSend(recipient.ws, {
          type: 'cipher:deliver',
          envelope,
        });

        if (!deliveredNow) {
          // Hold temporarily in RAM only during brief reconnects inside room lifetime
          store.queueTransientEnvelope(room, envelope);
        }

        safeSend(ws, {
          type: 'cipher:relayed',
          messageId,
          recipientId,
          queued: !deliveredNow,
        });
        return;
      }

      if (type === 'cipher:ack') {
        const messageId = typeof message.messageId === 'string' ? message.messageId.trim() : '';
        const senderId = typeof message.senderId === 'string' ? message.senderId.trim() : '';
        if (!SAFE_ID_REGEX.test(messageId) || !SAFE_ID_REGEX.test(senderId)) {
          return;
        }

        store.purgeEnvelope(room, messageId, binding.participantId);
        const sender = room.participants.get(senderId);
        if (sender) {
          safeSend(sender.ws, {
            type: 'cipher:ack',
            messageId,
            recipientId: binding.participantId,
            acknowledgedAt: Date.now(),
          });
        }
        return;
      }

      if (type === 'room:leave') {
        store.removeParticipant(room.roomCode, binding.participantId);
        bindings.delete(ws);
        broadcastRoomState(store, room.roomCode);
        ws.close(1000, 'Left room');
        return;
      }

      if (type === 'room:destroy') {
        const sockets = store.destroyRoom(room.roomCode);
        for (const sock of sockets) {
          safeSend(sock, {type: 'room:destroyed', roomCode: room.roomCode});
          sock.close(4002, 'Room destroyed by participant');
        }
        return;
      }
    });

    ws.on('close', () => {
      const binding = bindings.get(ws);
      if (!binding) return;
      const changed = store.markDisconnected(binding.roomCode, binding.participantId, ws);
      if (changed) {
        broadcastRoomState(store, binding.roomCode);
      }
    });
  });

  return wss;
}
