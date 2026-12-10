import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {groundTableQuery,structuredTableTools,tableIntentRouting,tableReadTool} from '../structured-table/index.mjs';
import {wikiTable,candidatePlans,rankCandidates,lowerCandidate,fieldIndex,featureCount} from './index.mjs';

const [data,output,action]=process.argv.slice(2);
if(!data||!output||!['fit','predict'].includes(action))
    throw Error('Usage: node study.mjs WIKISQL_DATA LOCAL_WORK_FOLDER [fit|predict]');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async name=>JSON.parse(await readFile(resolve(output,name),'utf8'));
const pinned={'train.jsonl':'b52247eab1ea56bd5d181b54814449495740df52492193f36926bdc2ee822488',
    'train.tables.jsonl':'5e65a734e355771d398b1e49049b40c98f78632616a2ee4171a4f5995f24eb50',
    'dev.tables.jsonl':'d029a11a4f35d36b4e867fd21b0cc0f22b5b9fa2d3b7ac28c7a57986e1325e30'};
async function readRows(file) {
    const bytes=await readFile(resolve(data,file));
    if(hash(bytes)!==pinned[file])throw Error('Changed WikiSQL source file '+file);
    return bytes.toString('utf8').trimEnd().split('\n').map(JSON.parse);
}
const all=await json('readings.local.json');
const split=action==='fit'?'train':'dev';
const selected=all.filter(row=>row.split===split);
const tables=new Map((await readRows(split+'.tables.jsonl')).map(table=>[table.id,table]));
function language(row){return {error:row.error,unread:row.unread,goals:row.goals};}
function normalizeEquality(value,type){
    if(type==='integer'){
        const number=Number(String(value).replaceAll(',',''));
        return Number.isSafeInteger(number)?number:null;
    }
    return typeof value==='string'?value.normalize('NFC').trim().toLowerCase():null;
}
function expected(sql,table){
    if(![0,3].includes(sql.agg)||sql.conds.length>1||sql.conds.some(([,op])=>op!==0))return null;
    const value=sql.conds[0], field=value&&table.schema[value[0]];
    const filter=value&&normalizeEquality(value[2],field?.type);
    if(value&&filter===null)return null;
    return {op:sql.agg===3?'count':'list',column:sql.agg===3?null:table.schema[sql.sel]?.id,
        filter:value?{column:field?.id,equals:filter}:null};
}
function matches(actual,wanted,table){
    if(!wanted||actual.op!==wanted.op||actual.column!==wanted.column||Boolean(actual.filter)!==Boolean(wanted.filter))return false;
    if(!actual.filter)return true;
    return actual.filter.column===wanted.filter.column&&
        normalizeEquality(actual.filter.equals,table.schema.find(field=>field.id===actual.filter.column)?.type)===wanted.filter.equals;
}
const planScore=(groups,ranked,gate)=>{
    let proposed=0,correct=0,rawCorrect=0;
    for(const [index,{labels}] of groups.entries()){
        const [lead,second]=ranked[index];
        if(!lead)continue;
        rawCorrect+=Number(labels[lead.index]);
        if(lead.score<gate.score||second&&lead.score-second.score<=gate.margin)continue;
        proposed++;correct+=Number(labels[lead.index]);
    }
    return {proposed,correct,rawCorrect,precision:proposed?correct/proposed:null};
};
if(action==='fit'){
    // This branch alone may open reference SQL, and only for the training split.
    const annotations=await readRows('train.jsonl'), groups={fit:[],calibration:[]};
    for(const row of selected){
        const native=annotations[row.index];
        if(native.table_id!==row.tableId||native.question!==row.question)throw Error('Wrong training row');
        const {table}=await wikiTable(tables.get(row.tableId));
        const candidates=table?candidatePlans(language(row),row.question,table).candidates:[];
        const wanted=table&&expected(native.sql,table);
        groups[row.section].push({candidates,labels:candidates.map(candidate=>matches(candidate,wanted,table)),supported:Boolean(wanted)});
    }
    const model={bias:-3,weights:Array(featureCount).fill(0)};
    for(let pass=0;pass<36;pass++){
        const fit=pass%2?[...groups.fit].reverse():groups.fit;
        for(const group of fit)for(const [index,candidate] of group.candidates.entries()){
            const features=candidate.features;
            const raw=features.reduce((acc,value,i)=>acc+value*model.weights[i],model.bias);
            const result=1/(1+Math.exp(-raw));
            const target=Number(group.labels[index]);
            const step=0.065*(target-result)*(target?2.5:1)/Math.sqrt(group.candidates.length);
            model.bias+=step;
            for(let j=0;j<model.weights.length;j++)
                model.weights[j]+=step*features[j]-0.000052*model.weights[j];
        }
    }
    const ranked=groups.calibration.map(group=>rankCandidates(group.candidates,model));
    let gate={score:2,margin:2},mark=planScore(groups.calibration,ranked,gate);
    for(let s=0;s<=20;s++)for(let m=0;m<=15;m++){
        const bounds={score:s/20,margin:m/50};
        const trial=planScore(groups.calibration,ranked,bounds);
        if(trial.proposed>=5&&trial.precision>=.85&&trial.correct>mark.correct){gate=bounds;mark=trial;}
    }
    const counts=items=>({rows:items.length,supported:items.filter(row=>row.supported).length,
        withCandidates:items.filter(row=>row.candidates.length).length,
        targetInPool:items.filter(row=>row.labels.some(Boolean)).length});
    const checkpoint={model,gate,fit:counts(groups.fit),calibration:counts(groups.calibration),mark};
    await writeFile(resolve(output,'checkpoint.local.json'),JSON.stringify(checkpoint,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify(checkpoint,null,2));
} else {
    // The dev SQL file is intentionally outside this branch.
    const {model,gate}=await json('checkpoint.local.json');
    const compiled=installIntentRoles(buildToolCatalog(structuredTableTools),tableIntentRouting());
    async function execute(plan,table,options={}){
        if(!plan)return null;
        const session=createThinkingSession({definitions:structuredTableTools,compiled,context:{table,...options}});
        const response=await session.submitText(plan.requestText);
        const observed=response.observation;
        if(response.status!=='solved'||observed?.tool!==tableReadTool||!observed.complete||observed.epistemic!=='entailed')
            return {status:response.status};
        const {operation,rows,rowIds,count,version,sourceId}=observed.value;
        const evidence=observed.evidence;
        const checkWitness=row=>{
            const original=table.rows.find(item=>item.id===row.id);
            return row.cells.every(cell=>original?.cells[cell.column]===cell.value&&evidence.some(witness=>
                witness.rowId===row.id&&witness.columnId===cell.column&&witness.value===cell.value));
        };
        const validIdentity=sourceId===table.id&&version===table.version&&Array.isArray(evidence)&&evidence.length>0&&
            evidence.every(witness=>witness.sourceId===table.id&&witness.version===table.version)&&
            response.result.calls.some(call=>call.handler===tableReadTool);
        const valid=validIdentity&&(operation==='count' ? Array.isArray(rowIds)&&rowIds.length===count&&
            new Set(rowIds).size===count&&rowIds.every(id=>table.rows.some(row=>row.id===id))&&
            evidence.some(witness=>JSON.stringify(witness.rowIds)===JSON.stringify(rowIds)) :
            Array.isArray(rows)&&rows.length>0&&rows.every(checkWitness));
        if(!valid)return {status:'provenance-failed'};
        return {status:'verified',sourceId,version,operation,
            values:operation==='count'?[count]:rows.map(row=>row.cells.length===1?row.cells[0].value:row.cells.map(cell=>cell.value))};
    }
    const records=[];
    for(const row of selected){
        const {table,reason}=await wikiTable(tables.get(row.tableId));
        const id={index:row.index,tableId:row.tableId,originalCircuitSha256:hash(JSON.stringify(row.goals))};
        if(!table){records.push({...id,reason,readable:false});continue;}
        const reading=language(row);
        const planInput=!reading.error&&!reading.unread?.length&&reading.goals?.length===1?reading.goals[0]:null;
        const exact=planInput?groundTableQuery(planInput,{table,allowSelectedSource:true}):null;
        const existing=planInput?groundTableQuery(planInput,{table,allowSelectedSource:true,allowTableBinding:true}):null;
        const candidates=candidatePlans(reading,row.question,table);
        const [lead,second]=rankCandidates(candidates.candidates,model);
        const promoted=Boolean(lead&&lead.score>=gate.score&&(!second||lead.score-second.score>gate.margin));
        const projection=candidate=>({op:candidate.op,select:candidate.column===null?null:fieldIndex(candidate.column),
            filter:candidate.filter&&[fieldIndex(candidate.filter.column),candidate.filter.equals]});
        const projected=lead?lowerCandidate(lead.candidate,table):null;
        const shadow=projected?await execute(projected,table):null;
        records.push({...id,readable:true,reason:candidates.reason,
            candidates:candidates.candidates.map(projection),top:lead?projection(lead.candidate):null,promoted,
            proposedCircuitSha256:projected?hash(projected.projectedSemanticGoal):null,
            disposition:promoted?(shadow?.status??'lowering-rejected'):'abstain',
            exact:await execute(exact,table,{allowSelectedSource:true}),
            existing:await execute(existing,table,{allowSelectedSource:true,allowTableBinding:true}),
            learned:promoted?shadow:null,topShadow:shadow});
    }
    const destination=resolve(output,'predictions.local.json');
    await writeFile(destination,JSON.stringify(records,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({turns:records.length,promoted:records.filter(row=>row.promoted).length,
        executed:records.filter(row=>row.learned?.status==='verified').length,digest:hash(await readFile(destination))},null,2));
}
