import {AlertTriangle, KeyRound, Lock, RefreshCw, ServerOff, ShieldCheck} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {PWAInstallButton} from '../components/PWAInstallButton.tsx';
import type {
  BackendHealthState,
  ConnectionStatus,
  RoomSession,
  VerifiedPeerSummary,
} from '../types/stealth.ts';

interface SecurityScreenProps {
  activeRoom: RoomSession | null;
  connectionStatus: ConnectionStatus;
  localFingerprint: string;
  peers: VerifiedPeerSummary[];
  health: BackendHealthState;
  onToggleVerifyPeer: (peerId: string) => void;
  onRefreshHealth: () => Promise<void>;
}

const THREAT_MODEL = [
  {
    threat: 'Server compromise',
    mitigation:
      'Private keys stay in non-extractable Web Crypto memory on client devices; relay only handles ciphertext and SHA-256 hashed room tokens.',
  },
  {
    threat: 'Network interception',
    mitigation:
      'HTTPS/WSS transport encryption plus inner AES-256-GCM authenticated encryption with per-message HKDF keys.',
  },
  {
    threat: 'Unauthorized room access',
    mitigation:
      'High-entropy 192-bit invitation tokens kept in URL #fragments and verified with constant-time timingSafeEqual.',
  },
  {
    threat: 'Replay attacks',
    mitigation:
      'Both client ratchet state and server relay enforce unique messageIds, monotonic counters, and AEAD Associated Data binding.',
  },
  {
    threat: 'Malicious clients',
    mitigation:
      'ECDSA P-256 signatures bind ephemeral ECDH keys; strict server schema validation rejects plaintext fields and oversized payloads.',
  },
  {
    threat: 'Browser-based attacks',
    mitigation:
      'Strict production CSP, no unsafe HTML sinks, and zero private-key persistence in localStorage or sessionStorage.',
  },
  {
    threat: 'Device compromise',
    mitigation:
      'Residual risk: malware, keyloggers, or malicious extensions on an unlocked device can read rendered plaintext.',
  },
  {
    threat: 'Metadata exposure',
    mitigation:
      'No message-body logging, HMAC-salted RAM rate limits, and no-store caching; transport IP/timing remains visible without Tor.',
  },
] as const;

