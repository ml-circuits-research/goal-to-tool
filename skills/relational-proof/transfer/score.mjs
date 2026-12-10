import {readFile,writeFile} from 'node:fs/promises';
const [label,split,pred,out]=process.argv.slice(2);
if(!out || !['development','confirmation'].includes(split))throw Error('Usage: score.mjs PANELS.json development|confirmation PREDICTIONS.json SCORES.json');
const read=async n=>JSON.parse(await readFile(n));
const ls=new Map((await read(label))[split].map(r=>[r.id,r]));
const norm=t=>String(t).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}.+-]+/gu,' ').trim();
const includes=(text,value)=>(' '+norm(text).replace(/\.(?!\d)/gu,' ').replace(/\s+/gu,' ').trim()+' ').includes(' '+norm(value).replace(/\.(?!\d)/gu,' ').replace(/\s+/gu,' ').trim()+' ');
const tally={},rows=[],seen=new Set();
for(const r of await read(pred)){
 const g=ls.get(r.id),last=r.outputs.at(-1);
 if (!g || seen.has(r.id) || r.outputs.length!==g.turns.length || r.outputs.some(o=>o.failed))throw Error('Unexpected result '+r.id);
 seen.add(r.id);
 const includesValue=includes(last.answer,g.terminal.value);
 const cites=(out,part)=>(out.sources??[]).some(url=>url?.endsWith(part.citation));
 const citedValue=includesValue&&cites(last,g.terminal);
 const first=r.outputs[0];
 const intermediateCited=r.outputs.some(o=>cites(o,g.intermediate));
 const summary=tally[g.frame]??={n:0,value:0,citedValue:0,both:0,technicalErrors:0};
 summary.n++;summary.value+=includesValue;summary.citedValue+=citedValue;summary.both+=citedValue&&intermediateCited;
 summary.technicalErrors+=r.outputs.some(o=>o.failed);
 rows.push({id:r.id,frame:g.frame,includesValue,citedValue,intermediateCited,
   firstSupported:includes(first.answer,g.intermediate.value)&&cites(first,g.intermediate)});
}
if(seen.size!==ls.size)throw Error('Incomplete evaluation');
console.log(JSON.stringify(tally));
await writeFile(out,JSON.stringify({tally,rows}),{flag:'wx'});
