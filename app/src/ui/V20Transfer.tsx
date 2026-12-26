import { useMemo } from 'react';
import type { NgEntry } from '../core/v20Library';
import { portableNg } from '../core/v20Transfer';
import { TransferPanel } from './LibraryTransfer';

export default function TransferV20({ items, ...options }: {
  items: NgEntry[]; busy: boolean; lock: (busy: boolean) => void; back: (message?: string) => void;
}) {
  const copies = useMemo(() => items.map(portableNg), [items]);
  return <TransferPanel {...options} v20 items={copies}/>;
}
