import { useState } from 'react';

/** Store icon, or the app's initial when there is no icon or it fails to load. */
export function AppIcon({ name, iconUrl }: { name: string; iconUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!iconUrl || failed) {
    return <span className="admobAppIcon placeholder" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>;
  }
  return (
    <img
      className="admobAppIcon"
      src={iconUrl}
      alt=""
      width={36}
      height={36}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