export function SecurityScreen({
  activeRoom,
  connectionStatus,
  localFingerprint,
  peers,
  health,
  onToggleVerifyPeer,
  onRefreshHealth,
}: SecurityScreenProps) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 md:py-12">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="max-w-2xl">
          <p className="technical-kicker">Verification interface / live state</p>
          <h1 className="editorial-display mt-4 text-[clamp(3.8rem,8vw,7.5rem)] text-slate-50">
            Security / Threat model
          </h1>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Live session verification, cryptographic primitives, RAM-only retention policy, and
            honest limitations of browser-based communication.
          </p>
        </div>
        <PWAInstallButton variant="secondary" />
      </div>

      {/* Active Session & Key Verification */}
      <section className="mt-8 grid gap-6 md:grid-cols-2">
        <article className="stealth-card rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-100">
              Active Session and Key Verification
            </h2>
          </div>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Active Room</dt>
              <dd className="font-mono text-xs tabular-nums text-slate-100">
                {activeRoom ? `${activeRoom.roomCode} (${connectionStatus})` : 'None'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Private Key Storage</dt>
              <dd className="font-mono text-xs text-slate-200">
                Non-extractable CryptoKey (RAM only)
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Ratchet Suite</dt>
              <dd className="font-mono text-xs text-slate-200">
                ECDH P-256 · HKDF-SHA-256 · AES-256-GCM
              </dd>
            </div>
          </dl>

          {localFingerprint && (
            <div className="mt-4 border-t border-slate-800 pt-4">
              <span className="block text-xs font-medium text-slate-400">
                Your Ephemeral Identity Fingerprint
              </span>
              <p className="mt-1.5 rounded-lg border border-slate-800 bg-[#090D16] p-2.5 font-mono text-xs tabular-nums text-slate-200 leading-relaxed">
                {localFingerprint}
              </p>
            </div>
          )}
        </article>

        <article className="stealth-card rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <ServerOff className="h-5 w-5 text-indigo-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-100">Data Retention Policy</h2>
            </div>
            <button
              type="button"
              onClick={() => void onRefreshHealth()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Check Relay
            </button>
          </div>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Relay Server</dt>
              <dd className="font-mono text-xs text-slate-100">
                {health.status === 'connected' ? 'Operational (RAM-only)' : health.status}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Message Database</dt>
              <dd className="font-mono text-xs text-slate-200">None (zero disk persistence)</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Offline Delivery</dt>
              <dd className="font-mono text-xs text-amber-300">
                Unavailable in RAM-only mode
              </dd>
            </div>
          </dl>
          <p className="mt-4 border-t border-slate-800 pt-4 text-xs text-slate-400 leading-relaxed">
            Server restarts immediately purge all room tokens and undelivered transient ciphertext
            queues. No message bodies are written to server logs or analytics.
          </p>
        </article>
      </section>

      {/* Pairwise Peer Safety Numbers */}
      {activeRoom && (
        <section className="mt-8 rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center gap-2.5 border-b border-slate-800 pb-4">
            <ShieldCheck className="h-5 w-5 text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-100">
              Pairwise Peer Safety Numbers ({peers.length})
            </h2>
          </div>

          {peers.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No other participants have joined {activeRoom.roomCode} yet. Safety numbers appear once
              another user connects.
            </p>
          ) : (
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              {peers.map((peer) => (
                <div
                  key={peer.participantId}
                  className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-[#090D16] p-4 sm:flex-row sm:items-center"
                >
                  <div className="shrink-0 self-start rounded-lg bg-white p-2">
                    <QRCodeSVG
                      value={JSON.stringify({
                        room: activeRoom.roomCode,
                        safety: peer.pairwiseSafetyNumber,
                      })}
                      size={96}
                      bgColor="#FFFFFF"
                      fgColor="#090D16"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-100">
                        {peer.alias}
                      </span>
                      <span
                        className={`font-mono text-xs ${
                          peer.signatureValid ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {peer.signatureValid ? 'Sig Valid' : 'Sig Invalid'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] tabular-nums text-slate-300 leading-relaxed">
                      {peer.pairwiseSafetyNumber}
                    </p>
                    <button
                      type="button"
                      onClick={() => onToggleVerifyPeer(peer.participantId)}
                      className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        peer.verifiedByUser
                          ? 'border border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                          : 'bg-indigo-600 text-white hover:bg-indigo-500'
                      }`}
                    >
                      {peer.verifiedByUser ? 'Verified Out-of-Band' : 'Mark as Verified'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Documented Threat Model */}
      <section className="mt-8 rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex items-center gap-2.5 border-b border-slate-800 pb-4">
          <Lock className="h-5 w-5 text-indigo-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-100">Documented Threat Model</h2>
        </div>

        <div className="mt-4 divide-y divide-slate-800">
          {THREAT_MODEL.map((entry) => (
            <div
              key={entry.threat}
              className="grid gap-2 py-3.5 sm:grid-cols-[220px_1fr] sm:items-start"
            >
              <div className="text-sm font-medium text-slate-100">{entry.threat}</div>
              <div className="text-sm text-slate-300 leading-relaxed">{entry.mitigation}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Honest Browser Limitations */}
      <section className="mt-8 rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-5 w-5 text-amber-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-100">
            Browser-Based Limitations & Audit Disclaimer
          </h2>
        </div>
        <ul className="mt-4 space-y-2.5 text-sm text-slate-300 leading-relaxed">
          <li>
            1. Screenshot prevention cannot be enforced reliably by web applications; recipients can
            capture or photograph displayed messages.
          </li>
          <li>
            2. Compromised devices, malicious browser extensions, or OS keyloggers operate outside
            the browser sandbox and can read decrypted screen content.
          </li>
          <li>
            3. Private keys kept only in JS memory are intentionally lost on tab close or page
            refresh, trading long-term persistence for zero storage residue.
          </li>
          <li>
            4. STEALTH is an educational/engineering implementation and does not claim to be more
            secure than WhatsApp or Signal without independent cryptographic audits.
          </li>
        </ul>
      </section>
    </div>
  );
}
