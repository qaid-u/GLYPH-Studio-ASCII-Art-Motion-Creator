import type {Project} from './projects';
import type {ConverterProject} from './converters/projects';

export type StoredProject = Project | ConverterProject;
const APP = 'glyph-studio', VERSION = 1;
export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024, MAX_PROJECTS = 500, MAX_MASK_SIDE = 4096;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
// Records saved by older versions can lack newer fields, so only the fields in REQUIRED must exist.
const REQUIRED = ['id', 'name', 'updatedAt', 'source', 'settings'];
const FIELDS: Record<string, 'string' | 'number' | 'boolean' | 'object'> = {
  id: 'string', name: 'string', updatedAt: 'number', filename: 'string', settings: 'object',
  motion: 'object', removeBackground: 'boolean', removalMethod: 'string', tolerance: 'number',
  subjectThreshold: 'number', transparentPng: 'boolean', fps: 'number', aspect: 'string', fit: 'string',
  filenameOutput: 'string', pngScale: 'number', videoSize: 'number', edgeStrength: 'number', loop: 'boolean',
  converterType: 'string', type: 'string', duration: 'number',
};

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function fromBase64(value: unknown): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string') throw Error('Backup contains damaged image data.');
  let binary: string;
  try { binary = atob(value); } catch { throw Error('Backup contains damaged image data.'); }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isPrimitive = (value: unknown) => typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);

export async function serializeBackup(projects: StoredProject[]): Promise<string> {
  const records = await Promise.all(projects.map(async project => {
    const mask = 'mask' in project ? project.mask : null;
    return {
      ...project,
      source: {type: project.source.type, data: toBase64(new Uint8Array(await project.source.arrayBuffer()))},
      ...(mask ? {mask: {width: mask.width, height: mask.height, data: toBase64(new Uint8Array(mask.data.buffer, mask.data.byteOffset, mask.data.byteLength))}} : {}),
    };
  }));
  return JSON.stringify({app: APP, version: VERSION, projects: records});
}

function parseProject(value: unknown): StoredProject {
  const invalid = () => Error('Backup contains an invalid project.');
  if (!isObject(value) || REQUIRED.some(key => value[key] === undefined)) throw invalid();
  const project: Record<string, unknown> = {};
  for (const [key, type] of Object.entries(FIELDS)) {
    const field = value[key];
    if (field === undefined) continue;
    if (type === 'object' ? !isObject(field) || !Object.values(field).every(isPrimitive) : typeof field !== type || !isPrimitive(field)) throw invalid();
    project[key] = field;
  }
  if (!project.id || (project.converterType !== undefined && project.converterType !== 'image-converter')) throw invalid();

  const source = value.source;
  if (!isObject(source) || !IMAGE_TYPES.includes(source.type as string)) throw Error('Backup images must be PNG, JPEG, or WebP.');
  const bytes = fromBase64(source.data);
  if (bytes.length > MAX_IMAGE_BYTES) throw Error('A backup image is larger than 20 MB.');
  project.source = new Blob([bytes], {type: source.type as string});

  const mask = value.mask;
  if (mask === null) project.mask = null;
  else if (mask !== undefined) {
    if (!isObject(mask)) throw invalid();
    const {width, height} = mask as {width: number; height: number};
    if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= MAX_MASK_SIDE)) throw invalid();
    const pixels = fromBase64(mask.data);
    if (pixels.length !== width * height * 4) throw invalid();
    project.mask = new ImageData(new Uint8ClampedArray(pixels.buffer), width, height);
  }
  return project as unknown as StoredProject;
}

/** Validates an untrusted backup file. Throws with a user-facing message; returns nothing partial. */
export function parseBackup(text: string): StoredProject[] {
  if (text.length > MAX_BACKUP_BYTES) throw Error('Backup file is larger than 200 MB.');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw Error('This file is not valid JSON.'); }
  if (!isObject(data) || data.app !== APP || !Array.isArray(data.projects)) throw Error('This file is not a GLYPH Studio backup.');
  if (data.version !== VERSION) throw Error('This backup version is not supported.');
  if (data.projects.length > MAX_PROJECTS) throw Error(`A backup can hold at most ${MAX_PROJECTS} projects.`);
  return data.projects.map(parseProject);
}

/** Gives a fresh id to every incoming project whose id is already taken, in storage or earlier in the file. */
export function withUniqueIds(incoming: StoredProject[], existing: Iterable<string>): StoredProject[] {
  const taken = new Set(existing);
  return incoming.map(project => {
    const id = taken.has(project.id) ? crypto.randomUUID() : project.id;
    taken.add(id);
    return id === project.id ? project : {...project, id};
  });
}
