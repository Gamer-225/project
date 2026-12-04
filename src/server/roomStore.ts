import crypto from 'crypto';
import type {WebSocket} from 'ws';

export const ALLOWED_EXPIRATION_SECONDS = new Set([30, 60, 300, 900, 3600]);

export interface PublicParticipantInfo {
  participantId: string;
  alias: string;
  identityPublicKey: string;
  ecdhPublicKey: string;
  keySignature: string;
  safetyFingerprint: string;
  joinedAt: number;
  connected: boolean;
}

export interface StoredParticipant extends PublicParticipantInfo {
  ws: WebSocket | null;
  lastSeenAt: number;
}

export interface RelayedCipherEnvelope {
  messageId: string;
  roomCode: string;
  senderId: string;
  recipientId: string;
  senderRatchetPublicKey: string;
  counter: number;
  previousCounter: number;
  iv: string;
  ciphertext: string;
  ttlSeconds: number;
  sentAt: number;
  expiresAt: number;
}

export interface RoomRecord {
  roomCode: string;
  inviteTokenHash: Buffer;
  createdAt: number;
  expiresAt: number;
  defaultMessageTtlSeconds: number;
  participants: Map<string, StoredParticipant>;
  pendingEnvelopes: RelayedCipherEnvelope[];
  seenNonces: Set<string>;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PENDING_PER_ROOM = 100;
const MAX_NONCES_PER_ROOM = 5000;
const MAX_PARTICIPANTS_PER_ROOM = 12;

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (const byte of bytes) {
    raw += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return `STL-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function hashToken(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

export class RamRoomStore {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly maxRooms: number;

  constructor(maxRooms = 2000) {
    this.maxRooms = maxRooms;
  }

  public createRoom(options: {
    roomExpirySeconds: number;
    defaultMessageTtlSeconds: number;
  }): {
    roomCode: string;
    inviteToken: string;
    createdAt: number;
    expiresAt: number;
    defaultMessageTtlSeconds: number;
  } {
    if (this.rooms.size >= this.maxRooms) {
      this.sweepExpired();
      if (this.rooms.size >= this.maxRooms) {
        throw new Error('Server room capacity reached');
      }
    }

    let roomCode = generateRoomCode();
    while (this.rooms.has(roomCode)) {
      roomCode = generateRoomCode();
    }

    const inviteToken = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();

    const record: RoomRecord = {
      roomCode,
      inviteTokenHash: hashToken(inviteToken),
      createdAt: now,
      expiresAt: now + options.roomExpirySeconds * 1000,
      defaultMessageTtlSeconds: options.defaultMessageTtlSeconds,
      participants: new Map(),
      pendingEnvelopes: [],
      seenNonces: new Set(),
    };

    this.rooms.set(roomCode, record);

    return {
      roomCode,
      inviteToken,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      defaultMessageTtlSeconds: record.defaultMessageTtlSeconds,
    };
  }

  public validateRoomAccess(roomCode: string, inviteToken: string): RoomRecord | null {
    const normalizedCode = roomCode.trim().toUpperCase();
    const record = this.rooms.get(normalizedCode);
    if (!record) return null;

    if (record.expiresAt <= Date.now()) {
      this.destroyRoom(normalizedCode);
      return null;
    }

    if (!inviteToken || typeof inviteToken !== 'string') {
      return null;
    }

    const candidateHash = hashToken(inviteToken);
    if (candidateHash.length !== record.inviteTokenHash.length) {
      return null;
    }

    if (!crypto.timingSafeEqual(candidateHash, record.inviteTokenHash)) {
      return null;
    }

    return record;
  }

  public getRoom(roomCode: string): RoomRecord | null {
    const record = this.rooms.get(roomCode.trim().toUpperCase());
    if (!record) return null;
    if (record.expiresAt <= Date.now()) {
      this.destroyRoom(record.roomCode);
      return null;
    }
    return record;
  }

  public upsertParticipant(
    room: RoomRecord,
    participant: Omit<StoredParticipant, 'joinedAt' | 'lastSeenAt' | 'connected'>,
  ): {ok: boolean; reason?: string; participants: PublicParticipantInfo[]} {
    const existing = room.participants.get(participant.participantId);
    if (!existing && room.participants.size >= MAX_PARTICIPANTS_PER_ROOM) {
      return {ok: false, reason: 'Room participant limit reached', participants: []};
    }

    const now = Date.now();
    room.participants.set(participant.participantId, {
      ...participant,
      joinedAt: existing?.joinedAt ?? now,
      lastSeenAt: now,
      connected: true,
    });

    return {ok: true, participants: this.listPublicParticipants(room)};
  }

  public markDisconnected(roomCode: string, participantId: string, ws: WebSocket): boolean {
    const room = this.rooms.get(roomCode);
    if (!room) return false;
    const participant = room.participants.get(participantId);
    if (!participant || participant.ws !== ws) return false;
    participant.ws = null;
    participant.connected = false;
    participant.lastSeenAt = Date.now();
    return true;
  }

  public removeParticipant(roomCode: string, participantId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    room.participants.delete(participantId);
  }

  public listPublicParticipants(room: RoomRecord): PublicParticipantInfo[] {
    return Array.from(room.participants.values()).map((p) => ({
      participantId: p.participantId,
      alias: p.alias,
      identityPublicKey: p.identityPublicKey,
      ecdhPublicKey: p.ecdhPublicKey,
      keySignature: p.keySignature,
      safetyFingerprint: p.safetyFingerprint,
      joinedAt: p.joinedAt,
      connected: p.connected,
    }));
  }

  public recordNonceIfFresh(room: RoomRecord, nonceKey: string): boolean {
    if (room.seenNonces.has(nonceKey)) {
      return false;
    }
    if (room.seenNonces.size >= MAX_NONCES_PER_ROOM) {
      // Drop oldest entry to keep bounded RAM
      const oldest = room.seenNonces.values().next().value;
      if (oldest !== undefined) {
        room.seenNonces.delete(oldest);
      }
    }
    room.seenNonces.add(nonceKey);
    return true;
  }

  public queueTransientEnvelope(room: RoomRecord, envelope: RelayedCipherEnvelope): void {
    const now = Date.now();
    room.pendingEnvelopes = room.pendingEnvelopes.filter((item) => item.expiresAt > now);
    if (room.pendingEnvelopes.length >= MAX_PENDING_PER_ROOM) {
      room.pendingEnvelopes.shift();
    }
    room.pendingEnvelopes.push(envelope);
  }

  public popPendingForRecipient(room: RoomRecord, recipientId: string): RelayedCipherEnvelope[] {
    const now = Date.now();
    const matching: RelayedCipherEnvelope[] = [];
    const remaining: RelayedCipherEnvelope[] = [];

    for (const item of room.pendingEnvelopes) {
      if (item.expiresAt <= now) continue;
      if (item.recipientId === recipientId) {
        matching.push(item);
      } else {
        remaining.push(item);
      }
    }

    room.pendingEnvelopes = remaining;
    return matching;
  }

  public purgeEnvelope(room: RoomRecord, messageId: string, recipientId: string): void {
    room.pendingEnvelopes = room.pendingEnvelopes.filter(
      (item) => !(item.messageId === messageId && item.recipientId === recipientId),
    );
  }

  public destroyRoom(roomCode: string): WebSocket[] {
    const normalized = roomCode.trim().toUpperCase();
    const room = this.rooms.get(normalized);
    if (!room) return [];

    const sockets: WebSocket[] = [];
    for (const participant of room.participants.values()) {
      if (participant.ws) {
        sockets.push(participant.ws);
      }
    }

    room.participants.clear();
    room.pendingEnvelopes.length = 0;
    room.seenNonces.clear();
    this.rooms.delete(normalized);
    return sockets;
  }

  public sweepExpired(now = Date.now()): Array<{roomCode: string; sockets: WebSocket[]}> {
    const expired: Array<{roomCode: string; sockets: WebSocket[]}> = [];

    for (const [roomCode, room] of this.rooms.entries()) {
      if (room.expiresAt <= now) {
        const sockets = this.destroyRoom(roomCode);
        expired.push({roomCode, sockets});
        continue;
      }

      // Purge expired transient ciphertext envelopes from RAM
      if (room.pendingEnvelopes.length > 0) {
        room.pendingEnvelopes = room.pendingEnvelopes.filter((item) => item.expiresAt > now);
      }
    }

    return expired;
  }

  public getActiveRoomCount(): number {
    return this.rooms.size;
  }
}
