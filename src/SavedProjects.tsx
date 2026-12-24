import {useEffect,useId,useRef,useState} from 'react';
import type {StoredProject} from './backup';
import {deleteProject,getProject,saveProject,updateProject} from './projects';
import {validImageDimensions} from './imageInput';

const UNTITLED='Untitled project', DELAY=1200;
const damaged=()=>Error('This saved project is damaged.');
const why=(e:unknown)=>e instanceof Error&&!(e instanceof DOMException)?e.message:e instanceof DOMException&&e.name==='QuotaExceededError'?'Browser storage is full. Delete a saved project and try again.':'Browser storage is unavailable or blocked.';
const label=(p:StoredProject)=>typeof p.name==='string'&&p.name?p.name:'Damaged project';
// Every write from either editor runs in call order, so an older save can never finish last.
let queue:Promise<unknown>=Promise.resolve();
function queued<T>(task:()=>Promise<T>):Promise<T>{const next=queue.then(task);queue=next.catch(()=>{});return next}
const tags=new WeakMap<object,number>();let tagged=0;
function tag(_key:string,value:unknown){if(!(value instanceof Blob||value instanceof ImageData))return value;let n=tags.get(value);if(!n)tags.set(value,n=++tagged);return n}

/** Missing settings take today's defaults; a setting of the wrong type marks the record as damaged. */
export function withDefaults<T extends object>(defaults:T,stored:unknown):T{
  if(!stored||typeof stored!=='object')throw damaged();
  for(const [key,value] of Object.entries(defaults)){const found=(stored as Record<string,unknown>)[key];if(found!==undefined&&typeof found!==typeof value)throw damaged()}
  return {...defaults,...stored};
}

export async function decode(record:StoredProject):Promise<{file:File;image:HTMLImageElement;mask:ImageData|null}>{
  const {source,filename,name}=record,mask='mask' in record?record.mask:null;
  if(typeof name!=='string'||!(source instanceof Blob)||(mask&&!(mask instanceof ImageData)))throw damaged();
  const file=new File([source],typeof filename==='string'&&filename?filename:'image',{type:source.type}),url=URL.createObjectURL(file),image=new Image();
  image.src=url;
  try{await image.decode()}catch{throw damaged()}finally{URL.revokeObjectURL(url)}
  if(!validImageDimensions(image.naturalWidth,image.naturalHeight))throw damaged();
  return {file,image,mask:mask??null};
}

type Options={
  list:()=>Promise<StoredProject[]>;
  /** Everything a record holds apart from id, name and time; null while there is no image. */
  fields:object|null;
  /** Decodes and validates, then returns the function that puts the record on screen. */
  restore:(record:StoredProject)=>Promise<()=>boolean>;
  active:boolean;
};

