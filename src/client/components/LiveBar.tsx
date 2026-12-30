import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import type { MatchSummary } from './Ui.tsx';

type Open = MatchSummary & { mySide: 'home' | 'away' | null; ready: { home: boolean; away: boolean } };

/**
 * A bar under the site's top bar on every page but the pitch itself, while any match is open on the virtual pitch:
 * your own game first (and whether it is waiting for you), then the others, which anyone can watch.
 */
export function LiveBar() {
  const { me } = useAuth();
  const { pathname } = useLocation();
  const onPitch = /^\/matches\/\d+\/board/.test(pathname) || /^\/practice\/\d+/.test(pathname);
  const [list, setList] = useState<Open[]>([]);
  useEffect(() => {
    if (!me || onPitch) return;
    let gone = false;
    const load = () => { if (!document.hidden) api.get<Open[]>('/live').then((r) => { if (!gone) setList(r); }).catch(() => {}); };
    load();
    const t = setInterval(load, 20_000);
    return () => { gone = true; clearInterval(t); };
  }, [me?.id, onPitch, pathname]);
  if (!me || onPitch || !list.length) return null;
  const mine = list.filter((m) => m.mySide);
  const others = list.filter((m) => !m.mySide);
  const name = (m: Open) => `${m.home?.name} v ${m.away?.name}`;
  const say = (m: Open) => {
    if (m.online === 'live') return m.mySide ? 'Your match is live' : 'Live';
    if (m.mySide && !m.ready[m.mySide]) return 'Your opponent is waiting for you to start';
    return m.mySide ? 'Waiting for your opponent to start' : 'Waiting to kick off';
  };
  const shown = [...mine, ...others].slice(0, mine.length ? Math.max(mine.length, 1) : 2);
  const more = list.length - shown.length;
  return (
    <div className={`live-bar${mine.length ? ' mine' : ''}`} role="region" aria-label="Open matches on the virtual pitch">
      <div className="lb-inner">
        {shown.map((m) => (
          <Link key={m.id} to={`/matches/${m.id}/board`} className="lb-item">
            <span className={`live-pill${m.online === 'live' ? '' : ' waiting'}`}>{m.online === 'live' ? 'Live' : 'Open'}</span>
            <span className="lb-text"><b>{say(m)}:</b> {name(m)}</span>
            <span className="lb-go">{m.mySide ? 'Go to the pitch' : 'Watch'} →</span>
          </Link>
        ))}
        {more > 0 && <Link to="/" className="lb-more">+{more} more on the pitch</Link>}
      </div>
    </div>
  );
}
