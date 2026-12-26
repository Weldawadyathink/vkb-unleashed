import { useMemo } from 'react';
import type { Editor } from '../App';
import { changesByArea } from '../core/draft';
import { REGIONS } from '../core/schema';
import { byteLayout, ByteGrid } from './ByteGrid';

const layout = byteLayout(REGIONS);

export function BlockMap({ ed: { block, original } }: { ed: Editor }) {
  const changes = useMemo(() => changesByArea(original, block).flatMap(g => g.offsets), [original, block]);
  return <>
    <ByteGrid block={block} original={original} layout={layout} changes={changes} label="Profile bytes"/>
    <p className="dim">Change navigation skips the eight-byte header, including the automatically calculated checksum. The header stays visible for inspection.</p>
  </>;
}
