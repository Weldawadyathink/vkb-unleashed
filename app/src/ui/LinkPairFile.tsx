import { useRef, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { openLinkPair, pairMismatch, writeLinkPair, type LinkPair } from '../core/linkIni';
import { pidText, showAddress } from '../core/zlink';
import { download } from '../session';
import { messageOf, Modal, Notice } from './shared';

type Props = {
  expected?: LinkPair;
  source?: number;
  target?: number;
  usePair: (pair?: LinkPair) => void;
};

export function LinkPairFile({ expected, source, target, usePair }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, reading] = useState(false);
  const [error, warn] = useState('');
  const [preview, show] = useState<LinkPair>();
  const mismatch = pairMismatch(preview, source, target);
  const saved = source && target ? { source, target } : expected;
  const exportPair = (value: LinkPair) => {
    try {
      warn('');
      download('VKB-Link-pair.ini', new TextEncoder().encode(writeLinkPair(value)), 'text/plain');
    } catch (e) { warn(messageOf(e)); }
  };
  return <div className="link-pair-file">
    {expected && <p>Expected source <b>{pidText(expected.source)}</b> · Target <b>{pidText(expected.target)}</b> · Address <b>{showAddress(expected.source)}</b></p>}
    <div className="row">
      <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>Open controller pair</button>
      <input hidden ref={input} type="file" accept=".ini" aria-label="Choose controller pair INI" onChange={async e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (!file) return;
        warn(''); reading(true);
        try { show(await openLinkPair(file)); }
        catch (e) { warn(messageOf(e)); }
        finally { reading(false); }
      }}/>
      {saved && <button className="btn" disabled={!!pairMismatch(expected, source, target)}
        onClick={() => exportPair(saved)}><Download/>Export controller pair</button>}
      {expected && <button className="link" onClick={() => { usePair(); warn(''); }}>Clear pair</button>}
    </div>
    {!expected && <p className="dim">Read the USB product IDs from a VKB-Link.ini or zLink2.ini file.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {preview && <Modal title="Review controller pair" onClose={() => show(undefined)}>
      <p>Source <b>{pidText(preview.source)}</b> · Bus address <b>{showAddress(preview.source)}</b></p>
      <p>Target <b>{pidText(preview.target)}</b></p>
      {mismatch ? <Notice kind="warn">{mismatch}</Notice> : <>
        <p>Use these product IDs to check this pairing and fill in the source address during setup. No profile is changed. The link stays off.</p>
        <p className="dim">A product ID identifies a model. Verify the individual controllers yourself. Names, serial numbers, key bindings and startup options are ignored.</p>
        {preview.source === preview.target && <Notice kind="warn">Both models have the same ID. Check which physical unit is sending input before linking.</Notice>}
      </>}
      <div className="actions">
        <button className="btn" onClick={() => show(undefined)}>Cancel</button>
        <button className="btn primary" disabled={!!mismatch} onClick={() => { usePair(preview); show(undefined); }}>Use pair</button>
      </div>
    </Modal>}
  </div>;
}
