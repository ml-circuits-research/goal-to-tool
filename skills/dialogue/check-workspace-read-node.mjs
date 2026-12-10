import {readFile,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createWorkspaceReadProjector} from './workspace-read.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {conversationToolDefinitions as definitions} from '../../tools/conversation-tools.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
const [demoPath,output]=process.argv.slice(2);
if(!demoPath||!output)throw Error('Pass the demo checkout and an output JSON path.');
const demo=pathToFileURL(resolve(demoPath)+'/');
const root=new URL('../../',import.meta.url);
const {createWorkspacePipeline}=await import(new URL('scripts/node-pipeline.mjs',demo));
const {createLanguage}=await import(new URL('docs/language.mjs',demo));
const seal=await readFile(new URL('skills/dialogue/workspace-read-controls.sop',root),'utf8');
const cases=parseSop(seal).wires;
const routingText=await readFile(new URL('catalog/default/intent-providers.sop',root),'utf8');
const source=await readFile(new URL('skills/dialogue/workspace-read.sop',root),'utf8');
const project=createWorkspaceReadProjector({source,routingText,definitions});
const compiled=installIntentRoles(buildToolCatalog(definitions),routingText);
const history=[{order:1,status:'solved',text:'I inspected a record.'},{order:2,status:'unmatched',text:'I did not know which record.'}];
const action='@t semantic-goal.task concept="inspect" agent=assistant theme="pump"';
const workspace={facts:[{id:'fact_amber',concept:'stage',identity:'amber-pump',value:{inspected:true},source:'fixture'}],
    tasks:['active','suspended'].map((status,index)=>({id:'task_'+index,status,circuit:action})),
    questions:[{id:'open_one',text:'Which lamp should I check?',status:'open'},
        {id:'closed_two',text:'Which path was selected?',status:'resolved',answer:'north'}]};
const expected={open:['open_one'],resolved:['closed_two'],active:['task_0'],suspended:['task_1']};
function judge(expectedCase,status,value){
 if(status!=='solved')return false;
 if(expectedCase.status)return isDeepStrictEqual(value?.rows?.map(row=>row.id),expected[expectedCase.status]);
 if(expectedCase.goal==='answer.conversation-status-summary')return value?.turns===2&&value?.statusCounts?.solved===1&&value?.statusCounts?.unmatched===1;
 if(expectedCase.goal==='answer.archived-turns')return isDeepStrictEqual(value?.rows?.map(row=>row.turn),[1,2]);
 if(expectedCase.goal==='answer.confirmed-workspace-facts')return isDeepStrictEqual(value?.rows?.map(row=>row.id),['fact_amber']);
 return isDeepStrictEqual(value?.rows?.map(row=>row.id),['task_0','task_1']);
}
const resources={readers:new Map()}, results=[];
globalThis.fetch=async()=>{throw Error('External network blocked');};
try{
 for(const c of cases){
    const host=createWorkspacePipeline({resources,goalToToolRoot:root,workspace,history});
    let baseline={},trace;
    try {
      await host.handleTurn({id:1,text:c.text,reader:'auto',spell:false},event=>{
        if(event.stage===3)try{trace=JSON.parse(event.detail);}catch{}
        if('answer' in event)baseline=event;
      });
    }finally{await host.close();}
    const ended=Array.isArray(trace)?trace.at(-1):trace;
    let reading,primary,tolerant,readerName;
    for(const name of ['rvss','brainvss']){
        const lang=await createLanguage(name,resources);
        try{
            const preview=await lang.preview(c.text);
            reading={goals:preview.goals,syntax:preview.syntax,unread:preview.unread,error:preview.error};
            primary=project(reading,{text:c.text,mode:'strict'});
            tolerant=project(reading,{text:c.text});
            readerName=name;
            await preview.close();
        }finally{await lang.close();}
        if(primary||tolerant)break;
    }
    let next=null;
    if(tolerant){
        const session=createThinkingSession({definitions,compiled,...workspace,historySource:()=>history});
        const initial=session.workspace.view();
        const response=await session.submitText(tolerant.requestText);
        next={intent:tolerant.intent,projection:tolerant.evidence.projection,status:response.status,value:response.observation?.value,
            stateSame:isDeepStrictEqual(initial,session.workspace.view()),answer:response.cnlText,
            pass:tolerant.intent===c.goal&&judge(c,response.status,response.observation?.value)};
    }
    results.push({id:c.id.$ref,text:c.text,goal:c.goal,filter:c.status,baseline:{answer:baseline.answer,status:ended?.status,
        pass:Boolean(c.goal&&judge(c,ended?.status,ended?.observation?.value))},primary:primary?.intent,tolerant:next,reading,readerName});
 }
}finally{await Promise.all([...resources.readers.values()].map(r=>r.close()));}
await writeFile(output,JSON.stringify({fixtureSha256:createHash('sha256').update(seal).digest('hex'),results},null,2)+'\n',{flag:'wx'});
for(const r of results)console.log(r.id,r.baseline.pass,r.tolerant?.pass??null,r.primary??null,r.tolerant?.projection??null,r.text);
