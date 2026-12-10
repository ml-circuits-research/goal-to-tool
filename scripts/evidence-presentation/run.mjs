import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [goalPath,outPath,fixture] = process.argv.slice(2);
const presentEvidence = process.env.PRESENT_EVIDENCE === '1';
const printFailures = presentEvidence && process.env.PRESENT_FAILURES === '1';
if (!goalPath || !outPath || !fixture) throw Error('Pass goal-to-tool checkout and a new output JSON path.');
const goal = pathToFileURL(resolve(goalPath)+'/');
const get = path => import(new URL(path,goal));
const read = path => readFile(new URL(path,goal),'utf8');
const source = await readFile(fixture);
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const {cases,seed}=JSON.parse(source);
if (!cases.length || new Set(cases.map(item=>item.id)).size!==cases.length) throw Error('Unexpected cohort');
const rows = [];
const [thinking,dialogue,contracts,simFile,simWorkspace,availability,defaults,roles] = await Promise.all([
    get('lib/thinking-session.mjs'),get('lib/dialogue.mjs'),get('lib/contracts.mjs'),get('lib/simulation.mjs'),
    get('lib/workspace-simulation.mjs'),get('examples/availability/register.mjs'), get('tools/default/index.mjs'),
    get('skills/agenda-routing/catalog.mjs'),
]);
const catalogs = {fs:await read('catalog/tools.sop'),activation:await read('examples/workspace/catalog.sop'),
    availability:await read('examples/availability/catalog.sop')};
const failureProfiles = printFailures ? {fs:await read('catalog/failure-presentation.sop'),
    availability:await read('examples/availability/failure-presentation.sop')} : {};
const availabilityAdapter=await availability.registerAvailabilityTools(contracts.loadCatalog(catalogs.availability));
const selectedDefinitions=defaults.defaultTools.filter(tool=>['math.rational.evaluate','math.statistics.describe','question.list',
    'task.list','task.suspend','task.progress','task.inspect','history.summarize','history.list-turns','history.get-task-status',
    'history.get-request'].includes(tool.name));
