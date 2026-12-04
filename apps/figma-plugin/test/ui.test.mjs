import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
test('UI imports plain text, requires confirmation, rejects foreign/stale messages and preserves a receipt',()=>{
 const html=readFileSync(new URL('../src/ui.html',import.meta.url),'utf8');
 const elements=new Map();const get=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',disabled:false,checked:false});return elements.get(id);};
 const messages=[],parent={postMessage:m=>messages.push(m.pluginMessage)},window={};
 vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/u)[1],{document:{getElementById:get},parent,window});
 get('brief').value='{}';get('binding').value='{}';get('configure').onclick();assert.equal(messages.length,1);assert.equal(get('save').disabled,true);
 const configured={type:'configured',requestId:1,brief:{projectId:'PRJ-1',projectVersion:1,digest:'a'.repeat(64),body:{deadlineKst:'2026-12-31T18:00+09:00',submissionFormat:'<img onerror=evil>',requirements:'Synthetic requirements',judgingCriteria:[]}}};
 window.onmessage({source:{},data:{pluginMessage:configured}});assert.equal(get('details').textContent,'');
 window.onmessage({source:parent,data:{pluginMessage:{...configured,requestId:99}}});assert.equal(get('details').textContent,'');
 window.onmessage({source:parent,data:{pluginMessage:configured}});assert.match(get('details').textContent,/<img onerror=evil>/);assert.match(get('details').textContent,/미확인/);
 get('save').onclick();assert.equal(messages.length,1);get('confirmed').checked=true;get('confirmed').onchange();get('save').onclick();assert.equal(messages.at(-1).type,'save');assert.equal(get('save').disabled,true);
 window.onmessage({source:parent,data:{pluginMessage:{type:'receipt',requestId:2,receipt:{schemaVersion:1,items:[]}}}});assert.match(get('receipt').value,/schemaVersion/);assert.equal(get('confirmed').checked,false);
 assert.doesNotMatch(html,/innerHTML|fetch\(|localStorage|clipboard|https?:\/\//u);
});
