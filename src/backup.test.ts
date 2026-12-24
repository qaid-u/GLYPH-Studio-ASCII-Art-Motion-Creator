import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {parseBackup, serializeBackup, withUniqueIds, type StoredProject} from './backup';

// Node has no ImageData.
beforeAll(() => vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} }));
afterAll(() => vi.unstubAllGlobals());

const bytes = Uint8Array.from({length: 70000}, (_, i) => i % 256);
const ascii = () => ({
  id: 'a', name: 'Portrait', updatedAt: 1, filename: 'p.png', source: new Blob([bytes], {type: 'image/png'}),
  settings: {columns: 90, invert: false, ramp: ' .#'}, motion: {effect: 'wave', speed: 1}, removeBackground: true,
  mask: new ImageData(new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]), 2, 1),
});
const converter = {converterType: 'image-converter', id: 'b', type: 'crt', name: 'CRT', source: new Blob(['x'], {type: 'image/webp'}), filename: 'c.webp', settings: {noise: 3}, duration: 5, updatedAt: 2};
const file = (project: unknown, extra: object = {}) => JSON.stringify({app: 'glyph-studio', version: 1, projects: [project], ...extra});
const valid = {id: 'a', name: 'n', updatedAt: 1, settings: {}, source: {type: 'image/png', data: 'eHk='}};

describe('project backup', () => {
  it('round trips images, masks and settings', async () => {
    const [first, second] = parseBackup(await serializeBackup([ascii(), converter] as unknown as StoredProject[]));
    const {source, mask, ...rest} = first as unknown as ReturnType<typeof ascii>;
    const {source: _source, mask: original, ...expected} = ascii();
    expect(rest).toEqual(expected);
    expect(source.type).toBe('image/png');
    expect(new Uint8Array(await source.arrayBuffer())).toEqual(bytes);
    expect([mask.width, mask.height, ...mask.data]).toEqual([2, 1, ...original.data]);
    expect(second).toMatchObject({id: 'b', type: 'crt', duration: 5, settings: {noise: 3}});
    expect(await second.source.text()).toBe('x');
  });

  it('gives colliding projects a new id and leaves others alone', () => {
    const projects = parseBackup(JSON.stringify({app: 'glyph-studio', version: 1, projects: [valid, {...valid, id: 'free'}, {...valid, id: 'free'}]}));
    const ids = withUniqueIds(projects, ['a']).map(p => p.id);
    expect(ids[0]).not.toBe('a');
    expect(ids[1]).toBe('free');
    expect(new Set([...ids, 'a']).size).toBe(4);
  });

  it.each([
    ['not JSON', '{'],
    ['another app', '{"projects":[]}'],
    ['future version', file(valid, {version: 2})],
    ['too many projects', JSON.stringify({app: 'glyph-studio', version: 1, projects: Array(501).fill(valid)})],
    ['non-object project', file(null)],
    ['missing name', file({...valid, name: undefined})],
    ['wrong field type', file({...valid, updatedAt: 'today'})],
    ['nested settings', file({...valid, settings: {a: {}}})],
    ['non-image source', file({...valid, source: {type: 'text/html', data: 'eHk='}})],
    ['bad base64', file({...valid, source: {type: 'image/png', data: '***'}})],
    ['oversized image', file({...valid, source: {type: 'image/png', data: 'A'.repeat(28_000_000)}})],
    ['mask size mismatch', file({...valid, mask: {width: 9, height: 9, data: 'eHk='}})],
    ['unknown converter type', file({...valid, converterType: 'other'})],
  ])('rejects %s', (_, text) => expect(() => parseBackup(text)).toThrow(Error));
});
