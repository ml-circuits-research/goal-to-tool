import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createThinkingSession} from '../../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../../tools/default/catalog.mjs';
import {installIntentRoles} from '../../agenda-routing/catalog.mjs';
import {createTableSource,groundTableQuery,structuredTableTools,tableIntentRouting} from '../index.mjs';
import {panel,sourceData} from './panel.mjs';

const [action,arg]=process.argv.slice(2);
const compiled=installIntentRoles(buildToolCatalog(structuredTableTools),tableIntentRouting());
if(action==='capture'){
    const host=pathToFileURL(resolve(arg)+'/');
    const {createNodePipeline}=await import(new URL('scripts/node-pipeline.mjs',host));
    const {createLanguage}=await import(new URL('docs/language.mjs',host));
    const resources={readers:new Map()};
    createNodePipeline({resources});
    try{
        for(const reader of ['rvss','brainvss']) for(const section of panel){
            for(const [index,[text]] of section.checks.entries()){
                const language=await createLanguage(reader,resources);
                try{
                    const reading=await language.read(text);
                    console.log(JSON.stringify({reader,id:section.id,index,text,unread:reading.unread,
                        goals:reading.goals.map(goal=>goal.sop),syntax:reading.syntax,error:reading.error??null}));
                } finally {await language.close();}
            }
        }
    } finally {await Promise.all([...resources.readers.values()].map(reader=>reader.close()));}
} else if(action==='score'){
    const sources=new Map();
    for(const spec of panel) sources.set(spec.id,{spec,table:await createTableSource(sourceData(spec))});
    const rows=(await readFile(arg,'utf8')).trim().split('\n').map(JSON.parse);
    if(rows.length!==2*panel.reduce((total,section)=>total+section.checks.length,0))
        throw new Error('Missing frozen reader cases');
    for(const row of rows){
        const {spec,table}=sources.get(row.id);
        const [text,expected,value]=spec.checks[row.index];
        if(text!==row.text) throw new Error('Reader capture differs from the frozen panel');
        const scores={};
        for(const [arm,allowSelectedSource,allowTableBinding] of
            [['strict',false,false],['selected',true,false],['tolerant',true,true]]){
            const eligible=!row.error&&row.unread?.length===0&&row.goals.length===1;
            const plan=eligible?groundTableQuery(row.goals[0],{table,allowSelectedSource,allowTableBinding}):null;
            const response=plan?await createThinkingSession({
                definitions:structuredTableTools,compiled,context:{table,allowSelectedSource,allowTableBinding}
            }).submitText(plan.requestText):null;
            const observation=response?.observation;
            const reading=observation?.value;
            const outcome=reading?.operation??null;
            const answer=outcome==='cell'?observation.evidence[0].value:outcome==='list'?reading.rows.map(r=>r.id):
                outcome==='count'?reading.count:outcome==='clarify'?(reading.reason==='ambiguous-filter-role'?'role':'row'):null;
            const exact=expected===null?!plan:expected===outcome&&JSON.stringify(value)===JSON.stringify(answer);
            scores[arm]={planned:Boolean(plan),outcome,answer,exact};
        }
        console.log(JSON.stringify({reader:row.reader,id:row.id,index:row.index,expected,value,scores}));
    }
}else throw new Error('Usage: node replay.mjs capture <demo tree> | score <frozen JSONL capture>');
