/** Launch a process that dies after the effect; resume in a genuinely new process. */
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decodeCheckpoint} from '../../lib/checkpoint.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
export async function restartDemonstration(directory){
 const worker=fileURLToPath(new URL('worker.mjs',import.meta.url));
 const crashed=spawnSync(process.execPath,[worker,'crash',directory],{encoding:'utf8'});
 if(crashed.status!==73)throw Error('Expected crash after durable effect, got '+crashed.status+': '+crashed.stderr);
 const before=await decodeCheckpoint(await readFile(join(directory,'agent','durable_demo.checkpoint.sop'),'utf8'));
 const resumed=spawnSync(process.execPath,[worker,'resume',directory],{encoding:'utf8'});
 if(resumed.status!==0)throw Error('Restart failed: '+resumed.stderr);
 const world=await decodeCheckpoint(await readFile(join(directory,'world','world.checkpoint.sop'),'utf8'));
 const report=parseSop(await readFile(join(directory,'report.sop'),'utf8')).wires[0];
 if(world.snapshot.effects!==1||world.snapshot.receipts.length!==1||report.status!=='solved')throw Error('Restart failed to preserve exactly one actual effect');
 const summary=serializeCircuit([{id:{$ref:'restart'},type:'restart.result',firstExit:73,status:report.status,effects:world.snapshot.effects,calls:report.steps,pendingGeneration:before.generation,originalOperation:world.snapshot.receipts[0].operation}]);
 await writeFile(join(directory,'summary.sop'),summary);return {summary,report,world:world.snapshot,pending:before.snapshot};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const write=process.argv.includes('--write'),directory=write?fileURLToPath(new URL('results/',import.meta.url)):await mkdtemp(join(tmpdir(),'sop-restart-demo-'));
 if(write){await rm(directory,{recursive:true,force:true});await mkdir(directory,{recursive:true});}
 try{const result=await restartDemonstration(directory);console.log(result.summary.trim());}finally{if(!write)await rm(directory,{recursive:true,force:true});}
}
