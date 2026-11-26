import {routeModel} from './model-routing.mjs';
// Fixed V1 stage names only; never infer executable commands from project content.
const contest=Object.freeze({research:['research',[]],plan:['planning',[]],'output-document':['writing',['docx','libreoffice','pypdf']],'output-prototype':['development',[]],'output-presentation':['writing',['pptx','libreoffice']],'output-video':['writing',['ffmpeg','ffprobe']],'output-design':['writing',['pillow']],'output-data':['research',['openpyxl']],audit:['review',[]],package:['review',[]]});
const development=Object.freeze({baseline:['development',[]],design:['planning',[]],'build-frontend':['development',[]],'build-backend':['development',[]],'build-mobile':['development',[]],'build-data':['development',[]],'build-ai':['development',[]],'build-infra':['development',[]],integration:['development',[]],audit:['review',[]],handoff:['writing',[]]});
export function stageExecutionPreparation(kind,stage){
 const map=kind==='contest'?contest:kind==='development'?development:null;
 if(!map||!Object.hasOwn(map,stage))return null;
 const [workKind,tools]=map[stage];
 return {stage,workKind,...routeModel({kind:workKind}),toolCandidates:[...tools],toolExecutionAuthorized:false,needsIndependentReview:true};
}
