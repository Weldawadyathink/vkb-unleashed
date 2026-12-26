import { useState } from 'react';
import type { Editor } from '../App';
import { ngLightLink, ngLights } from '../core/v20Lighting';
import { ChannelGrid, LedRules } from './LedRules';
import { Sections } from './Settings';

export function V20Lighting({ ed, initial, openLogic }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; initial: number; openLogic: (index: number) => void;
}) {
  const link = ngLightLink(initial);
  const [section, select] = useState(link.table === 'controller' ? 0 : 1);
  const table = section ? 'profile' : 'controller';
  return <>
    <div className="ng-mode">
      <Sections names={['Shared rules', 'Profile rules', 'Hardware']} label="V20 lighting" selected={section} select={select}/>
    </div>
    {section === 2 ? <>
      <p className="intro">Shared across all slots. Channel selections affect the preview and color presets for both rule lists. Changing a channel keeps the stored colors intact.</p>
      <ChannelGrid ed={ed}/>
    </> : <>
      <p className="intro">{ngLights[table].count} rules · {section
        ? 'These rules belong to the selected slot.' : 'Changing these rules affects every profile on the controller.'}
        {' '}Colors are a preview. Check the actual LED wiring and supported effects.</p>
      <LedRules key={table} ed={{ ...ed, index: link.table === table ? link.index : 0 }} table={table} openLogic={openLogic}/>
    </>}
  </>;
}
