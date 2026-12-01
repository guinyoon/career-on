const NS='http://www.w3.org/2000/svg';
const STATUS={observed:'현재 확인',partial:'일부 구현',proposed:'설계 목표',blocked:'차단',approval:'승인 필요'};
const COLORS={observed:['#edf4ff','#4d78b8'],partial:['#fff5e4','#a87622'],proposed:['#f0efff','#7770b4'],blocked:['#fff0f0','#bd6262'],approval:['#fff7e9','#a87527']};
const make=(tag,cls='',value='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==''&&value!==null)n.textContent=String(value);return n;};
const svg=(tag,attrs={},value='')=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(value!=='')n.textContent=String(value);return n;};
function wrap(value,max=24){const s=String(value??'');const lines=[];for(let i=0;i<s.length;i+=max)lines.push(s.slice(i,i+max));return lines.slice(0,2);}
function safeId(value){return String(value).replace(/[^A-Za-z0-9_]/g,'_');}
function escapeMermaid(value){return String(value??'').replace(/"/g,"'").replace(/[\r\n]+/g,' ').replace(/[<>]/g,'');}
export function buildModuleView(architecture,groupId='all',query=''){
 const modules=architecture?.modules??[],groups=architecture?.groups??[],owner=new Map();
 for(const group of groups)for(const item of group.modules??[])if(!owner.has(item.file))owner.set(item.file,group.name);
 const grouped=[...groups.map((g,i)=>({id:'module-group-'+i,label:g.name,order:i})),{id:'module-group-other',label:'기타 모듈',order:groups.length}];
 const groupIdByName=new Map(groups.map((g,i)=>[g.name,'module-group-'+i]));
 const byFile=new Map(modules.map(m=>[m.file,m]));
 const matches=modules.filter(m=>!query||m.file.toLowerCase().includes(query.toLowerCase()));
 let included=new Set();
 if(query){
  for(const m of matches){included.add(m.file);for(const dep of m.imports??[])included.add(dep);for(const candidate of modules)if((candidate.imports??[]).includes(m.file))included.add(candidate.file);}
 }else if(groupId!=='all'){
  const selected=groups.find((g,i)=>'module-group-'+i===groupId);
  for(const m of selected?.modules??[]){included.add(m.file);for(const dep of m.imports??[])included.add(dep);for(const candidate of modules)if((candidate.imports??[]).includes(m.file))included.add(candidate.file);}
 }else for(const m of modules)included.add(m.file);
 const rows=modules.filter(m=>included.has(m.file));
 const usedGroups=new Set(rows.map(m=>groupIdByName.get(owner.get(m.file))??'module-group-other'));
 const visibleGroups=grouped.filter(g=>usedGroups.has(g.id));
 const nodes=rows.map(m=>({id:m.file,label:m.file,group:groupIdByName.get(owner.get(m.file))??'module-group-other',order:m.file,status:'observed',description:'정적 상대경로 import 분석 결과입니다. 런타임 호출 관계나 실제 업무 흐름 전체를 뜻하지 않습니다.',imports:m.imports??[],present:true,kind:'module'}));
 const edges=rows.flatMap(m=>(m.imports??[]).filter(dep=>included.has(dep)&&byFile.has(dep)).map(dep=>({from:m.file,to:dep,label:'import',kind:'module'})));
 return {id:'modules',title:'소스 모듈 의존성',description:'현재 저장소의 정적 상대경로 import 연결. 검색 또는 부서별 필터로 확대해 볼 수 있습니다.',kind:'static',groups:visibleGroups,nodes,edges,source:'architecture-inspection'};
}
export function layoutArchitectureGraph(view,{nodeWidth=238,nodeHeight=null,columnWidth=310,rowGap=null}={}){
 const moduleMode=view.id==='modules',h=nodeHeight??(moduleMode?58:86),gap=rowGap??(moduleMode?18:26);
 const groups=[...(view.groups??[])].sort((a,b)=>(a.order??0)-(b.order??0));
 const byGroup=new Map(groups.map(g=>[g.id,[]]));
 for(const n of view.nodes??[]){if(!byGroup.has(n.group))byGroup.set(n.group,[]);byGroup.get(n.group).push(n);}
 for(const list of byGroup.values())list.sort((a,b)=>typeof a.order==='number'&&typeof b.order==='number'?a.order-b.order:String(a.order??a.label).localeCompare(String(b.order??b.label),'ko'));
 const positions=new Map();let maxRows=1;
 groups.forEach((g,index)=>{const list=byGroup.get(g.id)??[];maxRows=Math.max(maxRows,list.length);list.forEach((n,row)=>positions.set(n.id,{x:48+index*columnWidth,y:94+row*(h+gap),width:nodeWidth,height:h,group:g.id,row,column:index}));});
 const width=Math.max(520,groups.length*columnWidth+48),height=Math.max(380,94+maxRows*(h+gap)+48);
 return {groups,positions,width,height,nodeWidth,nodeHeight:h,columnWidth,rowGap:gap};
}
export function toMermaid(view){
 const lines=['flowchart LR'];
 for(const n of view.nodes??[])lines.push('  '+safeId(n.id)+'["'+escapeMermaid(n.label)+' · '+escapeMermaid(STATUS[n.status]??'정적 분석')+'"]');
 for(const e of view.edges??[])lines.push('  '+safeId(e.from)+' -->'+(e.label?'|'+escapeMermaid(e.label)+'|':'')+' '+safeId(e.to));
 return lines.join('\n');
}
export function toMarkdown(view){
 const lines=['# '+view.title,'',view.description??'','', 'Nodes: '+(view.nodes??[]).length+' · Edges: '+(view.edges??[]).length,'','## 노드'];
 for(const n of view.nodes??[])lines.push('- **'+n.label+'** — '+(STATUS[n.status]??'정적 분석')+': '+(n.description??''));
 lines.push('','## 연결');
 for(const e of view.edges??[])lines.push('- '+e.from+' → '+e.to+(e.label?' ('+e.label+')':''));
 return lines.join('\n');
}
export function createArchitectureMap({tabs,canvas,svgRoot,inspector,search,moduleFilter,status,onStatus=()=>{}}){
 let payload=null,architecture=null,current='overview',filter='all',query='',selected=null,scale=1,tx=0,ty=0,diagram=null,layout=null,world=null,drag=null,resizeObserver=null;
 const announce=value=>{if(status)status.textContent=value;onStatus(value);};
 const setInspector=node=>{
  if(!inspector)return;inspector.replaceChildren();
  if(!node){inspector.append(make('p','architecture-inspector-empty','지도의 노드를 선택하면 상세 설명, 책임 범위, 연결된 파일과 근거를 확인할 수 있습니다.'));return;}
  const [bg,fg]=COLORS[node.status]??COLORS.observed;
  inspector.append(make('p','eyebrow','SELECTED NODE'),make('h3','architecture-inspector-title',node.label));
  const pill=make('span','architecture-status-pill',STATUS[node.status]??'정적 분석');pill.style.background=bg;pill.style.color=fg;inspector.append(pill);
  inspector.append(make('p','architecture-inspector-description',node.description??''));
  const addList=(title,values,render=x=>String(x))=>{if(!Array.isArray(values)||!values.length)return;const section=make('section','architecture-inspector-section');section.append(make('h4','',title));const list=make('ul');for(const value of values)list.append(make('li','',render(value)));section.append(list);inspector.append(section);};
  if(Number.isInteger(node.capacity))inspector.append(make('p','architecture-inspector-meta','예정 직무 슬롯 '+node.capacity+'개 · 실제 배치 인원 아님'));
  addList('주요 산출물',node.outputs);addList('권한·책임 경계',node.boundaries);addList('협업 부서',node.partners);addList('대표 직무',node.roleExamples,x=>x.id+' · '+x.role+' ('+x.rank+')');addList('연결된 소스 파일',node.sourceFiles);addList('정적 import 연결',node.imports);
  const outgoing=(diagram?.edges??[]).filter(e=>e.from===node.id),incoming=(diagram?.edges??[]).filter(e=>e.to===node.id);
  if(outgoing.length||incoming.length){const section=make('section','architecture-inspector-section');section.append(make('h4','','연결 관계'));for(const e of incoming)section.append(make('p','architecture-edge-detail','← '+(diagram.nodes.find(n=>n.id===e.from)?.label??e.from)+(e.label?' · '+e.label:'')));for(const e of outgoing)section.append(make('p','architecture-edge-detail','→ '+(diagram.nodes.find(n=>n.id===e.to)?.label??e.to)+(e.label?' · '+e.label:'')));inspector.append(section);}
 };
 function transform(){if(world)world.setAttribute('transform','translate('+tx+' '+ty+') scale('+scale+')');}
 function fit(){
  if(!layout||!canvas)return;const rect=canvas.getBoundingClientRect(),w=Math.max(480,rect.width),h=Math.max(360,rect.height);
  scale=Math.min((w-40)/layout.width,(h-40)/layout.height,1.2);tx=(1200-layout.width*scale)/2;ty=(720-layout.height*scale)/2;transform();
 }
 function zoom(factor,point=null){
  const next=Math.max(.18,Math.min(2.8,scale*factor));const rect=canvas.getBoundingClientRect(),cx=point?.x??rect.width/2,cy=point?.y??rect.height/2;
  const px=cx*1200/rect.width,py=cy*720/rect.height,ratio=next/scale;tx=px-(px-tx)*ratio;ty=py-(py-ty)*ratio;scale=next;transform();
 }
 function makeNode(n,pos,highlight){
  const g=svg('g',{'data-node-id':n.id,tabindex:'0',role:'button','aria-label':n.label+' · '+(STATUS[n.status]??'정적 분석')});
  const [bg,fg]=COLORS[n.status]??['#f5f7fb','#8794a4'];
  const selectedNow=n.id===selected;
  g.append(svg('rect',{x:pos.x,y:pos.y,width:pos.width,height:pos.height,rx:10,fill:bg,stroke:selectedNow?'#245da4':fg,'stroke-width':selectedNow?3:highlight?2:1.2,'stroke-dasharray':n.status==='proposed'?'5 3':'none'}));
  const titleLines=wrap(n.label,n.kind==='module'?30:22),titleY=pos.y+(n.kind==='module'?23:31);
  titleLines.forEach((line,i)=>g.append(svg('text',{x:pos.x+13,y:titleY+i*16,'font-size':n.kind==='module'?11:13,'font-weight':'700',fill:'#263b54'},line)));
  const sub=n.kind==='module'?'STATIC IMPORT':(STATUS[n.status]??'');
  g.append(svg('text',{x:pos.x+13,y:pos.y+pos.height-12,'font-size':9,'font-weight':'700',fill:fg},sub));
  if(n.capacity)g.append(svg('text',{x:pos.x+pos.width-12,y:pos.y+pos.height-12,'font-size':9,'text-anchor':'end',fill:'#697b8f'},'예정 '+n.capacity+'석'));
  g.addEventListener('click',e=>{e.stopPropagation();selected=n.id;setInspector(n);renderDiagram(false);});
  g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selected=n.id;setInspector(n);renderDiagram(false);}});
  return g;
 }
 function renderDiagram(doFit=true){
  if(!diagram||!svgRoot||!canvas)return;
  layout=layoutArchitectureGraph(diagram);
  const rect=canvas.getBoundingClientRect(),vw=Math.max(480,rect.width),vh=Math.max(360,rect.height);
  svgRoot.setAttribute('viewBox','0 0 '+(vw*1200/Math.max(1,rect.width))+' '+(vh*720/Math.max(1,rect.height)));
  svgRoot.replaceChildren();
  const defs=svg('defs');const marker=svg('marker',{id:'architecture-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto-start-reverse'});marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:'#a6b3c2'}));defs.append(marker);svgRoot.append(defs);
  const style=svg('style',{},'.arch-edge{fill:none;stroke:#aebac8;stroke-width:1.5;opacity:.78;marker-end:url(#architecture-arrow)}.arch-edge.is-collab{stroke-dasharray:5 5;opacity:.48}.arch-group-title{font:700 12px Inter,Pretendard,sans-serif;fill:#60748a}.arch-edge-label{font:10px Inter,Pretendard,sans-serif;fill:#8a98a8}');svgRoot.append(style);
  world=svg('g');svgRoot.append(world);
  for(const group of layout.groups){const nodes=diagram.nodes.filter(n=>n.group===group.id);const index=layout.groups.indexOf(group),x=48+index*layout.columnWidth;world.append(svg('text',{x,y:58,class:'arch-group-title'},group.label+' · '+nodes.length));world.append(svg('line',{x1:x,y1:70,x2:x+layout.nodeWidth,y2:70,stroke:'#dbe4ee','stroke-width':1}));}
  for(const e of diagram.edges??[]){const a=layout.positions.get(e.from),b=layout.positions.get(e.to);if(!a||!b)continue;
   const ax=a.x+a.width,ay=a.y+a.height/2,bx=b.x,by=b.y+b.height/2,mid=(ax+bx)/2;
   const path=svg('path',{d:'M '+ax+' '+ay+' C '+mid+' '+ay+', '+mid+' '+by+', '+bx+' '+by,class:'arch-edge'+(e.label==='협업'?' is-collab':'')});
   if(e.label)path.append(svg('title',{},e.label));world.append(path);
  }
  for(const n of diagram.nodes){const pos=layout.positions.get(n.id);if(pos)world.append(makeNode(n,pos,query&&n.label.toLowerCase().includes(query.toLowerCase())));}
  if(doFit)fit();else transform();
  const selectedNode=diagram.nodes.find(n=>n.id===selected);if(selectedNode)setInspector(selectedNode);
  announce(diagram.nodes.length+'개 노드 · '+diagram.edges.length+'개 연결 · '+diagram.title);
 }
 function chooseView(id){
  current=id;selected=null;
  if(id==='modules')diagram=buildModuleView(architecture,filter,query);
  else diagram=payload.views.find(v=>v.id===id)??payload.views[0];
  for(const b of tabs.querySelectorAll('[data-map-view]')){const active=b.dataset.mapView===id;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active));}
  if(moduleFilter)moduleFilter.hidden=id!=='modules';
  setInspector(null);renderDiagram(true);
 }
 function refreshModules(){if(current==='modules')chooseView('modules');}
 function exportText(name,mime,content){const blob=content instanceof Blob?content:new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=make('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function svgDocument(){
  const clone=svgRoot.cloneNode(true);clone.setAttribute('xmlns',NS);clone.setAttribute('width',layout.width);clone.setAttribute('height',layout.height);clone.setAttribute('viewBox','0 0 '+layout.width+' '+layout.height);
  const g=clone.querySelector('g');if(g)g.setAttribute('transform','translate(0 0) scale(1)');
  return new XMLSerializer().serializeToString(clone);
 }
 function exportPng(){
  const source=svgDocument(),blob=new Blob([source],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),img=new Image();
  img.onload=()=>{const c=document.createElement('canvas');const factor=Math.min(2,4096/layout.width,4096/layout.height);c.width=Math.max(1,Math.round(layout.width*factor));c.height=Math.max(1,Math.round(layout.height*factor));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);c.toBlob(out=>{if(out)exportText('guin yoon-architecture.png','image/png',out);URL.revokeObjectURL(url);},'image/png');};
  img.onerror=()=>{URL.revokeObjectURL(url);announce('PNG 내보내기에 실패했습니다. SVG로 내보내 주세요.');};img.src=url;
 }
 tabs.addEventListener('click',e=>{const b=e.target.closest('[data-map-view]');if(b)chooseView(b.dataset.mapView);});
 if(search)search.addEventListener('input',()=>{query=search.value.trim();refreshModules();if(current!=='modules'&&diagram){for(const g of svgRoot.querySelectorAll('[data-node-id]'))g.classList.toggle('is-search-match',query&&g.getAttribute('data-node-id').toLowerCase().includes(query.toLowerCase()));}});
 if(moduleFilter)moduleFilter.addEventListener('change',()=>{filter=moduleFilter.value;refreshModules();});
 const bind=(id,event,fn)=>{const n=document.getElementById(id);if(n)n.addEventListener(event,fn);};
 bind('architecture-map-fit','click',()=>fit());bind('architecture-map-zoom-in','click',()=>zoom(1.2));bind('architecture-map-zoom-out','click',()=>zoom(.83));
 bind('architecture-map-export-svg','click',()=>exportText('guin yoon-architecture.svg','image/svg+xml',svgDocument()));
 bind('architecture-map-export-png','click',exportPng);
 bind('architecture-map-export-mermaid','click',()=>exportText('guin yoon-architecture.mmd','text/plain;charset=utf-8',toMermaid(diagram)));
 bind('architecture-map-export-md','click',()=>exportText('guin yoon-architecture.md','text/markdown;charset=utf-8',toMarkdown(diagram)));
 svgRoot.addEventListener('pointerdown',e=>{if(e.target.closest('[data-node-id]'))return;drag={x:e.clientX,y:e.clientY,tx,ty};svgRoot.setPointerCapture(e.pointerId);});
 svgRoot.addEventListener('pointermove',e=>{if(!drag)return;const r=svgRoot.getBoundingClientRect();tx=drag.tx+(e.clientX-drag.x)*1200/r.width;ty=drag.ty+(e.clientY-drag.y)*720/r.height;transform();});
 const endDrag=()=>{drag=null;};svgRoot.addEventListener('pointerup',endDrag);svgRoot.addEventListener('pointercancel',endDrag);
 svgRoot.addEventListener('wheel',e=>{e.preventDefault();const r=canvas.getBoundingClientRect();zoom(e.deltaY<0?1.1:.91,{x:e.clientX-r.left,y:e.clientY-r.top});},{passive:false});
 svgRoot.addEventListener('click',e=>{if(e.target===svgRoot||e.target===world){selected=null;setInspector(null);}});
 if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(diagram)fit();});resizeObserver.observe(canvas);}
 return {
  render(data,arch){payload=data;architecture=arch;tabs.replaceChildren();for(const v of [...payload.views,{id:'modules',title:'소스 모듈',description:'정적 import 연결',kind:'static'}]){const b=make('button','architecture-map-tab',v.title);b.type='button';b.dataset.mapView=v.id;b.setAttribute('aria-pressed','false');tabs.append(b);}if(moduleFilter){moduleFilter.replaceChildren();const all=make('option','','전체 모듈');all.value='all';moduleFilter.append(all);for(const [i,g] of (architecture.groups??[]).entries()){const o=make('option','',g.name);o.value='module-group-'+i;moduleFilter.append(o);}}chooseView('overview');},
  chooseView,fit,clear(){payload=null;architecture=null;diagram=null;layout=null;world=null;selected=null;tabs.replaceChildren();svgRoot.replaceChildren();inspector.replaceChildren();if(moduleFilter)moduleFilter.value='all';if(search)search.value='';announce('Architecture map cleared.');},destroy(){resizeObserver?.disconnect();svgRoot.replaceChildren();tabs.replaceChildren();inspector.replaceChildren();}
 };
}
