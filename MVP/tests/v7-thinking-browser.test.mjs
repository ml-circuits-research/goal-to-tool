import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.listeners=new Map();this.value='';this.textContent='';this.disabled=false;}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=[...items];}addEventListener(name,fn){this.listeners.set(name,fn);}}
test('browser chat uses the real100tool catalog, preserves intermediate work and queries its conversation',async()=>{
 const oldDocument=globalThis.document,oldFetch=globalThis.fetch,html=await readFile(new URL('../browser/thinking.html',import.meta.url),'utf8'),elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element()]));
 globalThis.document={getElementById:id=>elements.get(id),createElement:tag=>new Element(tag)};globalThis.fetch=async url=>({ok:true,text:()=>readFile(url,'utf8')});
 const click=id=>elements.get(id).listeners.get('click')();
 try{
  await import('../browser/thinking-app.mjs?functional-v7');assert.equal(elements.get('tool').children.length,100);
  const first=await click('submit');assert.equal(first.status,'progress');assert.equal(first.goalEstablished,false);assert.equal(elements.get('calls').children.length,2);
  const saved=click('snapshot');assert.match(saved,/thinking.session/);assert.equal(click('restore'),true);
  let result;for(let i=0;i<8;i++){result=await click('continue');if(result.status==='solved')break;}assert.equal(result.status,'solved');assert.match(elements.get('answer').textContent,/checked path/);
  elements.get('tool').value='history.get-request';click('example');const history=await click('submit');assert.equal(history.status,'solved');assert.match(history.observation.value.original,/answer.progress-cnl/);assert.ok(elements.get('history').children.length>=4);
 }finally{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;globalThis.fetch=oldFetch;}
});
