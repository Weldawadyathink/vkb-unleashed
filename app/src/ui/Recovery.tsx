import { useState } from 'react';
import { Download } from 'lucide-react';
import { macroSupport } from '../core/macros';
import { exportRecovery, knownSlots } from '../recovery';
import type { Session } from '../session';
import { canReadStrings, readMetadata } from '../usbMetadata';
import type { DeviceActions } from './operations';
import { range, Toggle } from './shared';

interface Props { session: Session; actions: DeviceActions }
export const slotNumbers = (mask: number) => range(8).filter(i => mask & (1 << i));

export function Inventory({ session, actions, onChange }: Props & { onChange?: () => void }) {
  const mask = knownSlots(session);
  return <div className="inventory">
    <p className="dim">{mask === undefined ?
      'Backup includes the primary profile only unless you read the onboard inventory. Save any other profiles separately if the inventory is unavailable.' :
      'Profile slots to back up · ' + slotNumbers(mask).join(', ') + '. Refresh if onboard settings have changed.'}</p>
    {canReadStrings(session) && <button className="link" onClick={() => actions.run(async progress => {
      progress('Reading the profile inventory…');
      await readMetadata(session, 'info');
    }, () => onChange?.())}>{mask === undefined ? 'Read onboard inventory' : 'Refresh onboard inventory'}</button>}
  </div>;
}

export function Recovery({ session, actions }: Props) {
  const [macros, include] = useState(() => macroSupport(session.original));
  const mask = knownSlots(session);
  return <section className="panel">
    <div className="spread"><h2>Recovery archive</h2>
      <button className="btn" onClick={() => actions.run(p => exportRecovery(session, p, macros), backup =>
        actions.notify('ZIP verified · ' + backup.profiles.size + (backup.profiles.size === 1 ? ' profile' : ' profiles') +
          (backup.macros ? ' and a macro bank' : '') + '.'))}><Download/>Export recovery ZIP</button>
    </div>
    <p className="dim">{mask === undefined ? 'Use Read device info above to include additional onboard profiles. Currently saving slot 0.' :
      'Includes stored profiles in slots ' + slotNumbers(mask).join(', ') + '.'} The archive excludes unsaved edits. Keep it private and open it in Profile library to recover settings.</p>
    {macroSupport(session.original) && <Toggle label="Include the stored macro bank" checked={macros} set={include}/>}
  </section>;
}
