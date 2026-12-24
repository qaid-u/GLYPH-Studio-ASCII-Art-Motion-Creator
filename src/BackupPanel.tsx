import {useRef, useState} from 'react';
import {MAX_BACKUP_BYTES, parseBackup, serializeBackup} from './backup';
import {exportProjects, importProjects} from './projects';
import {tools} from './converters/engine';

const count = (n: number) => `${n} project${n === 1 ? '' : 's'}`;

export function BackupPanel() {
  const [status, setStatus] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [places, setPlaces] = useState<{id: string; title: string}[]>([]);
  const input = useRef<HTMLInputElement>(null);
  async function run(task: () => Promise<string>) {
    setBusy(true); setError(''); setStatus(''); setPlaces([]);
    try { setStatus(await task()); } catch (e) { setError(e instanceof Error ? e.message : 'Backup failed.'); } finally { setBusy(false); }
  }
  const download = () => run(async () => {
    const projects = await exportProjects();
    if (!projects.length) return 'There are no saved projects in this browser to export.';
    const text = await serializeBackup(projects);
    parseBackup(text); // never hand out a file that cannot be imported again
    const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    const link = document.createElement('a'); link.href = url; link.download = 'glyph-studio-backup.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return `Exported ${count(projects.length)}.`;
  });
  const restore = (file: File) => run(async () => {
    if (file.size > MAX_BACKUP_BYTES) throw Error('Backup file is larger than 200 MB.');
    const projects = parseBackup(await file.text());
    await importProjects(projects);
    const imported = new Set<string>(projects.map(p => 'converterType' in p ? p.type : 'ascii'));
    setPlaces([{id: 'ascii', title: 'Image to ASCII'}, ...tools].filter(t => imported.has(t.id)));
    return `Imported ${count(projects.length)}. Existing projects were not changed.`;
  });
  return <section className="features" aria-labelledby="backup-title">
    <div className="label"><strong id="backup-title">PROJECT BACKUP</strong><small>LOCAL ONLY</small></div>
    <p className="note">Download the projects saved in this browser as one JSON file, or add projects from a backup. Open saved projects from the editor that made them.</p>
    <p><button type="button" className="converter-button" disabled={busy} onClick={download}>Export projects</button> <button type="button" className="converter-button" disabled={busy} onClick={() => input.current?.click()}>Import projects</button></p>
    <input ref={input} type="file" accept="application/json,.json" hidden aria-label="Choose a project backup file" onChange={e => { const file = e.target.files?.[0]; if (file) void restore(file); e.target.value = ''; }}/>
    {status && <p className="note" role="status">{status}</p>}
    {places.length > 0 && <p className="note">Open imported projects in: {places.map(t => <a className="ascii-link" key={t.id} href={`#/converter/${t.id}`}>{t.title}</a>)}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
