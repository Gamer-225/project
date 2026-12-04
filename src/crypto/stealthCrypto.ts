/**
 * STEALTH Client-Side End-to-End Encryption Engine
 *
 * Uses audited browser/runtime Web Crypto API primitives:
 * - Identity Keys: ECDSA P-256 (non-extractable private key in RAM)
 * - Key Agreement & DH Ratchet: ECDH P-256 (non-extractable private keys in RAM)
 * - Key Derivation (KDF_RK / KDF_CK): HKDF-SHA-256
 * - Authenticated Encryption (AEAD): AES-256-GCM with AAD metadata binding
 *
 * Private keys are NEVER serialized, exported, logged, or persisted to storage.
 */

const subtle = globalThis.crypto.subtle;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function formatFiveDigitGroups(hashBytes: Uint8Array): string {
  const groups: string[] = [];
  for (let i = 0; i + 2 < hashBytes.length && groups.length < 12; i += 2) {
    const val = ((hashBytes[i] << 8) | hashBytes[i + 1]) % 100000;
    groups.push(String(val).padStart(5, '0'));
  }
  return groups.join(' ');
}

export async function deriveFingerprint(spkiBase64: string): Promise<string> {
  const raw = base64ToBytes(spkiBase64);
  const digest = new Uint8Array(await subtle.digest('SHA-256', toArrayBuffer(raw)));
  return formatFiveDigitGroups(digest);
}

export async function computePairwiseSafetyNumber(
  identityPubA: string,
  identityPubB: string,
): Promise<string> {
  const ordered = [identityPubA, identityPubB].sort();
  let material = encoder.encode(`${ordered[0]}|${ordered[1]}`);
  // Iterative SHA-256 domain separation for Signal-style numeric comparison
  for (let round = 0; round < 256; round += 1) {
    material = new Uint8Array(await subtle.digest('SHA-256', toArrayBuffer(material)));
  }
  return formatFiveDigitGroups(material);
}

export interface LocalCryptoIdentity {
  participantId: string;
  identityPrivateKey: CryptoKey;
  identityPublicKeySpki: string;
  initialEcdhKeyPair: CryptoKeyPair;
  initialEcdhPublicKeySpki: string;
  keySignature: string;
  safetyFingerprint: string;
}

export async function createLocalCryptoIdentity(
  participantId: string,
): Promise<LocalCryptoIdentity> {
  const identityPair = await subtle.generateKey(
    {name: 'ECDSA', namedCurve: 'P-256'},
    false,
    ['sign', 'verify'],
  );

  const initialEcdhPair = await subtle.generateKey(
    {name: 'ECDH', namedCurve: 'P-256'},
    false,
    ['deriveBits'],
  );

  const identitySpki = new Uint8Array(
    await subtle.exportKey('spki', identityPair.publicKey),
  );
  const ecdhSpki = new Uint8Array(
    await subtle.exportKey('spki', initialEcdhPair.publicKey),
  );

  // Bind ephemeral ECDH key to device identity key via ECDSA signature
  const signature = new Uint8Array(
    await subtle.sign(
      {name: 'ECDSA', hash: 'SHA-256'},
      identityPair.privateKey,
      toArrayBuffer(ecdhSpki),
    ),
  );

  const identityPublicKeySpki = bytesToBase64(identitySpki);
  const safetyFingerprint = await deriveFingerprint(identityPublicKeySpki);

  return {
    participantId,
    identityPrivateKey: identityPair.privateKey,
    identityPublicKeySpki,
    initialEcdhKeyPair: initialEcdhPair,
    initialEcdhPublicKeySpki: bytesToBase64(ecdhSpki),
    keySignature: bytesToBase64(signature),
    safetyFingerprint,
  };
}

export async function verifyPeerKeySignature(
  identityPublicKeySpki: string,
  ecdhPublicKeySpki: string,
  signatureBase64: string,
): Promise<boolean> {
  try {
    const verifyKey = await subtle.importKey(
      'spki',
      toArrayBuffer(base64ToBytes(identityPublicKeySpki)),
      {name: 'ECDSA', namedCurve: 'P-256'},
      false,
      ['verify'],
    );
    return await subtle.verify(
      {name: 'ECDSA', hash: 'SHA-256'},
      verifyKey,
      toArrayBuffer(base64ToBytes(signatureBase64)),
      toArrayBuffer(base64ToBytes(ecdhPublicKeySpki)),
    );
  } catch {
    return false;
  }
}

async function hkdfExpand(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: string,
  lengthBytes: number,
): Promise<Uint8Array> {
  const baseKey = await subtle.importKey('raw', toArrayBuffer(ikm), 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(encoder.encode(info)),
    },
    baseKey,
    lengthBytes * 8,
  );
  return new Uint8Array(bits);
}