const definitions=printFailures?selectedDefinitions:selectedDefinitions.map(({failurePresentation,...tool})=>tool);
const shippedPolicy=(await read('catalog/default/intent-providers.sop')).split('\n');
const providers=shippedPolicy.filter(line=>line.includes('routing.effect')&&definitions.some(tool=>line.includes('tool="'+tool.name+'"')));
const policy=shippedPolicy.filter(line=>line.includes('routing.intent')&&providers.some(provider=>provider.includes('intent=$'+line.split(' ')[0].slice(1)+' '))).concat(providers).join('\n');
const compiled=roles.installIntentRoles(defaults.buildToolCatalog(definitions),policy);
globalThis.fetch=async ()=>{throw Error('Benchmark blocks external network access');};
const rev=directory=>execFileSync('git',['-C',directory,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const stateEqual=(left,right)=>isDeepStrictEqual(left,right);
const visible=(text,item)=>typeof text==='string'&&item.visible.every(x=>new RegExp(x,'iu').test(text)) &&
    !(item.forbidden??[]).some(x=>new RegExp(x,'iu').test(text));
const at=(value,path)=>path.split('.').reduce((part,key)=>part?.[key],value);
const valueOkay=(value,item)=>item.fields?.every(rule=>Object.hasOwn(rule,'approx')
    ? typeof at(value,rule.path)==='number'&&Math.abs(at(value,rule.path)-rule.approx)<1e-9
    : isDeepStrictEqual(at(value,rule.path),rule.is))??true;
const positive=item=>!item.expectedStatus||item.expectedStatus==='solved';
function score(item, observed) {
    const expectedStatus=item.expectedStatus??'solved';
    const success=observed.status===expectedStatus;
    return {...observed,visible:visible(observed.text,item),success,
        pass:success&&observed.valueOK===true&&observed.stateOK===true&&visible(observed.text,item)};
}

async function runMvp(item) {
    const simulation=item.mvp==='fs'?simFile.createSimulation({stateText:item.stateText})
        :item.mvp==='activation'?simWorkspace.createWorkspaceSimulation({stateText:item.stateText}):null;
    const invoke=simulation?.invoke??availabilityAdapter.invoke;
    const before=simulation?.snapshot();
    const session=dialogue.createDialogue({catalogText:catalogs[item.mvp],invoke,contextText:item.context,
        sessionId:item.id.replaceAll('-','_'),presentEvidence,failurePresentationText:failureProfiles[item.mvp]??'',runOptions:{limits:{maxSteps:25}}});
    const requestText=item.request??availability.availabilityRequest(item.windows,item.duration);
    const response=await session.submit({requestText});
    const after=simulation?.snapshot();
    let stateOK=stateEqual(before,after)&&(!simulation||simulation.effects.length===0);
    if(item.state==='copy'){
        const delta=after.files.filter(file=>!before.files.some(old=>old.path===file.path));
        stateOK=delta.length===1&&delta[0].path===item.target&&delta[0].text===item.payload &&
            stateEqual({...after,files:after.files.filter(file=>file.path!==item.target)},before)&&simulation.effects.length===1;
    }else if(item.state==='activate'){
        const old=before.resources.find(resource=>resource.name===item.target);
        const changed={...old,status:'active',version:old.version+1};
        stateOK=stateEqual(after,{...before,resources:before.resources.map(resource=>resource===old?changed:resource)})
            &&simulation.effects.length===1;
    }
    const facts=response.result?.facts??[];
    const witness=item.fact && facts.find(fact=>fact.concept===item.fact&&Object.entries(item.factFields)
        .every(([key,value])=>stateEqual(fact[key],value)));
    const valueOK= item.mvp==='availability'?Boolean(witness):item.fact?Boolean(witness)===positive(item):true;
    return score(item,{status:response.status,text:response.cnlText,valueOK,stateOK,calls:response.result?.calls?.length??0,
        witness:witness??null,effects:simulation?.effects.length??0,facts:response.result?.facts,world:after??null});
}

async function runOracle(item) {
    const session=thinking.createThinkingSession({definitions,compiled,presentEvidence,...structuredClone(item.workspace??{}),
        historySource:()=>structuredClone(item.history??[])});
    const before=session.workspace.view();
    const response=await session.submitText(defaults.cognitiveRequest(item.intent,item.input));
    const after=session.workspace.view();
    let stateOK=stateEqual(before,after);
    if(item.state==='suspend'){
        const old=before.tasks.find(task=>task.id===item.input.taskId);
        stateOK=after.revision===before.revision+1&&after.events.length===before.events.length+1&&
            after.tasks.find(task=>task.id===old.id)?.status==='suspended'&&
            stateEqual(after.tasks.filter(row=>row.id!==old.id),before.tasks.filter(row=>row.id!==old.id))&&
            stateEqual(after.facts,before.facts)&&stateEqual(after.questions,before.questions);
    }
    return score(item,{status:response.status,text:response.cnlText,valueOK:valueOkay(response.observation?.value,item),
        stateOK,calls:response.result?.calls?.length??0,effects:after.events.length-before.events.length,
        witness:response.observation?.value??null,world:after});
}


const start=performance.now();
for(const item of cases){
    const result=await (item.mvp?runMvp(item):runOracle(item));
    rows.push({id:item.id,family:item.family,...result});
}
const groups=Object.groupBy(rows,row=>row.family);
const scoreRows=items=>({n:items.length,visible:items.filter(row=>row.visible).length,full:items.filter(row=>row.pass).length,
    outcomeReceiptState:items.filter(row=>row.success&&row.valueOK&&row.stateOK).length});
const summary={all:scoreRows(rows),families:Object.fromEntries(Object.entries(groups).map(([key,value])=>[key,scoreRows(value)]))};
const runtime={node:process.version,goal:rev(goalPath),fixtureSha256:sha(source),seed,presentEvidence,printFailures,ms:performance.now()-start};
await writeFile(outPath,JSON.stringify({runtime,summary,rows},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({runtime,summary},null,2));
