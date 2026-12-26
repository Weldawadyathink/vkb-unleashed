import { Joystick, Check, ChevronRight, FileText, Gamepad2, ListRestart, Usb } from 'lucide-react';
import type { GameControl } from '../gameDetection';
import type { Session } from '../session';

export interface WorkspaceStatus {
  session: Session;
  gladiator?: {
    hand: 'left' | 'right';
    mount: 'standard' | 'omni' | null;
    refresh: () => void;
    stage: (before: Uint8Array, next: Uint8Array) => boolean;
    setGladiator: (parts: import('../core/gladiator').GladiatorParts) => boolean;
    sheet: () => import('../core/bindings').Sheet;
    diagram: () => {
      block: Uint8Array; controls: Map<number, import('../core/wiring').Control>;
      dirty: boolean; apply: (next: import('../core/bindings').Sheet) => void;
    };
    jump: (target: 'stick' | 'bindings' | 'buttons' | 'axes' | 'diagnostics' | 'calibrate', index?: number) => void;
  };
  dirty?: boolean;
  profileChanged?: boolean;
  busy?: boolean;
  gone?: boolean;
  armed?: boolean;
  games?: GameControl;
  stopV20?: () => void;
  gameStatus?: string;
  attention?: boolean;
}

export type OpenWorkspace = WorkspaceStatus & { id: number };

// File drafts and V20 records share the switcher, but only standard
// sessions can be sources and destinations for controller links.
export type WorkspaceItem = Omit<OpenWorkspace, 'session'> & { session: Pick<Session, 'source' | 'name'> };

export function pairedSources(entries: WorkspaceItem[]) {
  return (['device', 'file', 'demo'] as const).filter(source =>
    ['left', 'right'].every(hand => entries.some(e => e.session.source === source && e.gladiator?.hand === hand)));
}

export function WorkspaceList({ entries, current, resume, busy, manageGames, dual }: {
  dual: () => void;
  entries: WorkspaceItem[]; current?: number; resume: (id: number) => void; busy: boolean; manageGames: () => void;
}) {
  if (!entries.length) return null;
  const paired = pairedSources(entries).length > 0;
  return <section className={'workspace-list' + (current === undefined ? ' home-list' : '')} aria-label="Open workspaces">
    {current === undefined && <h2>Open workspaces</h2>}
    <div>
      {entries.map(({ id, session, dirty, gone, armed, gameStatus, attention }) => {
        const selected = current === id;
        const Icon = session.source === 'file' ? FileText : session.source === 'demo' ? Gamepad2 : Usb;
        const status = gone ? 'Disconnected' : session.source === 'device' ? 'Connected' : session.source === 'demo' ? 'Demo' : 'Offline file';
        return <button key={id} onClick={() => resume(id)} disabled={busy} aria-current={selected ? 'true' : undefined}>
          <Icon size={19}/>
          <span>
            <b>{session.name}</b>
            <small>{status} · #{id}{dirty && <span className="pill warn">Unsaved</span>}{armed && <span className="pill ok">Game detection</span>}</small>
            {gameStatus && <small className={attention ? 'needs-attention' : ''}>{gameStatus}</small>}
          </span>
          {selected ? <Check size={17}/> : <ChevronRight size={17}/>}
        </button>;
      })}
    </div>
    {entries.some(e => e.gladiator) && !paired &&
      <p className="dim">Open the opposite Space Combat grip to see both sticks together in Dual Gladiators.</p>}
    {paired && <button className="manage-games" onClick={dual} disabled={busy}>
      <Joystick size={18}/>Dual Gladiators
    </button>}
    {entries.some(e => e.games || e.stopV20) && <button className="manage-games" onClick={manageGames} disabled={busy}>
      <ListRestart size={18}/>Manage game detection
    </button>}
  </section>;
}
