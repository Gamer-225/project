import {ArrowRight, Lock, RefreshCw, ShieldCheck} from 'lucide-react';
import {PWAInstallButton} from '../components/PWAInstallButton.tsx';
import type {AppScreen, BackendHealthState} from '../types/stealth.ts';

interface LandingScreenProps {
  onNavigate: (screen: AppScreen) => void;
  health: BackendHealthState;
  onRefreshHealth: () => Promise<void>;
}

const SECURITY_PRINCIPLES = [
  {
    index: '01.',
    title: 'Client-Side Double Ratchet E2EE',
    description:
      'Non-extractable ECDSA and ECDH P-256 keys are generated strictly in device memory. Every message uses a unique HKDF-derived AES-256-GCM key.',
  },
  {
    index: '02.',
    title: 'Zero Permanent History',
    description:
      'The backend relays ciphertext solely in RAM with zero database storage. Server restarts or room expiration permanently purge all session state.',
  },
  {
    index: '03.',
    title: 'Anonymous Ephemeral Access',
    description:
      'No phone number, email address, or permanent registration is required. Rooms authenticate via high-entropy URL-fragment invitation tokens.',
  },
  {
    index: '04.',
    title: 'Honest Threat Boundaries',
    description:
      'Browser applications cannot stop OS screenshots or compromised endpoints. Always verify pairwise Safety Numbers out-of-band before sharing sensitive data.',
  },
] as const;

export function LandingScreen({onNavigate, health, onRefreshHealth}: LandingScreenProps) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-16">
      <section className="grid gap-10 lg:grid-cols-[1.25fr_0.75fr] lg:items-start">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-400">
            <span>End-to-End Encrypted Relay</span>
            <span aria-hidden="true">·</span>
            <span>RAM-Only Architecture</span>
            <span aria-hidden="true">·</span>
            <span>No Account Required</span>
          </div>

          <h1
            className="max-w-2xl font-display text-3xl font-bold tracking-tight text-slate-50 sm:text-5xl leading-[1.12]"
            style={{textWrap: 'balance'}}
          >
            Private conversations without permanent records.
          </h1>

          <p className="max-w-xl text-base text-slate-300 leading-relaxed sm:text-lg">
            STEALTH creates temporary encrypted chat rooms where messages are encrypted on your
            device, relayed only as authenticated ciphertext, and automatically purged when timers
            expire.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('create')}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              Create Private Room
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('join')}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#111827] px-5 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:border-slate-600 hover:bg-slate-800 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              Join Existing Room
            </button>

            <PWAInstallButton variant="secondary" />
          </div>
        </div>

        <aside className="stealth-card rounded-xl border border-slate-800 bg-[#111827] p-6">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-indigo-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-100">Relay Status</h2>
            </div>
            <button
              type="button"
              onClick={() => void onRefreshHealth()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${health.status === 'checking' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Verify
            </button>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">WebSocket Relay</dt>
              <dd className="font-mono text-xs tabular-nums text-slate-100">
                {health.status === 'connected'
                  ? 'Operational'
                  : health.status === 'checking'
                    ? 'Checking...'
                    : 'Unreachable'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Storage Policy</dt>
              <dd className="font-mono text-xs text-slate-100">
                {health.storage ?? 'ram-only'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Cipher Suite</dt>
              <dd className="font-mono text-xs text-slate-200">ECDH-P256 / AES-256-GCM</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Active Ephemeral Rooms</dt>
              <dd className="font-mono text-xs tabular-nums text-slate-100">
                {health.activeRooms ?? 0}
              </dd>
            </div>
          </dl>

          <div className="mt-5 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 transition-colors hover:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Inspect threat model and key verification
            </button>
          </div>
        </aside>
      </section>

      <section className="mt-16 border-t border-slate-800/80 pt-12">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-100">
            Privacy-first architecture
          </h2>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Built to minimize retained metadata while keeping all cryptographic operations inside the
            client browser.
          </p>
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          {SECURITY_PRINCIPLES.map((principle) => (
            <article
              key={principle.index}
              className="rounded-xl border border-slate-800 bg-[#111827] p-6"
            >
              <h3 className="text-base font-semibold text-slate-100">
                <span className="mr-2 font-mono text-sm tabular-nums text-indigo-400">
                  {principle.index}
                </span>
                {principle.title}
              </h3>
              <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                {principle.description}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
