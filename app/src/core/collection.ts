import { bindingFile, readBindingFile, SHEET_LIMIT } from './bindings';
import { controlNameFile, loadNames, localControlKeys, NAME_FILE_LIMIT, readControlNameFile } from './controlNames';
import { importLibrary, listBanks, listProfiles, loadRules, localRuleKeys } from './library';
import { createArchive, readArchive, safe, stamp, type ArchiveFormat } from './libraryArchive';
import { libraryFormat, portableItems, type LibraryItem } from './libraryTransfer';
import { exportRules, readTemplates, RULE_FILE_LIMIT, templateFile } from './ruleTransfer';
import { importSheets, sheets, type PortableSheet } from './sheetLibrary';
import type { TransferResult } from './transferWorker';
import { importNgLibrary, listNg } from './v20Library';
import { ngLibraryFormat, portableNg, type NgPortable } from './v20Transfer';

type SheetInfo = { type: 'sheet'; device: string; modified: number };
type Extra = { type: 'rules' | 'names'; label: string };
type Fields = Omit<LibraryItem, 'file'> | ({ type: 'v20' } & Omit<NgPortable, 'file'>) | SheetInfo | Extra;
export type CollectionItem = Fields & { file: Uint8Array };
export type CollectionRow = { type: Fields['type']; name: string; detail: string; bytes: number };
export type CollectionPreview = { source: 'local' | 'zip'; rows: CollectionRow[]; warnings: string[]; created: number };
export type ImportSummary = { name: string; outcome: TransferResult | string };
export type CollectionRequest = { action: 'list' } | { action: 'open'; file: File } |
  { action: 'export' | 'import'; selected: number[] } | { action: 'save'; index: number };
export type CollectionReply = { preview: CollectionPreview } | { summary: ImportSummary[] } |
  { file: Uint8Array; name: string } | { error: string };

function fields(item: Fields): Fields {
  switch (item?.type) {
    case 'profile': case 'macro': return libraryFormat.fields(item);
    case 'v20': return { type: 'v20', ...ngLibraryFormat.fields(item) };
    case 'sheet':
      if (stamp(item.modified) && safe(item.device, 512))
        return { type: 'sheet', modified: item.modified, device: item.device };
      break;
    case 'rules': case 'names':
      if (safe(item.label, 640) && item.label.trim()) return { type: item.type, label: item.label };
  }
  throw new Error('Invalid item in the library backup.');
}

const format: ArchiveFormat<Fields> = {
  format: 'vkb-unleashed/collection/1', fields,
  path(item, index) {
    if (item.type === 'v20') return ngLibraryFormat.path(item, index);
    if (item.type === 'profile' || item.type === 'macro') return libraryFormat.path(item, index);
    return item.type + '/' + String(index + 1).padStart(4, '0') + '.json';
  },
  accepts(name, size) {
    if (libraryFormat.accepts(name, size) || ngLibraryFormat.accepts(name, size)) return true;
    if (!size) return false;
    return /^sheet\/\d{4}\.json$/.test(name) ? size <= SHEET_LIMIT :
      /^rules\/\d{4}\.json$/.test(name) ? size <= RULE_FILE_LIMIT :
      /^names\/\d{4}\.json$/.test(name) && size <= NAME_FILE_LIMIT;
  },
  validate(item) {
    switch (item.type) {
      case 'profile': case 'macro': libraryFormat.validate(item); break;
      case 'v20': ngLibraryFormat.validate(item); break;
      case 'sheet': readBindingFile(item.file); break;
      case 'rules': readTemplates(item.file); break;
      case 'names': readControlNameFile(item.file); break;
    }
  },
  invalid: 'Choose an unmodified VKB Unleashed library backup ZIP.',
};

export const createCollection = (items: CollectionItem[]) => createArchive(format, items);
export const readCollection = (file: Blob) => readArchive(format, file);

const count = (n: number, unit: string) => n + ' ' + unit + (n === 1 ? '' : 's');

function describe(item: CollectionItem): CollectionRow {
  const row = (name: string, ...text: (string | undefined)[]) =>
    ({ type: item.type, name, detail: text.filter(Boolean).join(' · '), bytes: item.file.length });
  switch (item.type) {
    case 'profile': case 'macro': return row(item.name, item.device, item.backup ? 'Backup' : undefined);
    case 'v20': return row(item.name, '.' + item.extension, item.demo ? 'Demo' : item.slot !== undefined ? 'Slot ' + item.slot : undefined);
    case 'sheet': {
      const sheet = readBindingFile(item.file);
      return row(sheet.title, item.device, count(Object.keys(sheet.actions).length, 'binding'));
    }
    case 'rules': {
      const games = readTemplates(item.file).map(r => r.game || 'When games close');
      return row(item.label, count(games.length, 'rule'), games.slice(0, 3).join(', '));
    }
    case 'names': {
      const names = Array.from(readControlNameFile(item.file).values());
      return row(item.label, count(names.length, 'name'), names.slice(0, 3).join(', '));
    }
  }
}

const message = (e: unknown) => e instanceof Error ? e.message : 'Library access failed.';

