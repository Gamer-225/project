import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus.ts';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 left-4 right-4 z-50 mx-auto flex max-w-md items-center gap-2.5 rounded-lg border border-amber-500/40 bg-[#161F30] px-3.5 py-2.5 text-xs font-medium text-amber-200 md:bottom-4 md:left-auto md:right-4"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
      <span>Offline mode active. Live relay requires network connectivity.</span>
    </div>
  );
}