async function kdfChainStep(chainKey: Uint8Array): Promise<{
  nextChainKey: Uint8Array;
  messageKey: CryptoKey;
}> {
  const derived = await hkdfExpand(
    chainKey,
    new Uint8Array(32),
    'STEALTH-CHAIN-STEP-v1',
    64,
  );
  const nextChainKey = derived.slice(0, 32);
  const rawMessageKey = derived.slice(32, 64);

  const messageKey = await subtle.importKey(
    'raw',
    toArrayBuffer(rawMessageKey),
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt', 'decrypt'],
  );

  // Overwrite raw key material in JS typed array immediately after import
  rawMessageKey.fill(0);
  return {nextChainKey, messageKey};
}

async function kdfRootStep(
  rootKey: Uint8Array,
  dhSharedSecret: Uint8Array,
): Promise<{
  nextRootKey: Uint8Array;
  chainKey: Uint8Array;
}> {
  const derived = await hkdfExpand(
    dhSharedSecret,
    rootKey,
    'STEALTH-ROOT-RATCHET-v1',
    64,
  );
  return {
    nextRootKey: derived.slice(0, 32),
    chainKey: derived.slice(32, 64),
  };
}

interface PeerRatchetState {
  peerId: string;
  identityPublicKeySpki: string;
  pairwiseSafetyNumber: string;
  signatureValid: boolean;
  rootKey: Uint8Array;
  sendingChainKey: Uint8Array;
  receivingChainKey: Uint8Array;
  localRatchetPair: CryptoKeyPair;
  localRatchetPubSpki: string;
  remoteRatchetPubSpki: string;
  sendCounter: number;
  previousSendCounter: number;
  recvCounter: number;
  pendingDhRatchet: boolean;
  skippedMessageKeys: Map<string, CryptoKey>;
  seenMessageIds: Set<string>;
}

export interface EncryptedMessageResult {
  senderRatchetPublicKey: string;
  counter: number;
  previousCounter: number;
  iv: string;
  ciphertext: string;
}

export interface DecryptedPayload {
  text: string;
  ttlSeconds: number;
  sentAt: number;
}

const MAX_SKIP = 32;

/**
 * Manages pairwise Double Ratchet sessions between the local device
 * and each authenticated peer in a temporary room.
 */
export class StealthRatchetManager {
  private readonly roomCode: string;
  private readonly identity: LocalCryptoIdentity;
  private readonly peers = new Map<string, PeerRatchetState>();

  constructor(roomCode: string, identity: LocalCryptoIdentity) {
    this.roomCode = roomCode;
    this.identity = identity;
  }

  public async ensurePeerSession(peer: {
    participantId: string;
    identityPublicKey: string;
    ecdhPublicKey: string;
    keySignature: string;
  }): Promise<{
    signatureValid: boolean;
    pairwiseSafetyNumber: string;
    sendCounter: number;
    recvCounter: number;
  }> {
    const existing = this.peers.get(peer.participantId);
    if (existing) {
      return {
        signatureValid: existing.signatureValid,
        pairwiseSafetyNumber: existing.pairwiseSafetyNumber,
        sendCounter: existing.sendCounter,
        recvCounter: existing.recvCounter,
      };
    }

    const signatureValid = await verifyPeerKeySignature(
      peer.identityPublicKey,
      peer.ecdhPublicKey,
      peer.keySignature,
    );
    if (!signatureValid) {
      throw new Error(`Peer ${peer.participantId} failed identity key signature verification`);
    }

    const remoteEcdhKey = await subtle.importKey(
      'spki',
      toArrayBuffer(base64ToBytes(peer.ecdhPublicKey)),
      {name: 'ECDH', namedCurve: 'P-256'},
      false,
      [],
    );

    const sharedBits = new Uint8Array(
      await subtle.deriveBits(
        {name: 'ECDH', public: remoteEcdhKey},
        this.identity.initialEcdhKeyPair.privateKey,
        256,
      ),
    );

    const orderedIds = [this.identity.participantId, peer.participantId].sort();
    const sessionSalt = encoder.encode(`${this.roomCode}|${orderedIds[0]}|${orderedIds[1]}`);
    const initialMaterial = await hkdfExpand(
      sharedBits,
      sessionSalt,
      'STEALTH-X3DH-INIT-v1',
      96,
    );
    sharedBits.fill(0);

    const rootKey = initialMaterial.slice(0, 32);
    const chainA = initialMaterial.slice(32, 64);
    const chainB = initialMaterial.slice(64, 96);

    // Lexicographically smaller participantId uses chainA to send and chainB to receive
    const isLowerId = this.identity.participantId < peer.participantId;
    const sendingChainKey = isLowerId ? chainA : chainB;
    const receivingChainKey = isLowerId ? chainB : chainA;

    const pairwiseSafetyNumber = await computePairwiseSafetyNumber(
      this.identity.identityPublicKeySpki,
      peer.identityPublicKey,
    );

    this.peers.set(peer.participantId, {
      peerId: peer.participantId,
      identityPublicKeySpki: peer.identityPublicKey,
      pairwiseSafetyNumber,
      signatureValid,
      rootKey,
      sendingChainKey,
      receivingChainKey,
      localRatchetPair: this.identity.initialEcdhKeyPair,
      localRatchetPubSpki: this.identity.initialEcdhPublicKeySpki,
      remoteRatchetPubSpki: peer.ecdhPublicKey,
      sendCounter: 0,
      previousSendCounter: 0,
      recvCounter: 0,
      pendingDhRatchet: false,
      skippedMessageKeys: new Map(),
      seenMessageIds: new Set(),
    });

    return {
      signatureValid,
      pairwiseSafetyNumber,
      sendCounter: 0,
      recvCounter: 0,
    };
  }

