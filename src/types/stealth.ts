export type AppScreen = 'landing' | 'create' | 'join' | 'chat' | 'security';

export type ExpirationDurationSeconds = 30 | 60 | 300 | 900 | 3600;

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'expired';

export type DeliveryStatus = 'encrypting' | 'relayed' | 'delivered' | 'received' | 'error';

export interface RoomSession {
  roomCode: string;
  inviteToken: string;
  inviteUrl: string;
  roomExpirySeconds: ExpirationDurationSeconds;
  messageExpirySeconds: ExpirationDurationSeconds;
  localAlias: string;
  localUserId: string;
  createdAt: number;
  expiresAt: number;
}

export interface PublicPeerInfo {
  participantId: string;
  alias: string;
  identityPublicKey: string;
  ecdhPublicKey: string;
  keySignature: string;
  safetyFingerprint: string;
  joinedAt: number;
  connected: boolean;
}

export interface VerifiedPeerSummary extends PublicPeerInfo {
  pairwiseSafetyNumber: string;
  signatureValid: boolean;
  verifiedByUser: boolean;
  ratchetSendCounter: number;
  ratchetRecvCounter: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderAlias: string;
  isOwn: boolean;
  body: string;
  createdAt: number;
  expiresAt: number;
  ttlSeconds: ExpirationDurationSeconds;
  deliveryStatus: DeliveryStatus;
  ackCount: number;
  targetCount: number;
  ratchetCounter?: number;
}

export interface CipherEnvelope {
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

export interface BackendHealthState {
  status: 'checking' | 'connected' | 'unreachable';
  service?: string;
  phase?: number;
  storage?: string;
  e2ee?: string;
  activeRooms?: number;
  environment?: string;
  timestamp?: string;
}
