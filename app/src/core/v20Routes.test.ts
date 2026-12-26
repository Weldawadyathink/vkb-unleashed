import { describe, expect, it } from 'vitest';
import { currentRoute } from './modifierRoutes';
import { ngAdvanced, ngContact, ngLayer, ngOutput } from './v20';
import { ngButtonRoutes, ngButtonWarnings, ngRoutedOutput, setNgFunction } from './v20Buttons';
import { ngDemo } from './v20Demo';
import { ngDeviceReport } from './v20Report';
import { ngReviewIssues } from './v20Review';

const lines = (b: Uint8Array, index = 3) => ngButtonRoutes(b, index)?.routes.map(r => r.line);
const live = (shift: number, ...subShifts: number[]) =>
  ({ tail: true, shift1: !!(shift & 1), shift2: !!(shift & 2), subShifts });

describe('V20 modifier destinations', () => {
  it('uses active-low momentary routes and treats only enabled values as destination bytes', () => {
    const { data: b } = ngDemo(), at = ngContact(3);
    b.set([0xfb, 255, 254], at);
    expect(lines(b)).toBeUndefined();
    b.set([0xfa, 127, 254], at);
    expect(lines(b)).toEqual([4, 128]);
    expect(currentRoute(ngButtonRoutes(b, 3)!, live(2))?.line).toBe(4);
    b[at] = 0xf8;
    expect(lines(b)).toEqual([4, 128, 255]);
    expect(ngButtonWarnings(b, 'contact', 3)[0]).toContain('255');
    expect(ngDeviceReport('', b, b).buttons[3].shift2).toBe('Stored destination 255');
    b.set([0xf2, 127, 0xc1], ngContact(5));
    expect(lines(b, 5)).toBeUndefined();
  });

  it('maps independent ButtonX pairs with a selectable SubShift, never indexing an out-of-range destination', () => {
    const { data: b } = ngDemo(), at = ngContact(3);
    b.set([0xf2, 0xfb, 0x85], at);
    expect(lines(b)).toEqual([4, 124, 127, 128]);
    b[at + 2] |= 64;
    const map = ngButtonRoutes(b, 3)!;
    expect(lines(b)).toEqual([4, 124, 125, 126, 127, 128]);
    for (const [n, sub, dest] of [[0, 1, 4], [0, 5, 124], [1, 5, 126], [2, 1, 127], [2, 5, 128]])
      expect(currentRoute(map, live(n, sub))?.line).toBe(dest);
    expect(currentRoute(map, live(3, 5))).toBeUndefined();
    const original = b.slice();
    b[at + 1]++;
    expect(ngReviewIssues(original, b)).toContainEqual(expect.stringMatching(/Physical 4.*line 129/));
    expect(ngDeviceReport('', b, original).buttons[3].details).toContain('Stored destination 129');
    b[at + 2] = 0xc0;
    expect(lines(b)).toEqual([]);
    expect(ngButtonWarnings(b, 'contact', 3)[0]).toContain('Select a SubShift');
  });

  it('follows a ButtonS to an active virtual function and records a change when the layer is bypassed', () => {
    const { data: b } = ngDemo(), at = ngContact(3);
    b.set([0xf0, 0x98, 3], at);
    b[ngOutput(24)] = 0x80 | 61;
    setNgFunction(b, 'layer', 24, 'tempo');
    const original = b.slice();
    expect(lines(b)).toEqual([4, 25]);
    expect(ngRoutedOutput(b, 24)).toBe('Virtual · Tempo');
    expect(ngDeviceReport('', b, original).buttons[3].details).toContain('SubShift 3 → Virtual · Tempo · Line 25');
    ngAdvanced.write(b, 0);
    expect(ngRoutedOutput(b, 24)).toBe('Button 62');
    expect(ngDeviceReport('', b, original).buttons[3]).toMatchObject({ changed: true, details: expect.stringContaining('Button 62 · Line 25') });
    b[at + 1] = 0xff;
    expect(ngButtonRoutes(b, 3)).toBeUndefined();
    expect(ngButtonWarnings(b, 'contact', 3)[0]).toMatch(/128/);
  });

  it('limits source highlights to the layer actually used by a modifier', () => {
    const { data: b } = ngDemo();
    setNgFunction(b, 'layer', 25, 'tempo');
    const original = b.slice();
    b[ngOutput(25)] = 0x80 | 61;
    const report = ngDeviceReport('', b, original);
    expect(report.buttons[25].changed).toBe(true);
    expect(report.buttons[3].changed).toBe(false);
    ngAdvanced.write(b, 0);
    ngAdvanced.write(original, 0);
    expect(ngDeviceReport('', b, original).buttons[3].changed).toBe(true);
    setNgFunction(original, 'layer', 25, 'button');
    ngAdvanced.write(original, 1);
    original[ngOutput(25)] = b[ngOutput(25)];
    expect(ngDeviceReport('', b, original).buttons[3].changed).toBe(false);
  });

  it('flags changes to a shifted line if only its enabled state changed', () => {
    const { data: b } = ngDemo();
    setNgFunction(b, 'layer', 25, 'tempo');
    const original = b.slice();
    ngAdvanced.write(b, 0);
    expect(b[ngLayer(25)]).toEqual(original[ngLayer(25)]);
    expect(ngDeviceReport('', b, original).buttons[3].changed).toBe(true);
  });
});
