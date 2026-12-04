import {useCallback, useEffect, useRef, useState} from 'react';
import {
  createLocalCryptoIdentity,
  type LocalCryptoIdentity,
  StealthRatchetManager,
} from '../crypto/stealthCrypto.ts';
import type {
  ChatMessage,
  CipherEnvelope,
  ConnectionStatus,
  ExpirationDurationSeconds,
  PublicPeerInfo,
  RoomSession,
  VerifiedPeerSummary,
} from '../types/stealth.ts';
import {generateEphemeralId} from '../utils/formatters.ts';
import {resolveWebSocketUrl} from '../utils/apiConfig.ts';

export function useStealthSession(room: RoomSession | null, onRoomEnded: () => void) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [peers, setPeers] = useState<VerifiedPeerSummary[]>([]);
  const [localFingerprint, setLocalFingerprint] = useState<string>('');
  const [localIdentityPub, setLocalIdentityPub] = useState<string>('');
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [verifiedPeerIds, setVerifiedPeerIds] = useState<Set<string>>(() => new Set());

  const wsRef = useRef<WebSocket | null>(null);
  const identityRef = useRef<LocalCryptoIdentity | null>(null);
  const ratchetRef = useRef<StealthRatchetManager | null>(null);
  const peersRef = useRef<PublicPeerInfo[]>([]);
  const verifiedSetRef = useRef<Set<string>>(new Set());
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalCloseRef = useRef(false);
  const ackMapRef = useRef<Map<string, Set<string>>>(new Map());

  useEffect(() => {
    verifiedSetRef.current = verifiedPeerIds;
  }, [verifiedPeerIds]);

  const syncPeerSummaries = useCallback(async (rawPeers: PublicPeerInfo[], localId: string) => {
    const ratchet = ratchetRef.current;
    if (!ratchet) return;

    const remotePeers = rawPeers.filter((p) => p.participantId !== localId);
    const summaries: VerifiedPeerSummary[] = [];

    for (const peer of remotePeers) {
      try {
        const stats = await ratchet.ensurePeerSession(peer);
        summaries.push({
          ...peer,
          pairwiseSafetyNumber: stats.pairwiseSafetyNumber,
          signatureValid: stats.signatureValid,
          verifiedByUser: verifiedSetRef.current.has(peer.participantId),
          ratchetSendCounter: stats.sendCounter,
          ratchetRecvCounter: stats.recvCounter,
        });
      } catch {
        summaries.push({
          ...peer,
          pairwiseSafetyNumber: 'UNVERIFIED-KEY-ERROR',
          signatureValid: false,
          verifiedByUser: false,
          ratchetSendCounter: 0,
          ratchetRecvCounter: 0,
        });
      }
    }

    peersRef.current = remotePeers;
    setPeers(summaries);
  }, []);

  const wipeMemory = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      if (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING) {
        wsRef.current.close(1000, 'Session cleared');
      }
      wsRef.current = null;
    }
    ratchetRef.current?.destroyAll();
    ratchetRef.current = null;
    identityRef.current = null;
    peersRef.current = [];
    ackMapRef.current.clear();
    setMessages([]);
    setPeers([]);
    setLocalFingerprint('');
    setLocalIdentityPub('');
  }, []);

  // Disappearing messages and room expiration enforcement loop
  useEffect(() => {
    if (!room) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setMessages((prev) => {
        const filtered = prev.filter((msg) => msg.expiresAt > now);
        return filtered.length === prev.length ? prev : filtered;
      });
      if (room.expiresAt <= now) {
        setConnectionStatus('expired');
        setSessionError('Room lifetime expired. All session keys and messages were purged.');
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [room]);

  // Establish client-side cryptographic identity and WebSocket relay connection
  useEffect(() => {
    if (!room) {
      wipeMemory();
      setConnectionStatus('disconnected');
      setSessionError(null);
      return;
    }

    let cancelled = false;
    intentionalCloseRef.current = false;
    let attempt = 0;

    async function connect() {
      if (cancelled || !room) return;
      setConnectionStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      setSessionError(null);

      if (!identityRef.current) {
        const createdIdentity = await createLocalCryptoIdentity(room.localUserId);
        if (cancelled) return;
        identityRef.current = createdIdentity;
        ratchetRef.current = new StealthRatchetManager(room.roomCode, createdIdentity);
        setLocalFingerprint(createdIdentity.safetyFingerprint);
        setLocalIdentityPub(createdIdentity.identityPublicKeySpki);
      }

      const identity = identityRef.current;
      const ws = new WebSocket(resolveWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomCode: room.roomCode,
            inviteToken: room.inviteToken,
            participantId: room.localUserId,
            alias: room.localAlias,
            identityPublicKey: identity.identityPublicKeySpki,
            ecdhPublicKey: identity.initialEcdhPublicKeySpki,
            keySignature: identity.keySignature,
            safetyFingerprint: identity.safetyFingerprint,
          }),
        );
      };

      ws.onmessage = async (event) => {
        if (cancelled) return;
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = typeof payload.type === 'string' ? payload.type : '';

        if (type === 'room:joined' || type === 'room:state') {
          setConnectionStatus('connected');
          setSessionError(null);
          const list = Array.isArray(payload.participants)
            ? (payload.participants as PublicPeerInfo[])
            : [];
          await syncPeerSummaries(list, room.localUserId);
          return;
        }

        if (type === 'cipher:deliver') {
          const envelope = payload.envelope as CipherEnvelope | undefined;
          if (!envelope || !ratchetRef.current) return;

          try {
            const decrypted = await ratchetRef.current.decryptFromPeer(envelope);
            const senderPeer = peersRef.current.find((p) => p.participantId === envelope.senderId);
            const now = Date.now();
            if (envelope.expiresAt > now) {
              const incoming: ChatMessage = {
                id: envelope.messageId,
                senderId: envelope.senderId,
                senderAlias: senderPeer?.alias ?? 'Peer',
                isOwn: false,
                body: decrypted.text,
                createdAt: decrypted.sentAt || envelope.sentAt,
                expiresAt: envelope.expiresAt,
                ttlSeconds: (decrypted.ttlSeconds || envelope.ttlSeconds) as ExpirationDurationSeconds,
                deliveryStatus: 'received',
                ackCount: 1,
                targetCount: 1,
                ratchetCounter: envelope.counter,
              };

              setMessages((prev) => {
                if (prev.some((m) => m.id === incoming.id)) return prev;
                return [...prev, incoming];
              });
            }

            // Acknowledge decryption so relay purges transient queue and notifies sender
            ws.send(
              JSON.stringify({
                type: 'cipher:ack',
                messageId: envelope.messageId,
                senderId: envelope.senderId,
              }),
            );

            await syncPeerSummaries(peersRef.current, room.localUserId);
          } catch {
            setSessionError('Rejected an encrypted frame that failed authentication or replay checks.');
          }
          return;
        }

        if (type === 'cipher:relayed') {
          const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId && m.deliveryStatus === 'encrypting'
                ? {...m, deliveryStatus: 'relayed'}
                : m,
            ),
          );
          return;
        }

        if (type === 'cipher:ack') {
          const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
          const recipientId = typeof payload.recipientId === 'string' ? payload.recipientId : '';
          if (!messageId || !recipientId) return;

          const ackSet = ackMapRef.current.get(messageId) ?? new Set<string>();
          ackSet.add(recipientId);
          ackMapRef.current.set(messageId, ackSet);

          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== messageId) return m;
              const nextAckCount = ackSet.size;
              return {
                ...m,
                ackCount: nextAckCount,
                deliveryStatus: nextAckCount >= Math.max(1, m.targetCount) ? 'delivered' : 'relayed',
              };
            }),
          );
          return;
        }

        if (type === 'room:expired' || type === 'room:destroyed') {
          intentionalCloseRef.current = true;
          setConnectionStatus('expired');
          setSessionError(
            type === 'room:destroyed'
              ? 'This room was terminated by a participant. Keys and messages were wiped.'
              : 'Room lifetime expired. Keys and messages were wiped.',
          );
          ratchetRef.current?.destroyAll();
          setMessages([]);
          return;
        }

        if (type === 'error') {
          const msg =
            typeof payload.message === 'string' ? payload.message : 'Relay connection error';
          setSessionError(msg);
          if (payload.code === 'UNAUTHORIZED_ROOM') {
            intentionalCloseRef.current = true;
            setConnectionStatus('expired');
          }
        }
      };

      ws.onclose = () => {
        if (cancelled || intentionalCloseRef.current) return;
        if (room.expiresAt <= Date.now()) {
          setConnectionStatus('expired');
          return;
        }
        attempt += 1;
        const delay = Math.min(10_000, 1000 * 2 ** Math.min(attempt - 1, 3));
        setConnectionStatus('reconnecting');
        reconnectTimerRef.current = setTimeout(() => {
          void connect();
        }, delay);
      };

      ws.onerror = () => {
        // Reconnect handling occurs on ws.onclose
      };
    }

    void connect();

    return () => {
      cancelled = true;
      intentionalCloseRef.current = true;
      wipeMemory();
    };
  }, [room, syncPeerSummaries, wipeMemory]);

  const sendEncryptedMessage = useCallback(
    async (plaintext: string, ttlSeconds: ExpirationDurationSeconds): Promise<boolean> => {
      const trimmed = plaintext.trim();
      if (!trimmed || !room || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        return false;
      }

      const ratchet = ratchetRef.current;
      if (!ratchet) return false;

      const recipients = peersRef.current.filter((p) => p.participantId !== room.localUserId);
      if (recipients.length === 0) {
        setSessionError(
          'Waiting for at least one other participant to join so pairwise encryption keys can be established.',
        );
        return false;
      }

      const messageId = generateEphemeralId('MSG', 8);
      const sentAt = Date.now();
      const expiresAt = Math.min(sentAt + ttlSeconds * 1000, room.expiresAt);

      const optimistic: ChatMessage = {
        id: messageId,
        senderId: room.localUserId,
        senderAlias: room.localAlias,
        isOwn: true,
        body: trimmed,
        createdAt: sentAt,
        expiresAt,
        ttlSeconds,
        deliveryStatus: 'encrypting',
        ackCount: 0,
        targetCount: recipients.length,
      };

      setMessages((prev) => [...prev, optimistic]);
      setSessionError(null);

      let firstCounter: number | undefined;
      for (const peer of recipients) {
        try {
          const encrypted = await ratchet.encryptForPeer({
            peerId: peer.participantId,
            messageId,
            plaintext: trimmed,
            ttlSeconds,
            sentAt,
            expiresAt,
          });
          if (firstCounter === undefined) firstCounter = encrypted.counter;

          wsRef.current.send(
            JSON.stringify({
              type: 'cipher:send',
              messageId,
              recipientId: peer.participantId,
              senderRatchetPublicKey: encrypted.senderRatchetPublicKey,
              counter: encrypted.counter,
              previousCounter: encrypted.previousCounter,
              iv: encrypted.iv,
              ciphertext: encrypted.ciphertext,
              ttlSeconds,
              sentAt,
              expiresAt,
            }),
          );
        } catch {
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? {...m, deliveryStatus: 'error'} : m)),
          );
          setSessionError('Encryption failed for one or more recipients.');
          return false;
        }
      }

      if (firstCounter !== undefined) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? {...m, ratchetCounter: firstCounter} : m)),
        );
      }

      await syncPeerSummaries(peersRef.current, room.localUserId);
      return true;
    },
    [room, syncPeerSummaries],
  );

  const togglePeerVerified = useCallback((peerId: string) => {
    setVerifiedPeerIds((prev) => {
      const next = new Set(prev);
      if (next.has(peerId)) {
        next.delete(peerId);
      } else {
        next.add(peerId);
      }
      return next;
    });
    setPeers((prev) =>
      prev.map((p) => (p.participantId === peerId ? {...p, verifiedByUser: !p.verifiedByUser} : p)),
    );
  }, []);

  const clearLocalMessages = useCallback(() => {
    setMessages([]);
    ackMapRef.current.clear();
  }, []);

  const leaveRoom = useCallback(() => {
    intentionalCloseRef.current = true;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'room:leave'}));
    }
    wipeMemory();
    onRoomEnded();
  }, [onRoomEnded, wipeMemory]);

  const destroyRoom = useCallback(() => {
    intentionalCloseRef.current = true;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'room:destroy'}));
    }
    wipeMemory();
    onRoomEnded();
  }, [onRoomEnded, wipeMemory]);

  return {
    connectionStatus,
    messages,
    peers,
    localFingerprint,
    localIdentityPub,
    sessionError,
    sendEncryptedMessage,
    togglePeerVerified,
    clearLocalMessages,
    leaveRoom,
    destroyRoom,
  };
}
