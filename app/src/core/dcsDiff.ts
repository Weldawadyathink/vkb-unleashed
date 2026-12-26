/** Only the literal data tables written by the DCS controls exporter.
 * Never load a script or interpret user-supplied expressions. */
export const DCS_LIMIT = 1024 * 1024;
const ENTRY_LIMIT = 32_768;
const BIND_LIMIT = 4096;
type Data = Map<number | string, Value>;
type Value = Data | string | number | boolean;
export type DcsChange = 'added' | 'changed' | 'removed';
export interface DcsAction {
  id: string;
  axis: boolean;
  name: string;
  change: DcsChange;
  key: string;
  modifiers: string[];
  filter: boolean;
}

function readTables(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > DCS_LIMIT) throw new Error('Choose a DCS .diff.lua file up to 1 MiB.');
  let s: string;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('DCS files must use UTF-8 text.'); }
  let pos = 0, left = ENTRY_LIMIT;
  const fail = (why: string): never => {
    throw new Error('DCS file, line ' + s.slice(0, pos).split(/\r\n?|\n/).length + ' · ' + why);
  };
  const space = /(?:[ \t\r\n]+|--(?!\[=*\[)[^\r\n]*)/y;
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const match = (re: RegExp) => {
    re.lastIndex = pos;
    const result = re.exec(s);
    if (result) pos = re.lastIndex;
    return result?.[0];
  };
  const skip = () => { while (match(space)) { /* skip whitespace and line comments */ } };
  const take = (token: string) => {
    skip();
    if (!s.startsWith(token, pos)) return false;
    pos += token.length;
    return true;
  };
  const expect = (token: string) => {
    if (!take(token)) fail('Expected ' + token + '. Open a joystick profile saved in DCS.');
  };
  function quoted(): string {
    const quote = s[pos++];
    let result = '';
    while (pos < s.length && result.length <= 4096) {
      const c = s[pos++];
      if (c === quote) return result;
      if (c === '\\') {
        const esc = s[pos++];
        if (esc === quote || esc === '"' || esc === "'" || esc === '\\') result += esc;
        else if (esc === 'n' || esc === 'r' || esc === 't') result += ' ';
        else fail('Unsupported string escape.');
      } else {
        if (c < ' ') fail('Unexpected control character.');
        result += c;
      }
    }
    return fail('Unclosed or oversized string.');
  }
  function scalar() {
    skip();
    if (s[pos] === '"' || s[pos] === "'") return quoted();
    const n = match(number);
    if (!n || !Number.isFinite(Number(n))) return fail('Only literal values are supported.');
    return Number(n);
  }
  function table(depth: number): Data {
    if (depth > 12) fail('Too many nested tables.');
    expect('{');
    const fields: Data = new Map();
    while (!take('}')) {
      if (--left < 0) fail('Too many table entries.');
      expect('[');
      const key = scalar();
      if (typeof key === 'number' && (!Number.isSafeInteger(key) || key < 1)) fail('Invalid table index.');
      if (fields.has(key)) fail('Repeated table entry.');
      expect(']'); expect('='); skip();
      fields.set(key, s[pos] === '{' ? table(depth + 1) : take('true') ? true : take('false') ? false : scalar());
      if (!take(',') && !take(';')) { expect('}'); break; }
    }
    return fields;
  }
  const named = !!matchAfterSpace(/local[ \t\r\n]+diff\b/y);
  if (named) expect('=');
  else expect('return');
  const data = table(0);
  take(';');
  if (named) {
    if (!matchAfterSpace(/return[ \t\r\n]+diff\b/y)) fail('Expected return diff.');
    take(';');
  }
  skip();
  if (pos !== s.length) fail('Unexpected content after the table.');
  return data;

  function matchAfterSpace(re: RegExp) { skip(); return match(re); }
}

function table(value: Value | undefined): Data {
  if (!(value instanceof Map)) throw new Error('Expected a DCS data table.');
  return value;
}
function label(value: Value | undefined, field: string, limit = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
    /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value))
    throw new Error('Invalid DCS ' + field + '.');
  return value.trim();
}
function list(value: Value | undefined) {
  const values = table(value);
  if (Array.from(values.keys()).some(k => typeof k !== 'number')) throw new Error('Expected a numbered DCS list.');
  return values.values();
}

export function readDcsDiff(bytes: Uint8Array): DcsAction[] {
  const root = readTables(bytes), actions: DcsAction[] = [];
  if (!root.has('axisDiffs') && !root.has('keyDiffs'))
    throw new Error('No axisDiffs or keyDiffs. Choose a joystick .diff.lua file with custom bindings.');
  for (const group of ['axisDiffs', 'keyDiffs']) {
    if (!root.has(group)) continue;
    for (const [command, record] of table(root.get(group))) {
      const id = label(command, 'command'), item = table(record);
      const name = label(item.get('name'), 'action name', 512);
      for (const change of ['added', 'changed', 'removed'] as const) {
        if (!item.has(change)) continue;
        for (const binding of list(item.get(change))) {
          if (actions.length >= BIND_LIMIT) throw new Error('Too many DCS bindings. Open one joystick profile.');
          const entry = table(binding);
          const key = label(entry.get('key'), 'input key', 80);
          const modifiers: string[] = [];
          if (entry.has('reformers')) for (const mod of list(entry.get('reformers'))) {
            if (modifiers.length >= 16) throw new Error('Too many DCS modifiers.');
            modifiers.push(label(mod, 'modifier', 80));
          }
          actions.push({ id, axis: group === 'axisDiffs', name, change, key, modifiers, filter: entry.has('filter') });
        }
      }
    }
  }
  if (!actions.length) throw new Error('No added, changed or removed bindings in this DCS file.');
  return actions;
}
