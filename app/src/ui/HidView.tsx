import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { hidUsage } from '../core/hidUsages';
import type { HidLayout, ReportRow } from '../core/hidLayout';
import { describeInterface, saveDescriptor } from '../core/usbDescriptor';
import { download } from '../session';
import { hexId, messageOf, Notice } from './shared';

export function DescriptorDownload({ device, label = 'Export descriptor', disabled }: {
  device: HidLayout; label?: string; disabled?: boolean;
}) {
  const [error, warn] = useState('');
  return <>
    <button className="btn" disabled={disabled} onClick={() => {
      try {
        download('vkb-usb-' + hexId(device.productId) + '.json', saveDescriptor(device), 'application/json');
        warn('');
      } catch (e) { warn(messageOf(e)); }
    }}><Download/>{label}</button>
    {error && <Notice kind="warn">{error}</Notice>}
  </>;
}

function ReportTable({ rows }: { rows: ReportRow[] }) {
  return <div className="table-scroll"><table className="lines usb-layout">
    <thead><tr><th>Collection</th><th>Report</th><th>Bits</th><th>Bytes</th><th>Items</th></tr></thead>
    <tbody>{rows.map(({ page, usage, depth, kind, id, bits, items }, i) => <tr key={i}>
      <td>{depth > 0 && '↳ '}{hidUsage(page, usage)}
        <small>{hexId(page)} / {hexId(usage)}{depth > 0 && ' · nested'}</small></td>
      <td>{kind} <code>0x{hexId(id, 2)}</code></td>
      <td>{bits ?? '—'}</td><td>{bits ? Math.ceil(bits / 8) : '—'}</td><td>{items}</td>
    </tr>)}</tbody>
  </table></div>;
}

export function HidView({ device, mode = 'diagnostics', remove }: {
  device: HidLayout & Partial<Pick<HIDDevice, 'productName' | 'opened'>>;
  mode?: 'diagnostics' | 'live' | 'file'; remove?: () => void;
}) {
  const { rows, title, match, link, detail } = useMemo(() => describeInterface(device), [device]);
  const diagnostics = mode === 'diagnostics', file = mode === 'file';
  const [expanded, show] = useState(diagnostics || file);
  return <section className="panel hid-view">
    <div className="spread">
      <div>
        <h3>{diagnostics ? 'HID descriptors' : file ? 'Saved descriptor' : device.productName?.trim() || 'VKB interface'}</h3>
        <div className="row">
          <code>{hexId(device.vendorId)}:{hexId(device.productId)}</code>
          <span className={'pill' + (match ? ' ok' : '')}>{title}</span>
          {link && <span className="pill">Link output 0x58</span>}
          {!file && device.opened && <span className="pill">Already open</span>}
        </div>
      </div>
      <DescriptorDownload device={device} label={diagnostics ? 'Export JSON' : undefined}/>
    </div>
    <p>{detail}</p>
    {rows.length ? <details open={expanded} onToggle={e => show(e.currentTarget.open)}>
      <summary>Report layout · {rows.length} {rows.length === 1 ? 'entry' : 'entries'}</summary>
      {expanded && <>
        <ReportTable rows={rows}/>
        <p className="dim">Sizes exclude the report ID. Bytes round up. A dash means the size is unknown.
          {rows.some(r => r.depth) && ' A parent report can include its nested items. Do not add them together.'}</p>
      </>}
    </details> : <p className="dim">No reports exposed for this interface.</p>}
    {diagnostics && <p className="dim">The JSON contains USB IDs and report layouts. It excludes names, item strings and input samples.</p>}
    {remove && <button className="link" onClick={remove}>Remove file</button>}
  </section>;
}
