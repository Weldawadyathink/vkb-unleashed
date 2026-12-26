import { useState } from 'react';
import type { Editor } from '../App';
import { ngLightLink, ngLights } from '../core/v20Lighting';
import { LedRules } from './LedRules';
import { Sections } from './Settings';

export function V20Lighting({ ed, initial, openLogic }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; initial: number; openLogic: (index: number) => void;
}) {
  const link = ngLightLink(initial);
  const [section, select] = useState(link.table === 'controller' ? 0 : 1);
  const table = section ? 'profile' : 'controller';
  return <>
    <div className="ng-mode">
      <Sections names={['Shared rules', 'Profile rules']} label="V20 lighting" selected={section} select={select}/>
    </div>
    <p className="intro">{ngLights[table].count} rules · {section
      ? 'These rules belong to the selected slot.' : 'Changing these rules affects every profile on the controller.'}
      {' '}Colors are a preview. Check the actual LED wiring and supported effects.</p>
    <LedRules key={table} ed={{ ...ed, index: link.table === table ? link.index : 0 }} table={table} openLogic={openLogic}/>
  </>;
}
