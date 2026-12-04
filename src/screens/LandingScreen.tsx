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
    index: '01',
    title: 'Private by Design',
    label: 'IDENTITY / MEMORY',
    description:
      'ECDSA and ECDH P-256 keys are generated and retained only in device memory. No account, name, or permanent identity is required.',
  },
  {
    index: '02',
    title: 'Keys Stay Local',
    label: 'DOUBLE RATCHET',
    description:
      'Every message uses client-derived HKDF keys and AES-256-GCM authenticated encryption. Ciphertext alone crosses the relay.',
  },
  {
    index: '03',
    title: 'Nothing Retained',
    label: 'RAM-ONLY RELAY',
    description:
      'Room state and queued ciphertext expire in memory. Server restarts and room expiration permanently remove the session.',
  },
  {
    index: '04',
    title: 'Devices Verified',
    label: 'OUT-OF-BAND',
    description:
      'Pairwise Safety Numbers make key substitution visible. Compare them through a trusted channel before sharing sensitive information.',
  },
] as const;

const TICKER_ITEMS = [
  'END-TO-END ENCRYPTION',
  'RAM-ONLY RELAY',
  'NO ACCOUNT REQUIRED',
  'EPHEMERAL SESSIONS',
  'AES-256-GCM',
];

export function LandingScreen({onNavigate, health, onRefreshHealth}: LandingScreenProps) {
  const ticker = [...TICKER_ITEMS, ...TICKER_ITEMS];

  return (
    <div className="stealth-page">
      <section className="mx-auto max-w-[1440px] px-4 pt-10 sm:px-6 md:px-10 md:pt-16 lg:px-12 lg:pt-20">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.42fr)_minmax(320px,0.58fr)] lg:gap-12">
          <div className="flex min-w-0 flex-col justify-between">
            <div>
              <p className="technical-kicker">Encrypted relay / memory-only</p>
              <h1 className="editorial-display mt-6 max-w-5xl text-[clamp(4.3rem,10.2vw,9.8rem)] text-slate-50">
                Your words.
                <br />
                <span className="text-[#92999F]">Your keys.</span>
              </h1>
            </div>

            <div className="mt-9 grid items-end gap-6 border-t border-slate-800 pt-6 sm:grid-cols-[minmax(0,1fr)_auto]">
              <p className="max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
                Temporary rooms for conversations that leave no permanent readable record.
                Cryptographic operations stay on your device.
              </p>

              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => onNavigate('create')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-3 rounded-none bg-indigo-600 px-5 text-sm font-semibold text-white hover:-translate-y-0.5 hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Create private room
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('join')}
                  className="min-h-[48px] rounded-none border border-slate-700 bg-transparent px-5 text-sm font-medium text-slate-100 hover:border-slate-500 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  Join existing
                </button>
              </div>
            </div>
          </div>

          <aside className="editorial-panel self-end">
            <div className="flex min-h-16 items-center justify-between border-b border-slate-800 px-5">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-indigo-400" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold uppercase tracking-wide text-slate-100">
                  Relay status
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void onRefreshHealth()}
                className="inline-flex min-h-9 items-center gap-2 border-l border-slate-800 pl-4 text-xs text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${health.status === 'checking' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Verify
              </button>
            </div>

            <dl>
              {[
                ['WebSocket relay', health.status === 'connected' ? 'Operational' : health.status === 'checking' ? 'Checking' : 'Unreachable'],
                ['Storage policy', health.storage ?? 'RAM-only'],
                ['Cipher suite', 'ECDH-P256 / AES-256-GCM'],
                ['Active rooms', String(health.activeRooms ?? 0).padStart(2, '0')],
              ].map(([label, value], index) => (
                <div
                  key={label}
                  className={`grid min-h-14 grid-cols-[1fr_auto] items-center gap-4 px-5 ${
                    index < 3 ? 'border-b border-slate-800' : ''
                  }`}
                >
                  <dt className="technical-kicker text-[0.64rem]">{label}</dt>
                  <dd className="font-mono text-[0.68rem] tabular-nums text-slate-100">{value}</dd>
                </div>
              ))}
            </dl>

            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="flex min-h-14 w-full items-center justify-between border-t border-slate-800 px-5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
            >
              <span className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                Threat model
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </aside>
        </div>
      </section>

      <div className="technical-ticker mt-10 md:mt-16" aria-label="STEALTH technical capabilities">
        <div className="technical-ticker-track">
          {ticker.map((item, index) => (
            <span key={`${item}-${index}`}>{item}</span>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 md:px-10 md:py-20 lg:px-12">
        <div className="grid gap-5 border-b border-slate-800 pb-8 md:grid-cols-[0.45fr_1.55fr] md:items-end">
          <p className="technical-kicker">Architecture / 04 principles</p>
          <h2 className="editorial-display text-[clamp(3.4rem,7vw,7rem)] text-slate-50">
            Communication
            <br />
            without exposure.
          </h2>
        </div>

        <div className="divide-y divide-slate-800">
          {SECURITY_PRINCIPLES.map((principle) => (
            <article
              key={principle.index}
              className="group grid gap-5 py-7 md:grid-cols-[120px_0.75fr_1fr] md:items-start md:py-9"
            >
              <span className="editorial-display text-5xl text-[#646B72] transition-colors duration-160 group-hover:text-slate-50">
                {principle.index}
              </span>
              <div>
                <p className="technical-kicker mb-3 text-indigo-400">{principle.label}</p>
                <h3 className="font-display text-3xl font-bold uppercase leading-none text-slate-100 sm:text-4xl">
                  {principle.title}
                </h3>
              </div>
              <p className="max-w-xl text-sm leading-7 text-slate-400">
                {principle.description}
              </p>
            </article>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-5">
          <PWAInstallButton variant="secondary" />
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-slate-500">
            Browser endpoint / keys in memory
          </p>
        </div>
      </section>
    </div>
  );
}
