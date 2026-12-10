import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {createTableSource,groundTableQuery,structuredTableTools,tableIntentRouting} from './index.mjs';

if(!process.argv[2]) throw new Error('Usage: node live.mjs <demo with local model assets>');
const allowSelectedSource=process.argv.includes('--selected-source');
const host=pathToFileURL(resolve(process.argv[2])+'/');
const {createNodePipeline}=await import(new URL('scripts/node-pipeline.mjs',host));
const {createLanguage}=await import(new URL('docs/language.mjs',host));
const resources={readers:new Map()};
createNodePipeline({resources});
const table=await createTableSource({
    id:'garden',title:'Garden table',record:'seedling',identity:'plant',
    columns:[{id:'plant',label:'Plant',type:'text'},{id:'shelf',label:'Shelf',type:'integer'}],
    rows:[{id:'fern',cells:{plant:'Fern',shelf:7}},{id:'sage',cells:{plant:'Sage',shelf:3}}]
});
const compiled=installIntentRoles(buildToolCatalog(structuredTableTools),tableIntentRouting());
const cases=[
    ['What is the shelf of Fern according to the garden table?','cell',7],
    ['List the seedlings from the garden table.','list',2],
    ['How many seedlings are in the garden table?','count',2],
    ['What is the shelf of Fern according to the archive table?',null,null],
    ...(allowSelectedSource?[
        ['What is the shelf of Fern?','cell',7],
        ['What is the shelf of Moss?',null,null]
    ]:[])
];
try{
    for(const reader of ['rvss','brainvss']){
        for(const [text,expected,value] of cases){
            const language=await createLanguage(reader,resources);
            try{
                const reading=await language.read(text);
                const plan=!reading.error&&reading.unread.length===0&&reading.goals.length===1
                    ? groundTableQuery(reading.goals[0].sop,{table,allowSelectedSource}):null;
                const response=plan&&await createThinkingSession({
                    definitions:structuredTableTools,compiled,context:{table,allowSelectedSource}
                }).submitText(plan.requestText);
                console.log(JSON.stringify({reader,text,sop:reading.goals.map(goal=>goal.sop),
                    answer:response?.cnlText,calls:response?.result.calls.map(call=>call.handler)}));
                if(!expected) assert.equal(plan,null);
                else{
                    assert.equal(response.status,'solved');
                    const observed=response.observation.value;
                    assert.equal(observed.operation,expected);
                    assert.equal(expected==='count'?observed.count:expected==='list'?observed.rows.length:
                        response.observation.evidence[0].value,value);
                }
            } finally {await language.close();}
        }
    }
} finally {
    await Promise.all([...resources.readers.values()].map(reader=>reader.close()));
}
