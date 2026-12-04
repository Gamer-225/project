import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {WebSocket} from 'ws';
import {createStealthServer} from '../server.ts';
import {
  computePairwiseSafetyNumber,
  createLocalCryptoIdentity,
  StealthRatchetManager,
} from '../src/crypto/stealthCrypto.ts';

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessageMatching(
  ws: WebSocket,
  predicate: (msg: Record<string, unknown>) => boolean,
  timeoutMs = 5000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', handler);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    const handler = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(parsed);
      }
    };

    ws.on('message', handler);
  });
}

test('STEALTH full E2EE messaging, tamper rejection, replay protection, and room cleanup', async () => {
  const {server, wss, roomStore} = await createStealthServer({
    attachFrontend: false,
    config: {
      port: 0,
      nodeEnv: 'test',
      isProduction: false,
      corsOrigins: ['http://localhost:3000'],
    },
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const port = (server.address() as AddressInfo).port;
  const baseHttp = `http://127.0.0.1:${port}`;
  const baseWs = `ws://127.0.0.1:${port}/ws`;

  try {
    // 1. Provision room via HTTP API
    const createRes = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({roomExpirySeconds: 300, defaultMessageTtlSeconds: 60}),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      roomCode: string;
      inviteToken: string;
      expiresAt: number;
    };
    assert.match(created.roomCode, /^STL-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.ok(created.inviteToken.length >= 20);

    // 2. Reject invalid invite token with 404
    const badValidate = await fetch(`${baseHttp}/api/rooms/validate`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        roomCode: created.roomCode,
        inviteToken: 'invalid_token_value_123456',
      }),
    });
    assert.equal(badValidate.status, 404);

    // 3. Generate client-side identities and connect two WebSocket peers
    const aliceId = 'USR-ALICE1';
    const bobId = 'USR-BOB222';
    const aliceIdentity = await createLocalCryptoIdentity(aliceId);
    const bobIdentity = await createLocalCryptoIdentity(bobId);

    const aliceRatchet = new StealthRatchetManager(created.roomCode, aliceIdentity);
    const bobRatchet = new StealthRatchetManager(created.roomCode, bobIdentity);

    const aliceWs = await openSocket(baseWs);
    const bobWs = await openSocket(baseWs);

    const aliceJoinedPromise = nextMessageMatching(aliceWs, (m) => m.type === 'room:joined');
    aliceWs.send(
      JSON.stringify({
        type: 'room:join',
        roomCode: created.roomCode,
        inviteToken: created.inviteToken,
        participantId: aliceId,
        alias: 'Alice',
        identityPublicKey: aliceIdentity.identityPublicKeySpki,
        ecdhPublicKey: aliceIdentity.initialEcdhPublicKeySpki,
        keySignature: aliceIdentity.keySignature,
        safetyFingerprint: aliceIdentity.safetyFingerprint,
      }),
    );
    await aliceJoinedPromise;

    const aliceSeesBobPromise = nextMessageMatching(
      aliceWs,
      (m) =>
        m.type === 'room:state' &&
        Array.isArray(m.participants) &&
        m.participants.length === 2,
    );
    const bobJoinedPromise = nextMessageMatching(bobWs, (m) => m.type === 'room:joined');

    bobWs.send(
      JSON.stringify({
        type: 'room:join',
        roomCode: created.roomCode,
        inviteToken: created.inviteToken,
        participantId: bobId,
        alias: 'Bob',
        identityPublicKey: bobIdentity.identityPublicKeySpki,
        ecdhPublicKey: bobIdentity.initialEcdhPublicKeySpki,
        keySignature: bobIdentity.keySignature,
        safetyFingerprint: bobIdentity.safetyFingerprint,
      }),
    );

    const bobJoined = await bobJoinedPromise;
    await aliceSeesBobPromise;

    // Establish pairwise ratchets and verify symmetric Safety Numbers match
    const participants = bobJoined.participants as Array<{
      participantId: string;
      identityPublicKey: string;
      ecdhPublicKey: string;
      keySignature: string;
    }>;
    const alicePublic = participants.find((p) => p.participantId === aliceId)!;
    await bobRatchet.ensurePeerSession(alicePublic);
    await aliceRatchet.ensurePeerSession({
      participantId: bobId,
      identityPublicKey: bobIdentity.identityPublicKeySpki,
      ecdhPublicKey: bobIdentity.initialEcdhPublicKeySpki,
      keySignature: bobIdentity.keySignature,
    });

    const safetyA = await computePairwiseSafetyNumber(
      aliceIdentity.identityPublicKeySpki,
      bobIdentity.identityPublicKeySpki,
    );
    const safetyB = await computePairwiseSafetyNumber(
      bobIdentity.identityPublicKeySpki,
      aliceIdentity.identityPublicKeySpki,
    );
    assert.equal(safetyA, safetyB);

    // 4. Alice encrypts & sends message -> server relays ciphertext -> Bob decrypts -> Bob ACKs
    const secretPlaintext = 'Zero-knowledge verification test payload 2026!';
    const messageId = 'MSG-TEST-0001';
    const sentAt = Date.now();
    const expiresAt = sentAt + 60_000;

    const encrypted = await aliceRatchet.encryptForPeer({
      peerId: bobId,
      messageId,
      plaintext: secretPlaintext,
      ttlSeconds: 60,
      sentAt,
      expiresAt,
    });

    // Verify ciphertext does NOT contain readable plaintext
    assert.equal(encrypted.ciphertext.includes('Zero-knowledge'), false);

    const bobDeliverPromise = nextMessageMatching(bobWs, (m) => m.type === 'cipher:deliver');
    aliceWs.send(
      JSON.stringify({
        type: 'cipher:send',
        messageId,
        recipientId: bobId,
        senderRatchetPublicKey: encrypted.senderRatchetPublicKey,
        counter: encrypted.counter,
        previousCounter: encrypted.previousCounter,
        iv: encrypted.iv,
        ciphertext: encrypted.ciphertext,
        ttlSeconds: 60,
        sentAt,
        expiresAt,
      }),
    );

    const deliveredMsg = await bobDeliverPromise;
    const envelope = deliveredMsg.envelope as {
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
    };

    const decrypted = await bobRatchet.decryptFromPeer(envelope);
    assert.equal(decrypted.text, secretPlaintext);

    // Bob sends ACK and Alice receives cipher:ack
    const aliceAckPromise = nextMessageMatching(aliceWs, (m) => m.type === 'cipher:ack');
    bobWs.send(
      JSON.stringify({
        type: 'cipher:ack',
        messageId,
        senderId: aliceId,
      }),
    );
    const ackFrame = await aliceAckPromise;
    assert.equal(ackFrame.messageId, messageId);
    assert.equal(ackFrame.recipientId, bobId);

    // 5. Replay protection: server rejects duplicate messageId/counter
    const replayErrorPromise = nextMessageMatching(
      aliceWs,
      (m) => m.type === 'error' && m.code === 'REPLAY_DETECTED',
    );
    aliceWs.send(
      JSON.stringify({
        type: 'cipher:send',
        messageId,
        recipientId: bobId,
        senderRatchetPublicKey: encrypted.senderRatchetPublicKey,
        counter: encrypted.counter,
        previousCounter: encrypted.previousCounter,
        iv: encrypted.iv,
        ciphertext: encrypted.ciphertext,
        ttlSeconds: 60,
        sentAt,
        expiresAt,
      }),
    );
    await replayErrorPromise;

    // 6. Client-side tamper rejection (mutated ciphertext or AAD must throw)
    await assert.rejects(
      bobRatchet.decryptFromPeer({
        ...envelope,
        messageId: 'MSG-TAMPERED-0002',
      }),
    );

    // 7. Plaintext rejection by server relay
    const plaintextErrorPromise = nextMessageMatching(
      aliceWs,
      (m) => m.type === 'error' && m.code === 'PLAINTEXT_FORBIDDEN',
    );
    aliceWs.send(
      JSON.stringify({
        type: 'cipher:send',
        messageId: 'MSG-PLAINTEXT-BAD',
        recipientId: bobId,
        senderRatchetPublicKey: encrypted.senderRatchetPublicKey,
        counter: 99,
        previousCounter: 0,
        iv: encrypted.iv,
        ciphertext: encrypted.ciphertext,
        plaintext: 'leaked',
      }),
    );
    await plaintextErrorPromise;

    // 8. Room destruction wipes RAM state and disconnects sockets
    const bobDestroyedPromise = nextMessageMatching(bobWs, (m) => m.type === 'room:destroyed');
    aliceWs.send(JSON.stringify({type: 'room:destroy'}));
    await bobDestroyedPromise;
    assert.equal(roomStore.getActiveRoomCount(), 0);

    aliceRatchet.destroyAll();
    bobRatchet.destroyAll();
    aliceWs.close();
    bobWs.close();
  } finally {
    await new Promise<void>((resolve) => {
      wss.close(() => server.close(() => resolve()));
    });
  }
});
