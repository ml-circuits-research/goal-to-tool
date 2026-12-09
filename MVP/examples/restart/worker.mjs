/** One process of the restart demonstration. The first process deliberately exits. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {runAgent,runtimeSchemas} from '../../src/engine.mjs';
import {makeObservation} from '../../src/observations.mjs';
import {createFileJournal} from '../../src/journal-node.mjs';
import {encodeCheckpoint,decodeCheckpoint,sha256} from '../../src/checkpoint.mjs';
import {parseSop,validateWires} from '../../src/sop.mjs';
import {validateProgress} from '../../src/progress.mjs';
const [phase,directory]=process.argv.slice(2);
if(!['crash','resume'].includes(phase)||!directory)throw Error('Usage: worker.mjs crash|resume <directory>');
const destination=resolve(directory);await mkdir(destination,{recursive:true});
const [catalogText,requestText]=await Promise.all(['catalog.sop','request.sop'].map(file=>readFile(new URL(file,import.meta.url),'utf8')));
const worldJournal=createFileJournal(join(destination,'world')),worldIdentity=await sha256('durable-restart-demo-world-v3');
async function loadWorld(){const record=await worldJournal.load('world');return record?{generation:record.generation,world:(await decodeCheckpoint(record.text,{identity:worldIdentity})).snapshot}:{generation:0,world:{effects:0,receipts:[]}};}
const invoke=async({tool,args,operation})=>{
 const {generation,world}=await loadWorld();
 if(tool.handler==='durable.enable'){
  // Deliberately non-idempotent: an erroneous repeated write would increment again.
  world.effects++;
  const fact={concept:'enabled',theme:args.resource,quantity:world.effects};
  world.receipts.push({operation,resource:args.resource,fact});
  const text=await encodeCheckpoint({executionId:'world',generation:generation+1,identity:worldIdentity,snapshot:world});
  await worldJournal.save('world',text,{expectedGeneration:generation});
  if(phase==='crash')process.exit(73);
  return makeObservation({operation,tool:tool.name,outcome:'ok',facts:[fact]});
 }
 if(tool.handler==='durable.status'){
  const receipt=world.receipts.find(row=>row.operation===args.operation);if(!receipt)throw Error('Original operation has no durable receipt');
  return makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'operation',theme:args.operation,property:'confirmed'},receipt.fact]});
 }
 throw Error('Unknown demonstration adapter');
};
const result=await runAgent({catalogText,requestText,invoke,executionId:'durable_demo',journal:createFileJournal(join(destination,'agent'))});
const errors=[...validateWires(parseSop(result.reportText).wires,runtimeSchemas),...validateWires(parseSop(result.traceText).wires,runtimeSchemas),...validateProgress(result.progressText)];if(errors.length)throw Error(errors.join('; '));
await writeFile(join(destination,'report.sop'),result.reportText);await writeFile(join(destination,'progress.sop'),result.progressText);await writeFile(join(destination,'events.sop'),result.traceText);
if(result.status!=='solved')throw Error(result.status+': '+result.detail);
console.log(result.status+'; calls='+result.calls.length+'; effects='+(await loadWorld()).world.effects);
