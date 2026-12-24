import type {ToolId,ToolSettings} from './engine';
export type ConverterProject={converterType:'image-converter';id:string;type:ToolId;name:string;source:Blob;filename:string;settings:ToolSettings;duration:number;updatedAt:number;removeBackground?:boolean;removalMethod?:'subject'|'color';tolerance?:number;subjectThreshold?:number;mask?:ImageData|null};
export {allConverterProjects,saveConverterProject,deleteConverterProject} from '../projects';
