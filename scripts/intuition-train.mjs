import {mkdir,writeFile,readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {schemasText} from '../lib/contracts.mjs';
import {serializeCircuit} from '../lib/sop.mjs';
import {FEATURE_VERSION,featureCount,generateDataset,datasetToSop,datasetFromSop,datasetSchemas,encodePool,modelSchemas,collectionSchemas,verifySupport} from '../lib/intuition/index.mjs';
const exec=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url));
export async function prepareIntuitionTraining({datasetPath,modelDirectory,modelVersion='v1'}={}){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(modelVersion))throw TypeError('Invalid model version');
 const defaultRun=!datasetPath&&!modelDirectory&&modelVersion==='v1',episodes=datasetPath?datasetFromSop(await readFile(resolve(datasetPath),'utf8')):generateDataset(),models=modelDirectory?resolve(modelDirectory):join(root,'models/intuition-relevance'),folder=defaultRun?join(root,'data/intuition'):models,text=datasetToSop(episodes);
 const training=episodes.filter(e=>e.split==='train'),validation=episodes.filter(e=>e.split==='validation'),test=episodes.filter(e=>e.split==='test'),groupCount=set=>new Set(set.map(e=>e.group)).size;const trainDigest=createHash('sha256').update(datasetToSop(training)).digest('hex'),testDigest=createHash('sha256').update(datasetToSop(test)).digest('hex');
 for(const e of [...training,...validation]){const positives=e.labels.filter(l=>l.relevance===1).map(l=>l.candidate),checked=verifySupport(e,positives);if(!checked.solved||checked.complete!==true||positives.some(id=>!checked.support.includes(id)))throw Error('Training labels require a rechecked support proof for '+e.id);}
 const groups=new Map();for(const e of episodes){if(groups.has(e.group)&&groups.get(e.group)!==e.split)throw Error('A problem/conversation group crosses dataset splits');groups.set(e.group,e.split);}for(const subset of [training,validation])if(!subset.length||![0,1].every(label=>subset.some(e=>e.labels.some(l=>l.relevance===label))))throw Error('Training and validation each require independently labelled positive and negative examples');
 // Validate first. Custom runs keep every generated artifact in their output directory.
 await mkdir(folder,{recursive:true});await mkdir(models,{recursive:true});
 if(!datasetPath)await writeFile(join(folder,'problems.sop'),text);
 await writeFile(join(folder,defaultRun?'schema.sop':'data-schema.sop'),schemasText({...datasetSchemas,...collectionSchemas},'intuition_data_schema_'));
 await writeFile(join(models,'schema.sop'),schemasText(modelSchemas,'intuition_model_schema_'));
 if(!datasetPath)await writeFile(join(folder,'sources.sop'),serializeCircuit([{id:{$ref:'synthetic_v1'},type:'intuition.source',name:'verified-synthetic-reasoning',version:'v1',origin:'local-generator',license:'project-generated',artifact:defaultRun?'data/intuition/problems.sop':'problems.sop',checksum:createHash('sha256').update(text).digest('hex'),transform:'lib/intuition/dataset.mjs#generateDataset',verification:'finite-positive-horn-v1; nonnegative-path-v1',status:'actually-generated-and-used'}]));
 await writeFile(join(models,'groups.sop'),serializeCircuit([...groups].map(([name,split],i)=>({id:{$ref:'group_'+i},type:'intuition.group',name,split}))));
 return {episodes,models,training,validation,test,trainDigest,testDigest,modelVersion,trainGroups:groupCount(training),validationGroups:groupCount(validation),testGroups:groupCount(test)};
}
export async function trainIntuition(options={}){
 const featureVersion=options.featureVersion??FEATURE_VERSION;
 if(!featureCount(featureVersion)) throw TypeError('Unknown intuition feature version');
 const prepared=await prepareIntuitionTraining(options),{episodes,models,training,validation,trainDigest,testDigest,modelVersion,trainGroups,validationGroups,testGroups}=prepared;
 const temp=await mkdtemp(join(tmpdir(),'sop-intuition-'));try{
  for(const [name,set]of [['train',training],['validation',validation]]){const rows=[];for(const e of set){const vectors=encodePool(e.goal,e.candidates,featureVersion),labels=new Map(e.labels.map(l=>[l.candidate,l.relevance]));for(let i=0;i<e.candidates.length;i++)if(labels.has(e.candidates[i].id))rows.push([labels.get(e.candidates[i].id),...vectors[i]].join('\t'));}await writeFile(join(temp,name+'.tsv'),rows.join('\n')+'\n');}
  const started=performance.now(),run=await exec(process.env.INTUITION_PYTHON ?? 'python3',[join(root,'scripts/intuition-fit.py'),'--train',join(temp,'train.tsv'),'--validation',join(temp,'validation.tsv'),'--output',models,'--version',modelVersion,'--feature-version',featureVersion,'--digest',trainDigest,'--train-groups',String(trainGroups),'--validation-groups',String(validationGroups)],{env:{...process.env,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1'},maxBuffer:1024*1024});
  await writeFile(join(models,'training-output.txt'),run.stdout+run.stderr);const report=serializeCircuit([{id:{$ref:'training'},type:'intuition.training',seed:7319,trainGroups,validationGroups,testGroups,trainDigest,testDigest,seconds:Math.round((performance.now()-started)*1000)/1e6,pythonOnlyTraining:true,runtimeDependencies:0,selection:'lowest-validation-balanced-log-loss',testUsedForTraining:false}]);await writeFile(join(models,'training.sop'),report);process.stdout.write(run.stdout+report);
 }finally{await rm(temp,{recursive:true,force:true});}
 return {episodes,models};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await trainIntuition({datasetPath:process.argv[2],modelDirectory:process.argv[3],modelVersion:process.argv[4],featureVersion:process.argv[5]});
