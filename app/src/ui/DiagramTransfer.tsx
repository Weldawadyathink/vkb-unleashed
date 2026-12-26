import { useMemo, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { LAYERS, type BindingRow, type Sheet } from '../core/bindings';
import { applyDiagram, DIAGRAM_LIMIT, diagramExport, previewDiagram, readDiagram,
  type DiagramLabels, type DiagramNumbering } from '../core/diagramIni';
import { iniEncodings, type IniEncoding } from '../core/iniText';
import { download } from '../session';
import { messageOf, Modal, Notice, Toggle } from './shared';

interface Props {
  rows: BindingRow[];
  sheet: Sheet;
  close: () => void;
  done: (next: Sheet) => void;
}
interface Options {
  layer: number;
  numbering: DiagramNumbering;
}

export default function DiagramTransfer({ rows, sheet, close, done }: Props) {
  const [out, exporting] = useState(false);
  const [layer, select] = useState(0);
  const [numbering, number] = useState<DiagramNumbering>('guide');
  const [encoding, decode] = useState<IniEncoding>('auto');
  const [bytes, set] = useState<Uint8Array>();
  const [revision, update] = useState(0);
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const file = useMemo(() => {
    if (!bytes) return;
    try { return { data: readDiagram(bytes, encoding) }; }
    catch (e) { return { error: messageOf(e) }; }
  }, [bytes, encoding]);
  async function read(file: File) {
    set(undefined); wait(true); warn('');
    try {
      if (file.size > DIAGRAM_LIMIT) throw new Error('Open one diagram INI up to 256 KiB.');
      set(new Uint8Array(await file.arrayBuffer()));
      update(n => n + 1);
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  const options = { layer, numbering };
  return <Modal wide title="VKB diagram labels" onClose={close} locked={busy}>
    <div className="spread">
      <div className="seg">
        <button className={!out ? 'on' : ''} aria-pressed={!out} disabled={busy} onClick={() => exporting(false)}>Import INI</button>
        <button className={out ? 'on' : ''} aria-pressed={out} disabled={busy} onClick={() => exporting(true)}>Export INI</button>
      </div>
      {!out && <label className="btn sheet-import"><FileUp/>Open diagram INI
        <input type="file" accept=".ini" aria-label="VKB diagram INI" disabled={busy} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = '';
          if (file) void read(file);
        }}/>
      </label>}
    </div>
    <p>{out ? 'Save one sheet layer for Visual Mapping → Diagram. Use Export JSON for all layers, notes and axes.' :
      'Choose an INI saved in VKBDevCfg under Visual Mapping → Diagram. Import labels into one sheet layer. Controller settings stay unchanged.'}</p>
    <div className="diagram-selectors">
      <label className="stack">Line numbering
        <select value={numbering} onChange={e => number(e.target.value as DiagramNumbering)}>
          <option value="guide">Guide · Line1 is control 1</option>
          <option value="shifted">0.94.52 · Line2 is control 1</option>
        </select>
      </label>
      <label className="stack">Sheet layer
        <select value={layer} onChange={e => select(Number(e.target.value))}>
          {LAYERS.map((name, i) => <option key={i} value={i}>{name}</option>)}
        </select>
      </label>
      {!out && <label className="stack">File encoding
        <select value={encoding} onChange={e => decode(e.target.value as IniEncoding)}>
          {Object.entries(iniEncodings).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
    </div>
    <Notice>Check a familiar physical control against its line number. The guide and older files start at Line1.
      The 0.94.52 setting is experimental and shifts all button labels by one. Axis numbers stay the same.</Notice>
    {out ? <ExportLabels {...options} sheet={sheet} rows={rows}/> :
      error || file?.error ? <Notice kind="warn">{error || file?.error}</Notice> :
      file?.data && !busy ? <ImportLabels key={revision + encoding + numbering + layer} {...options} rows={rows} sheet={sheet} data={file.data} done={done}/> : null}
  </Modal>;
}

function ImportLabels({ data, rows, layer, numbering, sheet, done }: Options & Pick<Props, 'rows' | 'sheet' | 'done'> & { data: DiagramLabels }) {
  const sections = [...data.diagrams.keys()].sort((a, b) => a - b);
  const [section, choose] = useState(sections[0] ?? 0);
  const [axes, include] = useState(true);
  const [error, warn] = useState('');
  const [edits, change] = useState<Map<string, boolean>>(new Map());
  const entries = useMemo(() => previewDiagram(rows, sheet, data, section, layer, numbering, axes),
    [rows, sheet, data, section, layer, numbering, axes]);
  const selected = new Set(entries.filter(e => !e.issue && (edits.get(e.field) ?? !e.current)).map(e => e.field));
  const replacing = entries.filter(e => e.current && selected.has(e.field)).length;
  const reset = () => { change(new Map()); warn(''); };
  return <>
    <div className="spread">
      {sections.length > 1 && <label className="stack">Source diagram
        <select value={section} onChange={e => { choose(Number(e.target.value)); reset(); }}>
          {sections.map(n => <option key={n} value={n}>Diagram{n === 1 ? '' : n} · {data.diagrams.get(n)!.size} labels</option>)}
        </select>
      </label>}
      {!!data.axes.size && !!sections.length && <Toggle checked={axes} label="Include shared axis labels"
        set={v => { include(v); reset(); }}/>}
      <button className="link" onClick={reset}>Select empty controls</button>
      <button className="link" onClick={() => change(new Map(entries.map(e => [e.field, false])))}>Clear selection</button>
    </div>
    <div className="diagram-labels" key={section}>
      {entries.map(e => <label key={e.field} className="diagram-label">
        <input type="checkbox" aria-label={'Import ' + e.field} checked={selected.has(e.field)} disabled={!!e.issue}
          onChange={ev => change(new Map(edits).set(e.field, ev.target.checked))}/>
        <span>
          <b>{e.field} · {e.value}</b>
          <small>{e.label}{e.route && !e.route.missing && ' → ' + e.route.output}</small>
          {e.issue && <small>{e.issue}</small>}
          {e.current && !e.issue && <small className="diagram-old">{selected.has(e.field) ? 'Replaces' : 'On sheet'} · {e.current}</small>}
        </span>
      </label>)}
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="spread sheet-transfer-actions">
      <strong>{selected.size} selected · {replacing} {replacing === 1 ? 'replacement' : 'replacements'}</strong>
      <button className="btn primary" disabled={!selected.size} onClick={() => {
        try { done(applyDiagram(sheet, entries, selected)); } catch (err) { warn(messageOf(err)); }
      }}>Apply labels</button>
    </div>
  </>;
}

function ExportLabels({ sheet, rows, layer, numbering }: Options & Pick<Props, 'sheet' | 'rows'>) {
  const preview = useMemo(() => {
    try { return diagramExport(rows, sheet, layer, numbering); }
    catch (e) { return { error: messageOf(e) }; }
  }, [rows, sheet, layer, numbering]);
  if ('error' in preview) return <Notice kind="warn">{preview.error}</Notice>;
  const { count, content, file, skipped } = preview;
  return <>
    <p>A diagram supports up to 16 axes. Shift layers inherit unchanged normal actions. Device IDs, names, font and sheet notes stay out of the file.</p>
    {!!skipped.length && <Notice kind="warn"><details>
      <summary>{skipped.length} labels omitted</summary>
      <ul>{skipped.map(label => <li key={label}>{label}</li>)}</ul>
    </details></Notice>}
    {count ? <pre className="diagram-labels">{content.join('\n')}</pre> :
      <p>No labels available for this layer. Add actions or review changed outputs first.</p>}
    <div className="spread">
      <span>{count} labels · UTF-16 LE</span>
      <button className="btn primary" disabled={!file} onClick={() => file &&
        download('VKB-Diagram-' + (layer ? 'Shift' + layer : 'Normal') + '.ini', file, 'application/octet-stream')}>
        <Download/>Save diagram INI</button>
    </div>
  </>;
}
