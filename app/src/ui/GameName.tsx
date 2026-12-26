import { useState } from 'react';
import { FolderOpen, ScanSearch } from 'lucide-react';
import { validGameName } from '../core/games';
import { messageOf, Notice } from './shared';

/** Read a single snapshot without entering the watcher, requesting a slot or touching USB. */
export function GameCheck({ names, single = false, disabled }: { names: string[]; single?: boolean; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, show] = useState('');
  const check = window.unleashed?.running;
  if (!check) return null;
  const test = async () => {
    setBusy(true);
    show('');
    try {
      const found = await check(names);
      const matches = names.filter(name => found.includes(name));
      if (!matches.length) show(single ? 'No match. Start the game and check its executable name.' : 'No enabled game matches right now.');
      else if (single) show('Running now · ' + matches[0]);
      else show('First match · ' + matches[0] + (matches.length > 1 ? ' · Also running · ' + matches.slice(1).join(', ') : ''));
    } catch { show('Couldn’t check running games. Check system permissions and try again.'); }
    finally { setBusy(false); }
  };
  return <div className="row game-check">
    <button className="btn" disabled={busy || disabled} onClick={() => void test()}><ScanSearch/>{busy ? 'Checking…' : single ? 'Test match' : 'Test rules'}</button>
    <small role="status">{result || 'Checks once without switching profiles.'}</small>
  </div>;
}

export function GameName({ game, set }: { game: string; set: (game: string) => void }) {
  const [picking, lock] = useState(false);
  const [error, warn] = useState('');
  const pick = window.unleashed?.chooseGame;
  const choose = async () => {
    lock(true);
    warn('');
    try {
      const next = await pick?.();
      if (next && validGameName(next)) set(next);
      else if (next !== undefined) warn('Choose a game executable or enter its name.');
    } catch (e) { warn(messageOf(e)); }
    finally { lock(false); }
  };
  const name = game.trim();
  return <div className="stack">
    <label className="stack">Executable name<input autoFocus value={game} disabled={picking}
      onChange={e => { set(e.target.value); warn(''); }} maxLength={128}
      placeholder={window.unleashed?.platform === 'win32' ? 'DCS.exe' : 'X-Plane'}/></label>
    {pick && <div className="row">
      <button className="btn" disabled={picking} onClick={() => void choose()}><FolderOpen/>Choose game</button>
      <small>Only the executable name is saved.</small>
    </div>}
    {error && <Notice kind="warn">{error}</Notice>}
    <GameCheck key={name} names={[name]} single disabled={picking || !name || !validGameName(name)}/>
  </div>;
}