  public getPeerStats(peerId: string): {
    pairwiseSafetyNumber: string;
    signatureValid: boolean;
    sendCounter: number;
    recvCounter: number;
  } | null {
    const peer = this.peers.get(peerId);
    if (!peer) return null;
    return {
      pairwiseSafetyNumber: peer.pairwiseSafetyNumber,
      signatureValid: peer.signatureValid,
      sendCounter: peer.sendCounter,
      recvCounter: peer.recvCounter,
    };
  }

  public async encryptForPeer(params: {
    peerId: string;
    messageId: string;
    plaintext: string;
    ttlSeconds: number;
    sentAt: number;
    expiresAt: number;
  }): Promise<EncryptedMessageResult> {
    const state = this.peers.get(params.peerId);
    if (!state) {
      throw new Error(`No cryptographic session established for peer ${params.peerId}`);
    }

    // Perform DH sending ratchet step whenever a new remote ratchet key was previously received
    if (state.pendingDhRatchet) {
      const nextPair = await subtle.generateKey(
        {name: 'ECDH', namedCurve: 'P-256'},
        false,
        ['deriveBits'],
      );
      const nextPubSpki = bytesToBase64(
        new Uint8Array(await subtle.exportKey('spki', nextPair.publicKey)),
      );
      const remoteKey = await subtle.importKey(
        'spki',
        toArrayBuffer(base64ToBytes(state.remoteRatchetPubSpki)),
        {name: 'ECDH', namedCurve: 'P-256'},
        false,
        [],
      );
      const dhOut = new Uint8Array(
        await subtle.deriveBits({name: 'ECDH', public: remoteKey}, nextPair.privateKey, 256),
      );
      const stepped = await kdfRootStep(state.rootKey, dhOut);
      dhOut.fill(0);
      state.rootKey.fill(0);
      state.sendingChainKey.fill(0);

      state.rootKey = stepped.nextRootKey;
      state.sendingChainKey = stepped.chainKey;
      state.previousSendCounter = state.sendCounter;
      state.sendCounter = 0;
      state.localRatchetPair = nextPair;
      state.localRatchetPubSpki = nextPubSpki;
      state.pendingDhRatchet = false;
    }

    const counter = state.sendCounter;
    const {nextChainKey, messageKey} = await kdfChainStep(state.sendingChainKey);
    state.sendingChainKey.fill(0);
    state.sendingChainKey = nextChainKey;
    state.sendCounter += 1;

    const ivBytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const aad = encoder.encode(
      `${this.roomCode}|${this.identity.participantId}|${params.peerId}|${params.messageId}|${counter}|${params.expiresAt}`,
    );

    const payloadJson = encoder.encode(
      JSON.stringify({
        text: params.plaintext,
        ttlSeconds: params.ttlSeconds,
        sentAt: params.sentAt,
      }),
    );

    const encryptedBuffer = await subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      messageKey,
      toArrayBuffer(payloadJson),
    );

