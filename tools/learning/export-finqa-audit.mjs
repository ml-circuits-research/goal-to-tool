import {readFile,writeFile} from 'node:fs/promises';
import {serializeCircuit} from '../../lib/sop.mjs';

const [intakePath,auditPath,outputPath]=process.argv.slice(2);
if(!outputPath)throw Error('Usage: node export-finqa-audit.mjs INTAKE_JSON AUDIT_JSON OUTPUT_SOP');
const [intake,audit]=await Promise.all([intakePath,auditPath].map(async path=>JSON.parse(await readFile(path,'utf8'))));
const file=path=>intake.files.find(row=>row.path===path);
if(intake.split!=='train'||intake.revision!==audit.sourceRevision||intake.rows!==audit.rows||
    file('dataset/train.json')?.sha256!==audit.sourceTrainSha256||
    file('code/evaluate/evaluate.py')?.sha256!==audit.evaluatorSha256)
    throw Error('Intake and audit identities do not match');
const count=value=>{
    if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid audit count');
    return value;
};
const ref=$ref=>({$ref});
const artifacts=intake.files.map((row,index)=>({id:ref('file'+index),type:'learning-corpus.artifact',
    name:row.path,origin:row.url,bytes:count(row.bytes),checksum:row.sha256,git_blob:row.gitBlob}));
const wires=[{
    id:ref('source'),type:'learning-corpus.source',name:'FinQA',revision:intake.revision,
    origin:intake.source,split:intake.split,rows:count(intake.rows),purpose:intake.purpose,
    license_file:intake.licenseFile,excluded_split:intake.excludedSplits,
    artifact:artifacts.map(row=>row.id),retrieved_at:intake.retrievedAt
},...artifacts,{
    id:ref('audit'),type:'learning-corpus.audit',source:ref('source'),rows:count(audit.rows),
    unique_ids:count(audit.uniqueIds),duplicate_ids:count(audit.duplicateIds.length),
    missing_fields:count(Object.values(audit.missingObservationFields).reduce((a,b)=>a+b,0)),
    matched:count(audit.programs['matches-annotated-execution']??0),
    parse_rejected:count(audit.programs['parse-or-dag-rejected']??0),
    execution_invalid:count(audit.programs['invalid-execution']??0),
    execution_exceptions:count(audit.programs['evaluator-exception']??0),
    answer_disagreements:count(audit.programs['execution-answer-disagreement']??0),
    distinct_skeletons:count(audit.distinctOrderedOperationAndReferenceSkeletons),
    skeletons_at_least_ten:count(audit.distinctShapesWithAtLeast10Examples),
    elapsed_us:count(Math.round(audit.elapsedSeconds*1e6)),
    executed_function:audit.executedSourceFunctions,evaluator_checksum:audit.evaluatorSha256,
    limitation:audit.limitations
}];
let serial=0;
for(const [category,values] of [['operator',audit.operators],['program-length',audit.programLengths],
    ['dependency-depth',audit.terminalDependencyDepth],
    ['largest-skeleton',Object.fromEntries(audit.largestShapeExamples.map((value,index)=>[index+1,value]))]]){
    for(const [key,value] of Object.entries(values))wires.push({id:ref('metric'+serial++),
        type:'learning-corpus.metric',audit:ref('audit'),category,key,count:count(value)});
}
await writeFile(outputPath,serializeCircuit(wires),{flag:'wx'});
