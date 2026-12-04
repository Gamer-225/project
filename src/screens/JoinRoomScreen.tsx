import {useEffect, useState, type FormEvent} from 'react';
import {AlertCircle, ArrowRight, KeyRound} from 'lucide-react';
import type {ExpirationDurationSeconds, RoomSession} from '../types/stealth.ts';
import {generateEphemeralId} from '../utils/formatters.ts';
import {resolveApiUrl} from '../utils/apiConfig.ts';

interface JoinRoomScreenProps {
  initialInvite?: {roomCode: string; inviteToken: string} | null;
  onJoinRoom: (room: RoomSession) => void;
}

export function parseInviteInput(rawInput: string): {
  roomCode: string;
  inviteToken: string;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed, 'https://stealth.local');
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    const queryParams = url.searchParams;

    const code = (hashParams.get('room') ?? queryParams.get('room') ?? '').trim().toUpperCase();
    const token = (hashParams.get('t') ?? queryParams.get('t') ?? '').trim();

    if (/^[A-Z0-9-]{6,24}$/.test(code) && token.length >= 16) {
      return {roomCode: code, inviteToken: token};
    }
  } catch {
    return null;
  }

  return null;
}

export function JoinRoomScreen({initialInvite, onJoinRoom}: JoinRoomScreenProps) {
  const [inviteLink, setInviteLink] = useState('');
  const [roomCode, setRoomCode] = useState(initialInvite?.roomCode ?? '');
  const [inviteToken, setInviteToken] = useState(initialInvite?.inviteToken ?? '');
  const [alias, setAlias] = useState('Guest');
  const [isValidating, setIsValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialInvite) {
      setRoomCode(initialInvite.roomCode);
      setInviteToken(initialInvite.inviteToken);
    }
  }, [initialInvite]);

  const handleLinkPaste = (value: string) => {
    setInviteLink(value);
    setError(null);
    const parsed = parseInviteInput(value);
    if (parsed) {
      setRoomCode(parsed.roomCode);
      setInviteToken(parsed.inviteToken);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseInviteInput(inviteLink);
    const resolvedCode = (parsed?.roomCode ?? roomCode).trim().toUpperCase();
    const resolvedToken = (parsed?.inviteToken ?? inviteToken).trim();

    if (!/^[A-Z0-9-]{6,24}$/.test(resolvedCode) || resolvedToken.length < 16) {
      setError('Paste a complete invitation link or enter both a valid room code and invite token.');
      return;
    }

    setIsValidating(true);
    setError(null);

    try {
      const response = await fetch(resolveApiUrl('/api/rooms/validate'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        cache: 'no-store',
        body: JSON.stringify({
          roomCode: resolvedCode,
          inviteToken: resolvedToken,
        }),
      });

      const data = (await response.json()) as {
        roomCode?: string;
        createdAt?: number;
        expiresAt?: number;
        defaultMessageTtlSeconds?: ExpirationDurationSeconds;
        error?: string;
      };

      if (!response.ok || !data.roomCode || !data.expiresAt) {
        setError(data.error ?? 'Room could not be verified or has already expired.');
        return;
      }

      const origin =
        typeof window !== 'undefined' ? window.location.origin : 'https://stealth.local';
      const ttl = data.defaultMessageTtlSeconds ?? 60;
      const remainingSeconds = Math.max(
        30,
        Math.ceil((data.expiresAt - Date.now()) / 1000),
      ) as ExpirationDurationSeconds;

      onJoinRoom({
        roomCode: data.roomCode,
        inviteToken: resolvedToken,
        inviteUrl: `${origin}/#room=${encodeURIComponent(data.roomCode)}&t=${encodeURIComponent(resolvedToken)}`,
        roomExpirySeconds: remainingSeconds,
        messageExpirySeconds: ttl,
        localAlias: alias.trim() || 'Anonymous',
        localUserId: generateEphemeralId('USR', 6),
        createdAt: data.createdAt ?? Date.now(),
        expiresAt: data.expiresAt,
      });
    } catch {
      setError('Unable to reach relay server to validate invitation.');
    } finally {
      setIsValidating(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 md:py-12">
      <div className="mx-auto max-w-xl">
        <div className="editorial-panel p-6 sm:p-8">
          <p className="technical-kicker">Secure session / invitation</p>
          <div className="mt-3 flex items-start gap-3">
            <KeyRound className="mt-1 h-5 w-5 shrink-0 text-indigo-400" aria-hidden="true" />
            <h1 className="editorial-display text-[clamp(3.2rem,12vw,5.5rem)] text-slate-50">
              Join room
            </h1>
          </div>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Paste a STEALTH invitation link to automatically populate the room code and token, then
            establish your client-side cryptographic identity.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
            <div>
              <label htmlFor="invite-link" className="block text-sm font-medium text-slate-200">
                Invitation Link
              </label>
              <input
                id="invite-link"
                type="text"
                value={inviteLink}
                onChange={(event) => handleLinkPaste(event.target.value)}
                placeholder="https://.../#room=STL-XXXX-XXXX&t=..."
                className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:font-sans placeholder:text-sm placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="room-code-input" className="block text-xs font-medium text-slate-300">
                  Room Code
                </label>
                <input
                  id="room-code-input"
                  type="text"
                  value={roomCode}
                  onChange={(event) => {
                    setRoomCode(event.target.value.toUpperCase());
                    setError(null);
                  }}
                  placeholder="STL-XXXX-XXXX"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="token-input" className="block text-xs font-medium text-slate-300">
                  Invitation Token
                </label>
                <input
                  id="token-input"
                  type="password"
                  value={inviteToken}
                  onChange={(event) => {
                    setInviteToken(event.target.value);
                    setError(null);
                  }}
                  placeholder="Token from invite"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="guest-alias" className="block text-sm font-medium text-slate-200">
                Ephemeral Alias (in-memory only)
              </label>
              <input
                id="guest-alias"
                type="text"
                maxLength={24}
                value={alias}
                onChange={(event) => setAlias(event.target.value)}
                placeholder="Anonymous"
                className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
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

            <button
              type="submit"
              disabled={isValidating}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              {isValidating ? 'Verifying Room Access...' : 'Establish Encrypted Session'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
