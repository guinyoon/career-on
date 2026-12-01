import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectArchitecture} from '../src/architecture-inspection.mjs';
import {buildModuleView,layoutArchitectureGraph,toMermaid,toMarkdown} from '../web/architecture-map.mjs';

test('module dependency map supports all modules, group drill-down and search',()=>{
 const architecture=inspectArchitecture();
 const all=buildModuleView(architecture);
 assert.ok(all.nodes.length>=architecture.moduleCount-2);
 assert.ok(all.edges.length>100);
 const ids=new Set(all.nodes.map(n=>n.id));
 for(const edge of all.edges){assert.ok(ids.has(edge.from));assert.ok(ids.has(edge.to));}
 const group=buildModuleView(architecture,'module-group-0');
 assert.ok(group.nodes.length>0);
 assert.ok(group.nodes.some(n=>n.group==='module-group-0'));
 const query=buildModuleView(architecture,'all','server.mjs');
 assert.ok(query.nodes.some(n=>n.label==='server.mjs'));
 assert.ok(query.nodes.length<all.nodes.length);
});

test('diagram layout and export formats preserve nodes and links',()=>{
 const architecture=inspectArchitecture(),view=architecture.blueprints.views.find(x=>x.id==='business');
 const layout=layoutArchitectureGraph(view);
 assert.ok(layout.width>1000);
 assert.equal(layout.positions.size,view.nodes.length);
 const mermaid=toMermaid(view),markdown=toMarkdown(view);
 assert.ok(mermaid.startsWith('flowchart LR'));
 assert.ok(mermaid.includes('founder_request'));
 assert.ok(markdown.includes('# 기획부터 납품까지'));
 assert.ok(markdown.includes('## 연결'));
});
