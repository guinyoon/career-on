import {homedir} from 'node:os';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync} from 'node:fs';
const defs=Object.freeze({libreoffice:{version:'26.8.3.1',purpose:'Office conversion'},ffmpeg:{version:'9.1',purpose:'Video production'},ffprobe:{version:'9.1',purpose:'Media inspection'},tesseract:{version:'5.5.3',purpose:'Korean/English OCR'},python:{version:'3.12',purpose:'Isolated production environment'},docx:{version:'1.2.0',purpose:'Word document'},pptx:{version:'1.0.2',purpose:'Presentation'},reportlab:{version:'5.1.2',purpose:'PDF production'},openpyxl:{version:'3.1.5',purpose:'Spreadsheet'},pillow:{version:'13.0.0',purpose:'Image processing'},pypdf:{version:'7.1.1',purpose:'PDF inspection'}});
export const PRODUCTION_TOOLS=defs;
function plain(p){try{const s=lstatSync(p);return s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&realpathSync(p).toLowerCase()===p.toLowerCase();}catch{return false;}}
export function productionToolPresence({root=process.cwd()}={}){
 if(process.platform!=='win32')return {platformSupported:false,tools:[],executionAuthorized:false};
 const ff=join(homedir(),'AppData','Local','Microsoft','WinGet','Packages','Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe','ffmpeg-9.1-full_build','bin');
 const paths={libreoffice:join('C:\\Program Files','LibreOffice','program','soffice.com'),ffmpeg:join(ff,'ffmpeg.exe'),ffprobe:join(ff,'ffprobe.exe'),tesseract:join('C:\\Program Files','Tesseract-OCR','tesseract.exe'),python:join(resolve(root),'.enterprise-staging','tools-venv','Scripts','python.exe')};
 const site=join(resolve(root),'.enterprise-staging','tools-venv','Lib','site-packages');
 const dist={docx:'python_docx',pptx:'python_pptx',reportlab:'reportlab',openpyxl:'openpyxl',pillow:'pillow',pypdf:'pypdf'};
 const tools=Object.entries(defs).map(([id,d])=>({id,expectedVersion:d.version,purpose:d.purpose,present:plain(paths[id]??join(site,dist[id]+'-'+d.version+'.dist-info','METADATA')),versionVerified:false,executionVerified:false,executionAuthorized:false}));
 return {platformSupported:true,tools,executionAuthorized:false,externalAuthorized:false};
}
