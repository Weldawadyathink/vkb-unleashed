import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { firmwareText, formatName, loadBlockFile } from '../core/block';
import { listProfiles, type Profile } from '../core/library';
import type { RebuildPlan } from '../core/rebuild';
import { planNgRebuild } from '../core/v20Rebuild';
import { RebuildPicker } from './RebuildPicker';
import { Differences } from './V20Compare';
import { messageOf, Modal, Notice, ProfileFile } from './shared';

type Props = { current: Uint8Array; apply: (next: Uint8Array) => void };

export function V20Rebuild({ current, apply }: Props) {
  const [active, show] = useState(false);
  const close = () => show(false);
  return <>
    <button className="btn" onClick={() => show(true)}>Import older profile</button>
    {active && <Modal title="Import older profile" wide onClose={close}>
      <Source current={current} apply={b => { apply(b); close(); }} cancel={close}/>
    </Modal>}
  </>;
}

function Source({ current, apply, cancel }: Props & { cancel: () => void }) {
  const [profiles, entries] = useState<Profile[]>([]);
  const [error, warn] = useState('');
  const [result, choose] = useState<{ name: string; version: string; plan: RebuildPlan }>();
  useEffect(() => {
    void listProfiles().then(entries).catch(() => warn('Saved profiles are unavailable. You can open a file from disk.'));
  }, []);
  const open = (name: string, source: Uint8Array) => {
    try {
      const plan = planNgRebuild(current, source);
      choose({ name, version: formatName(source.length) + ' ' + firmwareText(source), plan });
      warn('');
    } catch (e) { warn(messageOf(e)); }
  };
  if (result) return <>
    <h3>{result.name}</h3>
    <Notice>Offline only. Check that the controls use the same line numbers. Configure Shift buttons separately. Curve gains affect all listed virtual axes.</Notice>
    <RebuildPicker plan={result.plan} cancel={() => choose(undefined)} apply={apply}
      title={<>{result.version} <ArrowRight size={15}/> V20 {firmwareText(current)}</>}
      compare={next => <Differences data={next} baseline={current}/>}/>
  </>;
  return <>
    <p>Start with a Classic, XT or XT2 backup for this controller type. Review axis direction, deadzones,
      FA3 positions, filters, curve gains, Shift destinations and logical outputs. The shared V20 controller record and hardware bindings stay unchanged.</p>
    <Notice>This is an offline conversion. The new draft cannot be sent to a controller. Keep both original files.</Notice>
    <div className="row"><ProfileFile label="Open older profile" load={open} onError={warn}/></div>
    {!!profiles.length && <label className="field">Saved profile or backup
      <select value="" onChange={e => {
        const item = profiles.find(p => p.id === e.target.value);
        if (item) try { open(item.name, loadBlockFile(item.file)); } catch (err) { warn(messageOf(err)); }
      }}>
        <option value="">Choose from library</option>
        {profiles.map(p => <option key={p.id} value={p.id}>{p.name} · {formatName(p.file.length)} · {new Date(p.updated).toLocaleString()}</option>)}
      </select>
    </label>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions"><button className="btn" onClick={cancel}>Cancel</button></div>
  </>;
}
