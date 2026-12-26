import { useMemo, useState } from 'react';
import type { CheckTarget } from '../core/profileCheck';
import { ngDeviceReport } from '../core/v20Report';
import type { Source } from '../session';
import { AssignmentReport } from './DeviceReport';

export function V20Report({ name, block, original, source, editAxis, editRule, editButton, bindings, inspect }: {
  inspect: (target: CheckTarget) => void;
  name: string; block: Uint8Array; original: Uint8Array; source: Source;
  editAxis: (index: number) => void; editButton: (index: number, tab: number) => void;
  editRule: (index: number) => void; bindings?: () => void;
}) {
  const [stored, showStored] = useState(false);
  const dirty = block.some((v, i) => v !== original[i]);
  const selected = dirty && !stored ? block : original;
  const report = useMemo(() => ngDeviceReport(name, selected, original), [name, selected, original]);
  return <AssignmentReport report={report} source={source} dirty={dirty} stored={stored} showStored={showStored}
    check={{ selected, original, open: inspect }} includeLogic editAxis={editAxis} editButton={editButton} editRule={editRule} bindings={bindings}/>;
}
