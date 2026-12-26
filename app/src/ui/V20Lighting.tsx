import { useState } from 'react';
import type { Editor } from '../App';
import type { Lamp } from '../core/lighting';
import { ngLightLink, ngLights } from '../core/v20Lighting';
import { ChannelGrid, LedRules } from './LedRules';
import { V20Clipboard, type NgClipboards } from './V20Clipboard';
import { Sections } from './Settings';
import { useWatchedLines, V20Activity, type V20Watch } from './V20Watch';

export function V20Lighting({ ed, clips, initial, openLogic, watch, slot, editButton, test }: V20Watch & {
  test?: (lamp: Lamp) => void;
  clips: NgClipboards;
  editButton: (index: number, tab: number) => void;
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; initial: number; openLogic: (index: number) => void;
}) {
  const link = ngLightLink(initial);
  const live = useWatchedLines(watch);
  const matching = slot !== undefined && live?.activeSlot === slot;
  const [section, select] = useState(link.table === 'controller' ? 0 : 1);
  const table = section ? 'profile' : 'controller';
  return <>
    {watch && <V20Activity live={live} slot={slot} open={editButton}/>}
    <div className="ng-mode spread">
      <Sections names={['Shared rules', 'Profile rules', 'Hardware']} label="V20 lighting" selected={section} select={select}/>
      {test && <button className="btn" onClick={() => test({ led: 0, c1: [0, 4, 3], c2: [0, 0, 6], mode: 1, colorMode: 0 })}>Test lights</button>}
    </div>
    {section === 2 ? <>
      <p className="intro">Shared across all slots. Channel selections affect the preview and color presets for both rule lists. Changing a channel keeps the stored colors intact.</p>
      <ChannelGrid ed={ed}/>
    </> : <>
      <p className="intro">{ngLights[table].count} rules · {section
        ? 'These rules belong to the selected slot.' : 'Changing these rules affects every profile on the controller.'}
        {' '}The arrows swap adjacent rules. Boolean inputs keep their original rule numbers. Check the wiring and supported effects.</p>
      {watch && <p className="dim">{matching
        ? 'Highlights compare reported inputs with the draft conditions. The controller keeps its installed lighting.'
        : 'Rule highlights pause until the running profile matches this slot.'}</p>}
      <LedRules key={table} test={test}
        clipboard={(index, select) => <V20Clipboard area={table} scope={clips} ed={ed} index={index} select={select}/>}
        live={matching ? live : null} openLine={editButton} ed={{ ...ed, index: link.table === table ? link.index : 0 }} table={table} openLogic={openLogic}/>
    </>}
  </>;
}