/** All work runs locally. Keys join saved labels to game rules only while
 * building the preview. An archive has no unit keys, restore marks or permissions. */
export async function localCollection() {
  const [profiles, banks, pairs, bindings, controls, rules] = await Promise.all([
    listProfiles(), listBanks(), listNg(), sheets(), localControlKeys(), localRuleKeys(),
  ]);
  const items: CollectionItem[] = portableItems(profiles, banks);
  const warnings: string[] = [];
  for (const pair of pairs) items.push({ type: 'v20', ...portableNg(pair) });
  for (const { device, modified, sheet } of bindings)
    items.push({ type: 'sheet', device, modified, file: bindingFile(sheet) });

  const devices = new Map<string, string>();
  for (const p of [...profiles, ...banks]) if (p.unit && !devices.has(p.unit)) devices.set(p.unit, p.device);
  const labels = new Map<string, string>();
  function label(unit: string) {
    let text = labels.get(unit);
    if (!text) {
      const device = devices.get(unit) || (unit.startsWith('v20:') ? 'V20' : '');
      text = 'Controller ' + (labels.size + 1) + (device ? ' · ' + device : '');
      labels.set(unit, text);
    }
    return text;
  }
  for (const key of controls) {
    const title = label(key.replace(/^(device|demo):/, ''));
    try {
      const names = await loadNames(key);
      if (names.size) items.push({ type: 'names', label: title, file: controlNameFile(names) });
    } catch (e) { warnings.push(title + ' · Control names omitted. ' + message(e)); }
  }
  for (const key of rules) {
    const title = label(key);
    try {
      const saved = await loadRules(key);
      if (saved.length) items.push({ type: 'rules', label: title, file: await exportRules(saved, profiles) });
    } catch (e) { warnings.push(title + ' · Game rules omitted. ' + message(e)); }
  }
  return { created: Date.now(), items, warnings };
}

// Profiles and macro banks share one database. V20 pairs and binding sheets
// have separate stores. Commit each group atomically and report each outcome
// so a quota failure in one database can be retried without duplicating others.
export async function importCollection(items: CollectionItem[]) {
  const standard: LibraryItem[] = [], pairs: NgPortable[] = [], bindings: PortableSheet[] = [];
  for (const item of items) {
    switch (item.type) {
      case 'profile': case 'macro': standard.push(item); break;
      case 'v20': pairs.push(item); break;
      case 'sheet': bindings.push({ device: item.device, modified: item.modified, sheet: readBindingFile(item.file) }); break;
      default: throw new Error('Apply game rules and control names separately after choosing a controller.');
    }
  }
  const summary: ImportSummary[] = [];
  const run = async (name: string, save: () => Promise<TransferResult>) => {
    try { summary.push({ name, outcome: await save() }); }
    catch (e) { summary.push({ name, outcome: message(e) }); }
  };
  if (standard.length) await run('Profiles and macros', () => importLibrary(standard));
  if (pairs.length) await run('V20 profiles', () => importNgLibrary(pairs));
  if (bindings.length) await run('Binding sheets', () => importSheets(bindings));
  return summary;
}

/** Retain one immutable snapshot in the worker. Only summaries and requested
 * downloads cross to the UI. A changed local library cannot reorder selections. */
export class CollectionSession {
  private data?: { items: CollectionItem[]; source: CollectionPreview['source'] };

  async handle(request: CollectionRequest): Promise<CollectionReply> {
    if (request.action === 'list' || request.action === 'open') {
      this.data = undefined;
      const source = request.action === 'list' ? 'local' : 'zip';
      const { created, items, warnings } = request.action === 'list' ? await localCollection() :
        { ...await readCollection(request.file), warnings: [] };
      const rows = items.map(describe);
      this.data = { items, source };
      return { preview: { source, created, rows, warnings } };
    }
    if (!this.data) throw new Error('Open a library backup or refresh the saved copies first.');
    const { items, source } = this.data;
    if (request.action === 'save') {
      const i = request.index, item = items[i];
      if (source !== 'zip' || !Number.isInteger(i) || !item || (item.type !== 'rules' && item.type !== 'names'))
        throw new Error('Choose a game rule or control name file.');
      const file = item.type === 'rules' ? templateFile(readTemplates(item.file)) : controlNameFile(readControlNameFile(item.file));
      return { file, name: 'vkb-' + item.type + '-' + (i + 1) + '.json' };
    }
    const { selected } = request;
    if (!selected.length || selected.length > 4096 || new Set(selected).size !== selected.length ||
        selected.some(i => !Number.isInteger(i) || i < 0 || i >= items.length))
      throw new Error('Choose between 1 and 4,096 different items.');
    const chosen = selected.map(i => items[i]);
    if (request.action === 'export' && source === 'local') {
      const file = await createCollection(chosen);
      await readCollection(new Blob([file as BlobPart]));
      return { file, name: 'vkb-unleashed-backup-' + new Date().toISOString().slice(0, 10) + '.zip' };
    }
    if (request.action === 'import' && source === 'zip') return { summary: await importCollection(chosen) };
    throw new Error('Check the backup selection and try again.');
  }
}
