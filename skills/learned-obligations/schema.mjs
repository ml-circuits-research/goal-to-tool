import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {schemasText} from '../../lib/contracts.mjs';

const schema=fields=>({open:false,fields:Object.fromEntries(
    Object.entries(fields).map(([name,type])=>[name,{type:type.replace(/\?$/u,''),required:!type.endsWith('?')}]))});
export const fragmentSchemas={
    'fragment.pattern':schema({wireType:'string',output:'string',checks:'number',entry:'ref'}),
    'fragment.slot':schema({owner:'ref',role:'string',kind:'string',literal:'string?'}),
    'fragment.step':schema({owner:'ref',effect:'string'}),
    'fragment.port':schema({owner:'ref',step:'ref',name:'string',from:'ref?',capture:'string?'}),
    'fragment-benchmark.protocol':schema({version:'number',fitSeeds:'string',fitVariants:'string',
        maxProgramOperations:'number',maxOfflineCandidates:'number',maxSteps:'number',maxCost:'number',
        maxExpansions:'number',maxSolutions:'number',maxDepth:'number'}),
    'fragment-benchmark.case':schema({seed:'number',variant:'number',original:'string',catalogSha256:'string'}),
    'fragment-benchmark.outcome':schema({caseId:'string',baseline:'string',learned:'string',
        baselinePending:'string',learnedPending:'string',learnedExpansions:'number',learnedAlternatives:'number',
        expected:'string',learnedGoal:'string',baselineGoal:'string',learnedCalls:'number',
        baselineStatus:'string',learnedStatus:'string',baselineValue:'string',learnedValue:'string',
        baselineRuntimeUs:'number',learnedRuntimeUs:'number',baselineCompileUs:'number',learnedCompileUs:'number',
        baselineExpansions:'number',baselineCalls:'number',baselineFragmentApplications:'string',
        learnedFragmentApplications:'string',baselinePlanProofs:'string',learnedPlanProofs:'string'}),
    'fragment-benchmark.fit':schema({kind:'string',candidates:'number',executions:'number',survivors:'number'}),
    'fragment-benchmark.verification':schema({patternId:'string',fitFamily:'string',checks:'number',
        programSha256:'string'})
};
export const schemaSop=()=>schemasText(fragmentSchemas,'fragment_schema_');

const referenceTypes={entry:'fragment.step',owner:'fragment.pattern',step:'fragment.step',from:'fragment.step'};
const coreKey=key=>key.replace(/[A-Z]/gu,letter=>'_'+letter.toLowerCase()).replaceAll('sha256','sha_digest');
const embedded=new Set(['original',...['baseline','learned'].flatMap(arm=>
    ['Pending','Goal','Value','FragmentApplications','PlanProofs'].map(field=>arm+field))]);
export const coreCircuit=source=>serializeCircuit(parseSop(source).wires.map(row=>
    Object.fromEntries(Object.entries(row).map(([key,value])=>[coreKey(key),
        embedded.has(key)?'base64:'+Buffer.from(value,'utf8').toString('base64'):value]))));
export function coreSchemaSop(module){
    const rows=Object.entries(fragmentSchemas).filter(([name])=>name.startsWith(module+'.'));
    const exports=rows.map(([name])=>' exports='+name.slice(module.length+1)).join('');
    return ['@'+module+' core.module name='+module+' version=1'+exports,...rows.flatMap(([name,shape])=>[
        '@'+name+' core.type of='+name+' closed=true',
        ...Object.entries(shape.fields).map(([key,rule])=>'@'+name+'.'+coreKey(key)+' core.slot of='+name+
            ' key='+coreKey(key)+' kind='+(rule.type==='number'?'integer':rule.type)+
            (rule.type==='ref'?' type='+referenceTypes[key]:'')+(rule.required?' present=true':''))
    ])].join('\n')+'\n';
}
