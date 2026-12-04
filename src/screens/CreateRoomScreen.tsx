import {useState} from 'react';
import {AlertCircle, ArrowRight, Check, Copy, QrCode, RefreshCw} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import type {ExpirationDurationSeconds, RoomSession} from '../types/stealth.ts';
import {
  EXPIRATION_OPTIONS,
  formatDurationLabel,
  generateEphemeralId,
} from '../utils/formatters.ts';
import {resolveApiUrl} from '../utils/apiConfig.ts';

interface CreateRoomScreenProps {
  onOpenRoom: (room: RoomSession) => void;
}

export function CreateRoomScreen({onOpenRoom}: CreateRoomScreenProps) {
  const [roomExpiry, setRoomExpiry] = useState<ExpirationDurationSeconds>(900);
  const [messageExpiry, setMessageExpiry] = useState<ExpirationDurationSeconds>(60);
  const [alias, setAlias] = useState('Host');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdSession, setCreatedSession] = useState<RoomSession | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreateRoom = async () => {
    setIsCreating(true);
    setError(null);
    setCopied(false);

    try {
      const response = await fetch(resolveApiUrl('/api/rooms'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        cache: 'no-store',
        body: JSON.stringify({
          roomExpirySeconds: roomExpiry,
          defaultMessageTtlSeconds: messageExpiry,
        }),
      });

      const data = (await response.json()) as {
        roomCode?: string;
        inviteToken?: string;
        createdAt?: number;
        expiresAt?: number;
        defaultMessageTtlSeconds?: ExpirationDurationSeconds;
        error?: string;
      };

      if (!response.ok || !data.roomCode || !data.inviteToken) {
        setError(data.error ?? 'Failed to create temporary room on relay server.');
        return;
      }

      const origin =
        typeof window !== 'undefined' ? window.location.origin : 'https://stealth.local';
      // Store invitation token in URL fragment (#) so it is never sent in HTTP Referer or access logs
      const inviteUrl = `${origin}/#room=${encodeURIComponent(data.roomCode)}&t=${encodeURIComponent(data.inviteToken)}`;

      const session: RoomSession = {
        roomCode: data.roomCode,
        inviteToken: data.inviteToken,
        inviteUrl,
        roomExpirySeconds: roomExpiry,
        messageExpirySeconds: data.defaultMessageTtlSeconds ?? messageExpiry,
        localAlias: alias.trim() || 'Anonymous',
        localUserId: generateEphemeralId('USR', 6),
        createdAt: data.createdAt ?? Date.now(),
        expiresAt: data.expiresAt ?? Date.now() + roomExpiry * 1000,
      };

      setCreatedSession(session);
    } catch {
      setError('Unable to reach the relay server to initialize a room.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!createdSession) return;
    try {
      await navigator.clipboard.writeText(createdSession.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 md:py-12">
      <div className="max-w-5xl">
        <p className="technical-kicker">Room provisioning / 01</p>
        <h1 className="editorial-display mt-4 text-[clamp(3.8rem,8vw,7.5rem)] text-slate-50">
          Create private room
        </h1>
        <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-400">
          Provision a temporary RAM-only room with a high-entropy invitation token embedded in the
          link fragment so the secret never hits server query logs.
        </p>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <section className="stealth-card rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-6">
          <div>
            <label htmlFor="host-alias" className="block text-sm font-medium text-slate-200">
              Ephemeral Display Alias (in-memory only)
            </label>
            <input
              id="host-alias"
              type="text"
              maxLength={24}
              value={alias}
              onChange={(event) => setAlias(event.target.value)}
              placeholder="Anonymous"
              className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-200">Room Expiration Window</span>
            <p className="mt-1 text-xs text-slate-400">
              Room metadata and queued ciphertext are wiped automatically from RAM when expired.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {EXPIRATION_OPTIONS.map((option) => {
                const isSelected = roomExpiry === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setRoomExpiry(option.value)}
                    className={`min-h-[44px] rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-200">
              Default Disappearing Message Timer
            </span>
            <p className="mt-1 text-xs text-slate-400">
              Messages disappear automatically from participant devices once their timer completes.
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {EXPIRATION_OPTIONS.map((option) => {
                const isSelected = messageExpiry === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setMessageExpiry(option.value)}
                    className={`min-h-[44px] rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-5">
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleCreateRoom()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              {createdSession ? (
                <>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {isCreating ? 'Creating...' : 'Generate New Room'}
                </>
              ) : (
                <>
                  {isCreating ? 'Provisioning Room...' : 'Generate Private Room'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>

            {createdSession && (
              <button
                type="button"
                onClick={() =>
                  onOpenRoom({
                    ...createdSession,
                    localAlias: alias.trim() || 'Anonymous',
                  })
                }
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-indigo-500/60 bg-indigo-600/20 px-5 py-2.5 text-sm font-medium text-indigo-100 transition-colors hover:bg-indigo-600/30 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                Enter Encrypted Room
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        <aside className="stealth-card rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-indigo-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-100">Room Invitation</h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              TTL {formatDurationLabel(roomExpiry)}
            </span>
          </div>

          {createdSession ? (
            <div className="mt-6 flex flex-col items-center">
              <div className="rounded-xl bg-white p-4">
                <QRCodeSVG
                  value={createdSession.inviteUrl}
                  size={184}
                  bgColor="#FFFFFF"
                  fgColor="#090D16"
                  level="M"
                />
              </div>

              <div className="mt-5 w-full space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Room Code</span>
                  <span className="font-mono font-medium tabular-nums text-slate-100">
                    {createdSession.roomCode}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Invite Token</span>
                  <span className="font-mono text-slate-300">
                    {createdSession.inviteToken.slice(0, 8)}...
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={createdSession.inviteUrl}
                    aria-label="Room invitation link"
                    className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-300 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite()}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6 flex min-h-[240px] flex-col items-center justify-center text-center">
              <QrCode className="h-8 w-8 text-slate-600" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-200">No active invitation yet</p>
              <p className="mt-1 max-w-xs text-xs text-slate-400 leading-relaxed">
                Select your expiration timers and click Generate Private Room to create a live room
                and QR code.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