/** Saved projects for one editor. The callbacks read only refs and setters, so stale closures may call them. */
export function useProjects({list,fields,restore,active}:Options){
  const [name,setName]=useState(UNTITLED),[openId,setOpenId]=useState<string|null>(null),[items,setItems]=useState<StoredProject[]>([]),[saveState,setSaveState]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[epoch,setEpoch]=useState(0);
  const id=useRef<string|null>(null),baseline=useRef<string|null>(null),writing=useRef(0);
  const signature=JSON.stringify([name,fields],tag);
  const latest=useRef({name,fields,signature,list,restore});
  latest.current={name,fields,signature,list,restore};
  // "baseline" is what storage (or a freshly loaded image) holds: null adopts the next render, '' means a save failed.
  const dirty=()=>!!latest.current.fields&&baseline.current!==null&&latest.current.signature!==baseline.current;
  const attach=(next:string|null)=>{id.current=next;setOpenId(next)};
  const rebase=()=>{baseline.current=null;setEpoch(n=>n+1)};
  const refresh=()=>latest.current.list().then(found=>setItems(found.sort((a,b)=>b.updatedAt-a.updatedAt))).catch(e=>setError(why(e)));

  function write(autosave:boolean,target:string):Promise<boolean>{
    const {name,fields,signature}=latest.current,title=name.trim()||UNTITLED;
    const record={...fields,id:target,name:title,updatedAt:Date.now()} as StoredProject;
    baseline.current=signature;writing.current++;setSaveState('Saving…');
    // Autosave only updates a record that still exists, so it cannot bring back a deleted one.
    return queued(()=>autosave?updateProject(record):saveProject(record).then(()=>true)).then(found=>{
      writing.current--;
      if(id.current===target){
        if(!found){attach(null);baseline.current='';setSaveState('');setError('This project is no longer in storage. Press Save project to keep it as a new one.')}
        else if(latest.current.signature===signature){setSaveState('Saved');setError('')}
      }
      void refresh();return found;
    },e=>{
      writing.current--;
      if(id.current===target){baseline.current='';setSaveState('Could not save')}
      setError(`Could not save “${title}”. ${why(e)}`);return false;
    });
  }
  const flush=():Promise<unknown>=>id.current&&dirty()?write(true,id.current):queue;

  useEffect(()=>{
    if(baseline.current===null){if(fields)baseline.current=signature;return}
    if(!id.current||!dirty()){if(!writing.current)setSaveState(s=>s==='Saving…'?'Saved':s);return}
    setSaveState('Saving…');
    const timer=setTimeout(()=>void flush(),DELAY);
    return()=>clearTimeout(timer);
  },[signature,epoch,openId]);
  useEffect(()=>{
    const hide=()=>void flush(),leave=(e:BeforeUnloadEvent)=>{if(id.current&&(dirty()||writing.current)){hide();e.preventDefault()}};
    window.addEventListener('pagehide',hide);document.addEventListener('visibilitychange',hide);window.addEventListener('beforeunload',leave);
    return()=>{window.removeEventListener('pagehide',hide);document.removeEventListener('visibilitychange',hide);window.removeEventListener('beforeunload',leave);hide()};
  },[]);
  useEffect(()=>{if(active)void refresh()},[active]);

  async function save(){
    if(!latest.current.fields)return;
    const fresh=!id.current,target=id.current??crypto.randomUUID();
    setMessage('');setError('');attach(target);
    if(await write(false,target)){setMessage('Project saved.');setEpoch(n=>n+1)}
    else if(fresh&&id.current===target)attach(null);
  }
  useEffect(()=>{if(!active)return;const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save()}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[active]);

  async function attempt(action:string,task:()=>Promise<void>){
    setBusy(true);setMessage('');setError('');
    try{await task()}catch(e){setError(`Could not ${action} the project. ${why(e)}`);void refresh()}finally{setBusy(false)}
  }
  async function read(target:string){const record=await getProject(target);if(!record)throw Error('It is no longer in storage.');return record}
  const open=(item:StoredProject)=>attempt('open',async()=>{
    await flush();
    const record=await read(item.id),apply=await latest.current.restore(record);
    await flush();
    if(dirty()&&!window.confirm(`Open “${record.name}”? Unsaved changes to the current image will be lost.`))return;
    if(!apply())return;
    attach(record.id);setName(record.name);setSaveState('');rebase();setMessage('Project opened.');
  });
  const duplicate=(item:StoredProject)=>attempt('duplicate',async()=>{
    if(id.current===item.id)await flush();
    const record=await read(item.id),base=`${label(record).slice(0,70)} copy`;
    let title=base;for(let n=2;items.some(p=>p.name===title);n++)title=`${base} ${n}`;
    await queued(()=>saveProject({...record,id:crypto.randomUUID(),name:title,updatedAt:Date.now()}));
    await refresh();setMessage(`Duplicated as “${title}”.`);
  });
  function remove(item:StoredProject){
    if(!window.confirm(`Delete “${label(item)}” from this device?`))return;
    const current=id.current===item.id;
    // Detach first so no pending autosave targets the record.
    if(current){attach(null);baseline.current=latest.current.signature;setSaveState('')}
    void attempt('delete',async()=>{
      try{await queued(()=>deleteProject(item.id))}catch(e){if(current){attach(item.id);baseline.current=''}throw e}
      await refresh();setMessage('Project deleted.');
    });
  }
  /** Call before showing a newly chosen image: it must not be saved into the project that was open. */
  function detach(){void flush();if(id.current){attach(null);setName(UNTITLED)}setSaveState('');setMessage('');setError('');rebase()}
  /** Call when the app itself produces part of the record, such as a subject mask: that is not an edit. */
  function derived(openedWithoutIt:boolean){if((openedWithoutIt||!id.current)&&!dirty())rebase()}

  return {name,setName,openId,items,saveState,message,error,busy,canSave:!!fields,save,open,duplicate,remove,detach,derived};
}

export function ProjectsPanel({projects,disabled=false}:{projects:ReturnType<typeof useProjects>;disabled?:boolean}){
  const title=useId();
  return <section className="projects" aria-labelledby={title}>
    <div className="label"><strong id={title}>PROJECTS &nbsp; / &nbsp; SAVED LOCALLY</strong></div>
    <label className="field">Project name <input value={projects.name} maxLength={80} onChange={e=>projects.setName(e.target.value)}/></label>
    <div className="playback"><button type="button" disabled={!projects.canSave||projects.busy} onClick={()=>void projects.save()}>Save project</button><span className="save-state">{projects.saveState}</span></div>
    <p className="note" aria-live="polite">{projects.message}</p>
    {projects.error&&<p className="error" role="alert">{projects.error}</p>}
    {projects.items.length?<ul className="project-list">{projects.items.map(p=><li className="project-row" key={p.id}>
      <span>{label(p)}{p.id===projects.openId&&' (open)'}</span>
      <button type="button" aria-label={`Open ${label(p)}`} disabled={disabled||projects.busy} onClick={()=>void projects.open(p)}>Open</button>
      <button type="button" aria-label={`Duplicate ${label(p)}`} disabled={projects.busy} onClick={()=>void projects.duplicate(p)}>Duplicate</button>
      <button type="button" aria-label={`Delete ${label(p)}`} disabled={projects.busy} onClick={()=>projects.remove(p)}>Delete</button>
    </li>)}</ul>:<p className="note">No saved projects yet.</p>}
    <p className="note">After you save a project, later edits save automatically. Clearing browser data can delete local projects.</p>
  </section>;
}
