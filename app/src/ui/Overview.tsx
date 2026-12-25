import { useState } from 'react';
import type { Editor } from '../App';
import { ledCount } from '../core/lighting';
import { axisCount, formatName, blockCrcOk, firmwareText, typeId } from '../core/block';
import { HID_USAGES, LINES, LOGICAL_AXIS, extDevice, ledEvent, logicalAxisBase,
  logicalFunction, readField } from '../core/schema';
import { Session, forgetUnchecked } from '../session';
import { stickModel } from '../core/identity';
import { extRegisters } from '../core/wiring';

/** A write from an earlier visit that was never read back: whether this stick holds it. */
export function LateWrite({ session }: { session: Session }) {
  const [late, setLate] = useState(session.late);
  if (!late) return null;
  return (
    <div className={`note ${late.ok ? 'ok' : 'warn'}`}>
      {late.ok
        ? <><b>The earlier write lasted.</b> A configuration written at {late.writtenAt.toLocaleTimeString()} was never read back at the time. This stick holds it.</>
        : <><b>An earlier write is unaccounted for.</b> A configuration written at {late.writtenAt.toLocaleTimeString()} was never read back, and this
            stick does not hold it. If this is a different stick, connect the one you wrote to. Otherwise the write did not last.
            <div className="row"><button className="btn" onClick={() => { forgetUnchecked(session.unit); setLate(undefined); }}>Dismiss</button></div></>}
    </div>
  );
}

/** What the stick is and how it is set up, under the chart. */
export function Overview({ session, ed }: { session: Session; ed: Editor }) {
  const b = ed.block;
  const f = (k: string) => LOGICAL_AXIS.find((d) => d.key === k)!;
  const axes = [...Array(axisCount(b)).keys()].filter((n) => readField(b, logicalAxisBase(n), f('en')))
    .map((n) => HID_USAGES[readField(b, logicalAxisBase(n), f('usage'))]);
  const buttons = [...Array(LINES).keys()].filter((l) => { const f = logicalFunction(b, l); return f.button !== null && !f.auto; }).length;
  const leds = [...Array(ledCount(b)).keys()].filter((i) => !ledEvent(b, i).empty).length;
  const ext = [...Array(8).keys()].map((i) => extDevice(b, i)).filter((d) => d.type !== 0);

  const model = stickModel(b, session.productId);
  return (
    <div className="about">
      <div className="stats">
        <Stat k="Model type" v={`0x${typeId(b).toString(16)}`} />
        {session.productId !== undefined && <Stat k="USB ID" v={`231d:${session.productId.toString(16).padStart(4, '0')}`} />}
        <Stat k="Firmware" v={firmwareText(b)} />
        <Stat k="Format" v={formatName(b.length) + ' · ' + b.length + ' B'} />
        <Stat k="Checksum" v={blockCrcOk(ed.original) ? 'OK' : 'BAD'} bad={!blockCrcOk(ed.original)} />
        <Stat k="Axes in use" v={String(axes.length)} />
        <Stat k="Buttons mapped" v={String(buttons)} />
        <Stat k="LED events" v={String(leds)} />
      </div>

      <section className="panel">
        <h2>Controller configuration</h2>
        {model.hand && <p>{model.hand === 'left' ? 'Left' : 'Right'}-handed grip{model.mount === 'omni' ? ', on an Omni Throttle adapter' : model.mount === 'standard' ? ', standard mount' : ''}</p>}
        <p>{axes.length ? 'Enabled axes include ' + axes.join(' · ') : 'No axes enabled'}</p>
        <p>{ext.length ? ext.map(d => {
          const r = extRegisters(b, d.index);
          return d.name + ' (' + (r.count ? 'lines ' + (8 * r.first - 7) + '–' + (8 * (r.first - 1 + r.count)) + ', ' : '') + d.leds + ' LEDs)';
        }).join(' · ') : 'No grip or module records'}</p>
        <p className="dim">{session.source === 'device' ? 'Read over USB' : session.source === 'demo' ? 'Simulated controller' : 'Opened from ' + session.name}</p>
      </section>
      <section className="panel">
        <h2>Before writing</h2>
        <p>Editing changes a local draft. Save your current configuration to keep a copy. Review the changes and write when you’re ready.</p>
        <p>When writing to USB, VKB Unleashed backs up the original profile and checks the result after restart.</p>
        <p className="dim">Hardware coverage varies by device and firmware. Experimental fields follow the vendor software’s data format and may behave differently on your hardware.</p>
      </section>
    </div>
  );
}

function Stat({ k, v, bad }: { k: string; v: string; bad?: boolean }) {
  return <div className={`stat ${bad ? 'bad' : ''}`}><div className="v">{v}</div><div className="k">{k}</div></div>;
}
