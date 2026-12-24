import type {Settings} from './engine';
import type {Motion} from './animation';
import type {ConverterProject} from './converters/projects';
import {withUniqueIds,type StoredProject} from './backup';
export interface Project {id:string; name:string; updatedAt:number; source:Blob; filename:string; settings:Settings; motion:Motion; removeBackground:boolean; removalMethod:'subject'|'color'; tolerance:number; subjectThreshold:number; transparentPng:boolean; mask:ImageData|null; fps:number; aspect:string; fit:string; filenameOutput:string; pngScale:number; videoSize:number; edgeStrength:number; loop?:boolean}
function database():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const request=indexedDB.open('glyph-studio',1);request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
async function access<T>(mode:IDBTransactionMode, operation:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('projects',mode),req=operation(tx.objectStore('projects'));let result:T;req.onsuccess=()=>{result=req.result};tx.oncomplete=()=>{db.close();resolve(result)};tx.onerror=()=>{db.close();reject(tx.error)};tx.onabort=()=>{db.close();reject(tx.error||Error('Storage transaction aborted'))}})}
export const listProjects=async()=>(await access<(Project|ConverterProject)[]>('readonly',s=>s.getAll())).filter((p):p is Project=>!('converterType' in p));
export const allConverterProjects=async()=>(await access<(Project|ConverterProject)[]>('readonly',s=>s.getAll())).filter((p):p is ConverterProject=>'converterType' in p&&p.converterType==='image-converter');
export const saveConverterProject=(project:ConverterProject)=>access<IDBValidKey>('readwrite',s=>s.put(project));
export const deleteConverterProject=(id:string)=>access<undefined>('readwrite',s=>s.delete(id));
export const saveProject=(project:StoredProject)=>access<IDBValidKey>('readwrite',s=>s.put(project));
export const deleteProject=(id:string)=>access<undefined>('readwrite',s=>s.delete(id));
export const getProject=(id:string)=>access<StoredProject|undefined>('readonly',s=>s.get(id));
/** Writes only if the record still exists; the check and the write share one transaction. */
export async function updateProject(project:StoredProject):Promise<boolean>{let found=false;await access('readwrite',s=>{const request=s.getKey(project.id);request.addEventListener('success',()=>{if(request.result!==undefined){found=true;s.put(project)}});return request});return found}
export const exportProjects=()=>access<StoredProject[]>('readonly',s=>s.getAll());
// add() rather than put(): a clash aborts the whole transaction instead of overwriting.
export async function importProjects(projects:StoredProject[]):Promise<void>{if(!projects.length)return;const keys=await access<IDBValidKey[]>('readonly',s=>s.getAllKeys());const records=withUniqueIds(projects,keys.map(String));await access<IDBValidKey>('readwrite',s=>records.map(record=>s.add(record)).pop()!)}
