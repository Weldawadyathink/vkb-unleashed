import { useState } from 'react';
import { Download } from 'lucide-react';
import { BLOCK_SIZE } from '../core/block';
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
  const legacy = session.original.length !== BLOCK_SIZE;
  return <div className="inventory">
    <p className="dim">{legacy ? 'The backup includes the primary profile. Check USB information to confirm the controller generation before an update.' : mask === undefined ?
      'Backup includes the primary profile only unless you read the onboard inventory. Save any other profiles separately if the inventory is unavailable.' :
      'Profile slots to back up · ' + slotNumbers(mask).join(', ') + '. Refresh if onboard settings have changed.'}</p>
    {canReadStrings(session) && <button className="link" onClick={() => {
      onChange?.();
      actions.run(async progress => {
        progress(legacy ? 'Checking USB device information…' : 'Reading the profile inventory…');
        await readMetadata(session, 'info');
      }, () => {});
    }}>{legacy ? 'Read device info' : mask === undefined ? 'Read onboard inventory' : 'Refresh onboard inventory'}</button>}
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
