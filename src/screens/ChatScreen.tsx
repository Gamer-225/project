import {useEffect, useRef, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Info,
  Lock,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import type {
  AppScreen,
  ChatMessage,
  ConnectionStatus,
  ExpirationDurationSeconds,
  RoomSession,
  VerifiedPeerSummary,
} from '../types/stealth.ts';
import {
  EXPIRATION_OPTIONS,
  formatCountdown,
  formatDurationLabel,
} from '../utils/formatters.ts';

interface ChatScreenProps {
  room: RoomSession | null;
  connectionStatus: ConnectionStatus;
  messages: ChatMessage[];
  peers: VerifiedPeerSummary[];
  localFingerprint: string;
  sessionError: string | null;
  onSendMessage: (plaintext: string, ttlSeconds: ExpirationDurationSeconds) => Promise<boolean>;
  onToggleVerifyPeer: (peerId: string) => void;
  onClearLocalMessages: () => void;
  onLeaveRoom: () => void;
  onDestroyRoom: () => void;
  onNavigate: (screen: AppScreen) => void;
}

const CONNECTION_LABELS: Record<ConnectionStatus, string> = {
  disconnected: 'Disconnected',
  connecting: 'Connecting...',
  connected: 'Encrypted Relay Connected',
  reconnecting: 'Reconnecting...',
  expired: 'Session Ended',
};

export function ChatScreen({
  room,
  connectionStatus,
  messages,
  peers,
  localFingerprint,
  sessionError,
  onSendMessage,
  onToggleVerifyPeer,
  onClearLocalMessages,
  onLeaveRoom,
  onDestroyRoom,
  onNavigate,
}: ChatScreenProps) {
  const [draft, setDraft] = useState('');
  const [selectedTtl, setSelectedTtl] = useState<ExpirationDurationSeconds>(
    room?.messageExpirySeconds ?? 60,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showMobileInfo, setShowMobileInfo] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inspectPeer, setInspectPeer] = useState<VerifiedPeerSummary | null>(null);
  const [isSending, setIsSending] = useState(false);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (room) {
      setSelectedTtl(room.messageExpirySeconds);
    }
  }, [room]);

  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length]);

  const handleCopyInvite = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.inviteUrl);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setCopiedInvite(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || isSending || connectionStatus !== 'connected') return;
    setIsSending(true);
    try {
      const sent = await onSendMessage(content, selectedTtl);
      if (sent) {
        setDraft('');
      }
    } finally {
      setIsSending(false);
    }
  };

  if (!room) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="mx-auto max-w-lg rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
          <Lock className="mx-auto h-8 w-8 text-indigo-400" aria-hidden="true" />
          <h1 className="mt-4 text-xl font-semibold text-slate-100">No Active Room Selected</h1>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Create a temporary room or enter an existing invitation link to start an end-to-end
            encrypted conversation.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('create')}
              className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 whitespace-nowrap"
            >
              Create Private Room
            </button>
            <button
              type="button"
              onClick={() => onNavigate('join')}
              className="min-h-[44px] rounded-lg border border-slate-700 bg-[#090D16] px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              Join Room
            </button>
          </div>
        </div>
      </div>
    );
  }

  const roomRemainingMs = Math.max(0, room.expiresAt - nowMs);
  const connectedPeersCount = peers.filter((p) => p.connected).length;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between space-y-6">
      <div className="space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Room Session</h2>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Room Code</dt>
              <dd className="font-mono font-medium tabular-nums text-slate-100">{room.roomCode}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Room Expiry</dt>
              <dd className="font-mono tabular-nums text-slate-100">
                {formatCountdown(roomRemainingMs)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Relay State</dt>
              <dd
                className={`font-mono ${
                  connectionStatus === 'connected'
                    ? 'text-emerald-400'
                    : connectionStatus === 'expired'
                      ? 'text-rose-400'
                      : 'text-amber-300'
                }`}
              >
                {connectionStatus}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Active Peers</dt>
              <dd className="font-mono tabular-nums text-slate-100">{connectedPeersCount}</dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="mt-4 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            {copiedInvite ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                Invitation Link Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Invitation Link
              </>
            )}
          </button>
        </div>

        {/* Participants & Key Verification */}
        <div className="border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Users className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
              Participants ({peers.length + 1})
            </h3>
          </div>

          <div className="mt-3 space-y-2">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-100">{room.localAlias} (You)</span>
                <span className="font-mono text-[11px] text-indigo-400">Local Key</span>
              </div>
              {localFingerprint && (
                <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
                  ID: {localFingerprint.slice(0, 17)}...
                </p>
              )}
            </div>

            {peers.length === 0 ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                Share the invitation link to connect with another participant.
              </p>
            ) : (
              peers.map((peer) => (
                <button
                  key={peer.participantId}
                  type="button"
                  onClick={() => setInspectPeer(peer)}
                  className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-left text-xs transition-colors hover:border-slate-700 hover:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-slate-100">{peer.alias}</span>
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        peer.verifiedByUser ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {peer.verifiedByUser ? 'Verified' : 'Verify Key'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{peer.connected ? 'Online' : 'Reconnecting'}</span>
                    <span className="font-mono tabular-nums">
                      Ratchet {peer.ratchetSendCounter}/{peer.ratchetRecvCounter}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-800 pt-4">
        <button
          type="button"
          onClick={onClearLocalMessages}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Clear Local Messages
        </button>
        <button
          type="button"
          onClick={onLeaveRoom}
          className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 whitespace-nowrap"
        >
          Leave Room
        </button>
        <button
          type="button"
          onClick={onDestroyRoom}
          className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-rose-500/30 bg-rose-950/20 px-3 py-2 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-950/40 whitespace-nowrap"
        >
          Destroy Room for Everyone
        </button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 md:py-6">
      <div className="grid min-h-[calc(100dvh-132px)] md:min-h-[calc(100dvh-112px)] overflow-hidden rounded-xl border border-slate-800 bg-[#111827] lg:grid-cols-[290px_1fr]">
        <aside className="hidden border-r border-slate-800 bg-[#0D1320] p-5 lg:block">
          {sidebarContent}
        </aside>

        <section className="flex flex-col min-w-0">
          {/* Header */}
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
                <h1 className="truncate font-mono text-sm font-semibold tabular-nums text-slate-100">
                  {room.roomCode}
                </h1>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>{CONNECTION_LABELS[connectionStatus]}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Room TTL {formatCountdown(roomRemainingMs)}</span>
                <span aria-hidden="true">·</span>
                <span>{connectedPeersCount} peer(s) online</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                Verify Keys
              </button>

              <button
                type="button"
                onClick={() => setShowMobileInfo(true)}
                aria-label="Open room information"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-700 bg-[#090D16] text-slate-300 transition-colors hover:bg-slate-800 lg:hidden"
              >
                <Info className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {sessionError && (
            <div
              role="alert"
              className="flex items-center gap-2.5 border-b border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-200 sm:px-6"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <span>{sessionError}</span>
            </div>
          )}

          {/* Feed */}
          <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
            {messages.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
                <Lock className="h-7 w-7 text-indigo-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  End-to-end encrypted session ready
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-400 leading-relaxed">
                  {peers.length === 0
                    ? 'Copy the invitation link and open it on another browser, tab, or phone to exchange ECDH keys and start messaging.'
                    : 'Pairwise Double Ratchet keys established. Messages are encrypted before leaving your device and vanish automatically when their timer expires.'}
                </p>
              </div>
            ) : (
              messages.map((message) => {
                const remaining = Math.max(0, message.expiresAt - nowMs);
                return (
                  <div
                    key={message.id}
                    className={`stealth-message max-w-[85%] rounded-lg border px-4 py-3 sm:max-w-md ${
                      message.isOwn
                        ? 'ml-auto border-indigo-500/30 bg-indigo-600/15'
                        : 'mr-auto border-slate-700 bg-[#0D1320]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-[11px] text-slate-400">
                      <span
                        className={`font-medium ${
                          message.isOwn ? 'text-indigo-200' : 'text-slate-200'
                        }`}
                      >
                        {message.senderAlias}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-300">
                        <Clock className="h-3 w-3 text-indigo-400" aria-hidden="true" />
                        {formatCountdown(remaining)}
                      </span>
                    </div>

                    <p className="mt-1.5 text-sm text-slate-100 leading-relaxed break-words">
                      {message.body}
                    </p>

                    {message.isOwn && (
                      <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[11px] text-slate-400">
                        {message.deliveryStatus === 'delivered' ? (
                          <>
                            <CheckCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                            <span>
                              Delivered ({message.ackCount}/{message.targetCount})
                            </span>
                          </>
                        ) : message.deliveryStatus === 'relayed' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-indigo-300" aria-hidden="true" />
                            <span>Relayed</span>
                          </>
                        ) : message.deliveryStatus === 'error' ? (
                          <span className="text-rose-400">Encryption error</span>
                        ) : (
                          <span>Encrypting...</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={feedEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="border-t border-slate-800 bg-[#0D1320] p-3 sm:p-4"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2">
                <label htmlFor="ttl-select" className="sr-only">
                  Disappearing message timer
                </label>
                <select
                  id="ttl-select"
                  value={selectedTtl}
                  onChange={(event) =>
                    setSelectedTtl(Number(event.target.value) as ExpirationDurationSeconds)
                  }
                  disabled={connectionStatus === 'expired'}
                  className="min-h-[44px] rounded-lg border border-slate-700 bg-[#090D16] px-2.5 font-mono text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                >
                  {EXPIRATION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      TTL {formatDurationLabel(option.value)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-1 items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  disabled={connectionStatus !== 'connected'}
                  placeholder={
                    connectionStatus === 'connected'
                      ? peers.length === 0
                        ? 'Waiting for a peer to join...'
                        : 'Send an end-to-end encrypted message...'
                      : 'Connecting to encrypted relay...'
                  }
                  aria-label="Encrypted message input"
                  className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-50 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || isSending || connectionStatus !== 'connected'}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>

      {/* Mobile Session Drawer */}
      {showMobileInfo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Room session details"
          className="fixed inset-0 z-50 flex items-end bg-black/75 lg:hidden"
        >
          <div className="stealth-modal max-h-[85dvh] w-full overflow-y-auto rounded-t-md border-t border-slate-800 bg-[#111827] p-6">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-100">Session Details</span>
              <button
                type="button"
                onClick={() => setShowMobileInfo(false)}
                aria-label="Close session details"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Safety Number Verification Modal */}
      {inspectPeer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="verify-peer-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="stealth-modal w-full max-w-md rounded-md border border-slate-800 bg-[#111827] p-6">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <h3 id="verify-peer-title" className="text-base font-semibold text-slate-100">
                Verify Safety Number · {inspectPeer.alias}
              </h3>
              <button
                type="button"
                onClick={() => setInspectPeer(null)}
                aria-label="Close verification dialog"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 flex flex-col items-center">
              <div className="rounded-xl bg-white p-3">
                <QRCodeSVG
                  value={JSON.stringify({
                    room: room.roomCode,
                    safety: inspectPeer.pairwiseSafetyNumber,
                  })}
                  size={156}
                  bgColor="#FFFFFF"
                  fgColor="#090D16"
                />
              </div>

              <p className="mt-4 text-xs text-slate-400 text-center leading-relaxed">
                Compare these 60 digits with {inspectPeer.alias} over a trusted voice call or in
                person to rule out key-substitution attacks:
              </p>

              <div className="mt-3 w-full rounded-lg border border-slate-800 bg-[#090D16] p-3 text-center font-mono text-xs tracking-wider tabular-nums text-slate-100 leading-relaxed">
                {inspectPeer.pairwiseSafetyNumber}
              </div>

              <div className="mt-4 flex w-full items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onToggleVerifyPeer(inspectPeer.participantId);
                    setInspectPeer((prev) =>
                      prev ? {...prev, verifiedByUser: !prev.verifiedByUser} : null,
                    );
                  }}
                  className={`min-h-[44px] flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                    inspectPeer.verifiedByUser
                      ? 'border border-emerald-500/40 bg-emerald-950/30 text-emerald-200 hover:bg-emerald-950/50'
                      : 'bg-indigo-600 text-white hover:bg-indigo-500'
                  }`}
                >
                  {inspectPeer.verifiedByUser ? 'Marked as Verified' : 'Mark Safety Number Verified'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