    return {
      senderRatchetPublicKey: state.localRatchetPubSpki,
      counter,
      previousCounter: state.previousSendCounter,
      iv: bytesToBase64(ivBytes),
      ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    };
  }

  public async decryptFromPeer(envelope: {
    messageId: string;
    roomCode: string;
    senderId: string;
    recipientId: string;
    senderRatchetPublicKey: string;
    counter: number;
    previousCounter: number;
    iv: string;
    ciphertext: string;
    expiresAt: number;
  }): Promise<DecryptedPayload> {
    if (envelope.roomCode !== this.roomCode) {
      throw new Error('Room mismatch in encrypted envelope');
    }
    if (envelope.recipientId !== this.identity.participantId) {
      throw new Error('Envelope recipient does not match local identity');
    }

    const state = this.peers.get(envelope.senderId);
    if (!state) {
      throw new Error(`Unknown sender ${envelope.senderId}`);
    }

    if (state.seenMessageIds.has(envelope.messageId)) {
      throw new Error('Replay detected: duplicate messageId');
    }

    const skippedLookupKey = `${envelope.senderRatchetPublicKey}:${envelope.counter}`;
    let messageKey = state.skippedMessageKeys.get(skippedLookupKey);

    if (messageKey) {
      state.skippedMessageKeys.delete(skippedLookupKey);
    } else {
      // Check if sender rotated their DH ratchet public key
      if (envelope.senderRatchetPublicKey !== state.remoteRatchetPubSpki) {
        await this.skipMessageKeys(state, envelope.previousCounter);

        const newRemoteKey = await subtle.importKey(
          'spki',
          toArrayBuffer(base64ToBytes(envelope.senderRatchetPublicKey)),
          {name: 'ECDH', namedCurve: 'P-256'},
          false,
          [],
        );
        const dhOut = new Uint8Array(
          await subtle.deriveBits(
            {name: 'ECDH', public: newRemoteKey},
            state.localRatchetPair.privateKey,
            256,
          ),
        );
        const stepped = await kdfRootStep(state.rootKey, dhOut);
        dhOut.fill(0);
        state.rootKey.fill(0);
        state.receivingChainKey.fill(0);

        state.rootKey = stepped.nextRootKey;
        state.receivingChainKey = stepped.chainKey;
        state.remoteRatchetPubSpki = envelope.senderRatchetPublicKey;
        state.recvCounter = 0;
        state.pendingDhRatchet = true;
      }

      if (envelope.counter < state.recvCounter) {
        throw new Error('Replay detected: counter behind active receiving chain');
      }

      await this.skipMessageKeys(state, envelope.counter);

      const stepped = await kdfChainStep(state.receivingChainKey);
      state.receivingChainKey.fill(0);
      state.receivingChainKey = stepped.nextChainKey;
      state.recvCounter += 1;
      messageKey = stepped.messageKey;
    }

    const aad = encoder.encode(
      `${envelope.roomCode}|${envelope.senderId}|${envelope.recipientId}|${envelope.messageId}|${envelope.counter}|${envelope.expiresAt}`,
    );

    const decryptedBuffer = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(base64ToBytes(envelope.iv)),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      messageKey,
      toArrayBuffer(base64ToBytes(envelope.ciphertext)),
    );

    state.seenMessageIds.add(envelope.messageId);
    if (state.seenMessageIds.size > 4000) {
      const oldest = state.seenMessageIds.values().next().value;
      if (oldest !== undefined) state.seenMessageIds.delete(oldest);
    }

    const parsed = JSON.parse(decoder.decode(decryptedBuffer)) as DecryptedPayload;
    return parsed;
  }

  private async skipMessageKeys(state: PeerRatchetState, targetCounter: number): Promise<void> {
    if (targetCounter - state.recvCounter > MAX_SKIP) {
      throw new Error('Message counter jump exceeds maximum ratchet skip window');
    }
    while (state.recvCounter < targetCounter) {
      const stepped = await kdfChainStep(state.receivingChainKey);
      state.receivingChainKey.fill(0);
      state.receivingChainKey = stepped.nextChainKey;
      const key = `${state.remoteRatchetPubSpki}:${state.recvCounter}`;
      state.skippedMessageKeys.set(key, stepped.messageKey);
      if (state.skippedMessageKeys.size > 64) {
        const firstKey = state.skippedMessageKeys.keys().next().value;
        if (firstKey !== undefined) state.skippedMessageKeys.delete(firstKey);
      }
      state.recvCounter += 1;
    }
  }

  public removePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    peer.rootKey.fill(0);
    peer.sendingChainKey.fill(0);
    peer.receivingChainKey.fill(0);
    peer.skippedMessageKeys.clear();
    peer.seenMessageIds.clear();
    this.peers.delete(peerId);
  }

  public destroyAll(): void {
    for (const peerId of Array.from(this.peers.keys())) {
      this.removePeer(peerId);
    }
  }
}

// Helper polyfill method avoidance: extend PeerRatchetState cleanly with helper function
declare module './stealthCrypto.ts' {}
