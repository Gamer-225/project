import type {ExpirationDurationSeconds} from '../types/stealth.ts';

export const EXPIRATION_OPTIONS: ReadonlyArray<{
  value: ExpirationDurationSeconds;
  label: string;
  shortLabel: string;
}> = [
  {value: 30, label: '30 seconds', shortLabel: '30s'},
  {value: 60, label: '1 minute', shortLabel: '1m'},
  {value: 300, label: '5 minutes', shortLabel: '5m'},
  {value: 900, label: '15 minutes', shortLabel: '15m'},
  {value: 3600, label: '1 hour', shortLabel: '1h'},
];

export function formatDurationLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (mins < 60) {
    return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins === 0 ? `${hrs}h` : `${hrs}h ${remMins}m`;
}

export function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.ceil(msRemaining / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function generateEphemeralId(prefix: string, byteLength = 6): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = '';
  for (const byte of bytes) {
    token += alphabet[byte % alphabet.length];
  }
  if (byteLength === 8) {
    return `${prefix}-${token.slice(0, 4)}-${token.slice(4, 8)}`;
  }
  return `${prefix}-${token}`;
}
