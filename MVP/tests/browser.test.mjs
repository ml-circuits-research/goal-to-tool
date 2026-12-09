import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseSop} from '../src/sop.mjs';
import {validateProgress} from '../src/progress.mjs';

class Element{
 constructor(tag='div'){this.tag=tag;this.children=[];this.listeners=new Map();this.dataset={};this.value='';this.textContent='';this.disabled=false;}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=[...children];}
 addEventListener(name,callback){this.listeners.set(name,callback);}
}
const flatten=element=>[element,...element.children.flatMap(child=>child instanceof Element?flatten(child):[])];

test('browser module executes every selectable scenario and renders global proofs and SOP controls',async()=>{
 const originalDocument=globalThis.document,originalFetch=globalThis.fetch;
 const html=await readFile(new URL('../browser/index.html',import.meta.url),'utf8');
 const elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match=>[match[1],new Element()]));
 globalThis.document={getElementById:id=>elements.get(id),createElement:tag=>new Element(tag),createTextNode:text=>({textContent:text})};
 globalThis.fetch=async url=>{try{const text=await readFile(url,'utf8');return {ok:true,status:200,text:async()=>text};}catch{return {ok:false,status:404,text:async()=>''};}};
 try{
  await import('../browser/app.mjs?functional-v3');
  const select=elements.get('scenario'),run=elements.get('run'),options=flatten(select).filter(node=>node.tag==='option');
  assert.equal(options.length,38);assert.equal(select.value,'deployment:01_global');assert.equal(run.disabled,false);
  const expected=new Map();
  for(const [domain,path]of [['deployment','global/scenarios.sop'],['knowledge','knowledge/scenarios.sop'],['workspace','workspace/scenarios.sop'],['files','scenarios.sop']]){
   const text=await readFile(new URL('../examples/'+path,import.meta.url),'utf8');for(const scenario of parseSop(text).wires)expected.set(domain+':'+scenario.folder,scenario.expected);
  }
  for(const option of options){
   select.value=option.value;await select.listeners.get('change')();const result=await run.listeners.get('click')();
   assert.ok(result,'Browser execution failed for '+option.value+': '+elements.get('status').textContent);
   assert.equal(result.status,expected.get(option.value),option.value+': '+result.detail);
   assert.deepEqual(validateProgress(elements.get('progress').textContent),[],option.value);
   if(option.value==='deployment:01_global'){
    assert.deepEqual(result.calls.map(call=>call.tool),['database.migrate','service.start']);
    assert.match(elements.get('preferences').textContent,/semantic-goal.preference/);
    const strings=flatten(elements.get('assessments')).map(node=>node.textContent).join('\n');assert.match(strings,/Toate condițiile trebuie îndeplinite împreună/);assert.doesNotMatch(strings,/Tool · undefined/);
   }
  }
  select.value='deployment:01_global';await select.listeners.get('change')();
  elements.get('request').value+='@unlinked semantic-goal.preference concept="execution" property="max-steps" quantity=0\n';
  const invalid=await run.listeners.get('click')();assert.equal(invalid.status,'invalid_input');assert.equal(invalid.steps,0);
 }finally{if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;globalThis.fetch=originalFetch;}
});
