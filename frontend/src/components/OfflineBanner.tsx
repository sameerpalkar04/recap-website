import { useEffect, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useToast } from '../toast';

/** Tells people when they lose their connection, and when it comes back. */
export default function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const wasOffline = useRef(offline);
  const toast = useToast();

  useEffect(() => {
    const goOffline = () => { setOffline(true); wasOffline.current = true; };
    const goOnline = () => {
      setOffline(false);
      if (wasOffline.current) toast('You’re back online.');
      wasOffline.current = false;
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => { window.removeEventListener('offline', goOffline); window.removeEventListener('online', goOnline); };
  }, [toast]);

  if (!offline) return null;
  return (
    <div className="offline-banner" role="status">
      <WifiOff size={16} aria-hidden="true" />
      <span>You’re offline. Shows and recaps won’t load until you reconnect.</span>
    </div>
  );
}
