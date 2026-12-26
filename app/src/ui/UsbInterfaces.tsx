import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, RefreshCw, Usb } from 'lucide-react';
import { bounded, VKB_VENDOR_ID, webHidAvailable } from '../core/webhid';
import type { HidLayout } from '../core/hidLayout';
import { loadDescriptor, MAX_DESCRIPTOR_FILE } from '../core/usbDescriptor';
import { HidView } from './HidView';
import { messageOf, Modal, Notice } from './shared';

export function UsbInterfaces({ close }: { close: () => void }) {
  const supported = webHidAvailable();
  const [list, update] = useState<HIDDevice[]>([]);
  const [file, display] = useState<HidLayout>();
  const [opening, read] = useState(false), [picking, choose] = useState(false);
  const [refreshing, wait] = useState(supported);
  const [error, warn] = useState(''), [fileError, fileWarn] = useState('');
  const revision = useRef(0), mounted = useRef(false);
  const refresh = useCallback(async () => {
    const id = ++revision.current;
    wait(true);
    try {
      const devices = await bounded(navigator.hid.getDevices());
      if (id !== revision.current) return;
      update(devices.filter(d => d.vendorId === VKB_VENDOR_ID));
      warn('');
    } catch (e) {
      if (id === revision.current) { update([]); warn(messageOf(e)); }
    } finally {
      if (id === revision.current) wait(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    if (supported) {
      void refresh();
      navigator.hid.addEventListener('connect', refresh);
      navigator.hid.addEventListener('disconnect', refresh);
    }
    return () => {
      mounted.current = false;
      revision.current++;
      if (supported) {
        navigator.hid.removeEventListener('connect', refresh);
        navigator.hid.removeEventListener('disconnect', refresh);
      }
    };
  }, [supported, refresh]);
  async function request() {
    choose(true);
    try {
      const devices = await navigator.hid.requestDevice({ filters: [{ vendorId: VKB_VENDOR_ID }] });
      if (mounted.current && devices.length) await refresh();
    } catch (e) {
      if (mounted.current && !(e instanceof DOMException && e.name === 'NotFoundError')) warn(messageOf(e));
    } finally {
      if (mounted.current) choose(false);
    }
  }
  async function openFile(selected: File) {
    read(true); fileWarn(''); display(undefined);
    try {
      if (selected.size > MAX_DESCRIPTOR_FILE) throw new Error('Choose a descriptor of 1 MiB or less.');
      display(loadDescriptor(await selected.text()));
    } catch (e) { fileWarn(messageOf(e)); }
    finally { read(false); }
  }
  return <Modal title="USB interfaces" wide onClose={close}>
    <p>Inspect VKB interface descriptions without opening a controller or sending any reports. A matching layout alone cannot confirm firmware or hardware compatibility.</p>
    <div className="row">
      {supported && <>
        <button className="btn primary" disabled={picking} onClick={request}><Usb/>Choose VKB device</button>
        <button className="btn" disabled={picking || refreshing} onClick={refresh}><RefreshCw/>Refresh list</button>
      </>}
      <label className="btn import-data"><FileUp/>Open descriptor
        <input type="file" accept=".json" aria-label="Choose descriptor JSON" disabled={opening}
          onChange={e => {
            const selected = e.target.files?.[0];
            e.target.value = '';
            if (selected) void openFile(selected);
          }}/>
      </label>
    </div>
    {!supported && <Notice>Live USB inspection needs the desktop app or desktop Chrome or Edge. You can still inspect a saved descriptor.</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    {fileError && <Notice kind="warn">{fileError}</Notice>}
    {file && <HidView mode="file" device={file} remove={() => display(undefined)}/>}
    {supported && <>
      <div className="spread"><strong>Authorized VKB interfaces</strong><small role="status">{refreshing ? 'Refreshing…' : list.length + ' visible'}</small></div>
      {!refreshing && !error && !list.length && <p>No interfaces are visible. Choose a VKB device to grant access. The system may hide some interfaces.</p>}
      <div>{list.map((device, i) => <HidView key={device.productId + '-' + i} mode="live" device={device}/>)}</div>
    </>}
    <small>JSON files contain USB IDs and report layouts. Names, item strings and input samples are omitted. Files stay on this computer.</small>
  </Modal>;
}
