import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div
      role="status"
      className="no-print fixed top-3 left-4 right-4 max-w-[440px] mx-auto z-50 flex items-center justify-center gap-2 rounded-full bg-amber-500 text-white px-4 py-2 text-xs font-semibold shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5" />
      Offline — showing cached data
    </div>
  );
}
