import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RecapUsage } from '../api/recaps';
import { getRecapUsage } from '../api/recaps';

function duration(seconds: number) {
  if (seconds >= 3600) { const hours = Math.round(seconds / 3600); return `${hours} hour${hours === 1 ? '' : 's'}`; }
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

interface Props {
  /** A smaller, one-line version for under the recap button. */
  compact?: boolean;
  /** Change this (e.g. after a recap is made) to reload the numbers. */
  refreshKey?: unknown;
}

/** How many new recaps you've made today and how many are left. Cached recaps don't count. */
export default function UsageMeter({ compact = false, refreshKey }: Props) {
  const [usage, setUsage] = useState<RecapUsage | null>(null);

  useEffect(() => {
    let active = true;
    getRecapUsage().then((value) => { if (active) setUsage(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [refreshKey]);

  if (!usage) return compact ? null : <div className="usage-meter skeleton" style={{ height: 64 }} aria-hidden="true" />;

  if (!usage.signedIn && usage.guest) {
    const { remaining, limit } = usage.guest;
    return (
      <div className={`usage-meter ${compact ? 'compact' : ''}`}>
        <div className="usage-row">
          <span>{remaining > 0 ? `${remaining} free recap${remaining === 1 ? '' : 's'} left` : 'Free recap used'}</span>
          <Link to="/signup">Create a free account for more</Link>
        </div>
        {!compact && <Bar used={limit - remaining} limit={limit} />}
      </div>
    );
  }

  const { daily, burst, global } = usage;
  const level = daily.remaining === 0 ? 'empty' : daily.remaining <= Math.max(1, Math.ceil(daily.limit * 0.2)) ? 'low' : 'ok';
  const burstFull = burst.remaining === 0 && daily.remaining > 0;
  const siteFull = global ? global.remaining === 0 : false;

  return (
    <div className={`usage-meter ${compact ? 'compact' : ''} ${level}`}>
      <div className="usage-row">
        <span><strong>{daily.remaining}</strong> of {daily.limit} new recaps left today</span>
        {daily.used > 0 && daily.resetsIn > 0 && <span className="muted">Resets in {duration(daily.resetsIn)}</span>}
      </div>
      <Bar used={daily.used} limit={daily.limit} />
      {burstFull && <p className="usage-note">You’ve made {burst.limit} recaps in a row. More in {duration(burst.resetsIn)}.</p>}
      {siteFull && <p className="usage-note">Afterword has reached its recap limit for today. Saved and already-made recaps still work.</p>}
      {!compact && <p className="usage-help">Only new recaps count. Opening saved recaps, or a recap someone has already made for the same episodes, is free. Up to {burst.limit} new recaps every 10 minutes.</p>}
    </div>
  );
}

function Bar({ used, limit }: { used: number; limit: number }) {
  const percent = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="usage-bar" role="progressbar" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label={`${used} of ${limit} used`}>
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}
