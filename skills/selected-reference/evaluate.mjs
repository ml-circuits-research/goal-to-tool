import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,readdir,symlink,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createContextualEvidence} from '../contextual-evidence/index.mjs';
import {createReadingSource,evidenceTools} from '../evidence-qa/index.mjs';
import authored from './heldout.mjs';

const supported=['b35a360','8d0ebc3'];
const host=resolve(process.argv[2]??'../nlu-demo');
const revision=execFileSync('git',['-C',host,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
if (!supported.some(pinned=>revision.startsWith(pinned)) || execFileSync('git',['-C',host,'status','--porcelain','--','docs','scripts/node-pipeline.mjs'],
    {encoding:'utf8'}).trim()) throw Error('Expected the pinned clean released host');
const assets=await readFile(join(host,'docs/build/agent/passage-qa-assets.zip'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
if(sha(assets)!=='b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413')
    throw Error('Unexpected reading asset');
const formText=await readFile(new URL('verb-forms.sop',import.meta.url),'utf8');
const dir=await mkdtemp(join(tmpdir(),'selected-ref-'));
const docs=join(dir,'docs');
const resources={readers:new Map()};
const chains=[
    ['knowledge.search-passages','knowledge.extract-passage-answer','knowledge.verify-passage-answer'],
    ['knowledge.search-passages','knowledge.extract-selected-passage','knowledge.verify-selected-passage'],
    ['knowledge.search-passages','knowledge.extract-selected-passage','knowledge.focus-selected-passage','knowledge.verify-selected-passage'],
];
const replace=(source,needle,replacement)=>{
    if(source.split(needle).length!==2) throw Error('Expected one instrumentation point');
    return source.replace(needle,replacement);
};
const key=text=>String(text??'').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(word=>!['a','an','the'].includes(word)).join(' ')??'';
const answerFrom=(response,source)=>{
    const value=response?.observation?.value, citation=value?.citations?.[0];
    return response?.status==='solved'&&citation?.id===source.id&&citation.text===source.text&&
        Number.isInteger(citation.start)&&Number.isInteger(citation.end)&&citation.start>=0&&citation.end>citation.start&&
        source.text.slice(citation.start,citation.end)===value.answer ? value.answer : '';
};
const specified=process.argv[3];
const input=specified ? JSON.parse(await readFile(specified,'utf8')) : authored;
const partition=Number(process.argv[4]??0), parts=Number(process.argv[5]??1);
if (!Number.isSafeInteger(partition) || !Number.isSafeInteger(parts) ||
    partition<0 || parts<1 || partition>=parts) throw Error('Invalid panel partition');
const panel=input.filter((_,index)=>index%parts===partition);
const events=[];
try {
    await mkdir(docs);
    await mkdir(join(dir,'scripts'));
    for(const name of await readdir(join(host,'docs'))) {
        if(name==='pipeline.mjs')continue;
        await symlink(join(host,'docs',name),join(docs,name));
    }
    let pipeline=await readFile(join(host,'docs/pipeline.mjs'),'utf8');
    const anchors=[
        ['  history = []','  history = [], capture = () => {}'],
        ['      agent.observe({plan, response, turn: turn.order, selectionEligible});',
            '      agent.observe({plan, response, turn: turn.order, selectionEligible});\n      capture({kind:"response",plan,response,selectionEligible});'],
        ['      const {goals, error, syntax, unread} = await language.read(clean);',
            '      const {goals, error, syntax, unread} = await language.read(clean);\n      capture({kind:"reading",clean,goals,error,syntax,unread});']
    ];
    for(const [needle,replacement] of anchors)pipeline=replace(pipeline,needle,replacement);
    // A symlinked agent resolves its own imports at the release URL. Serve
    // both local prefixes inside this test, regardless of realpath resolution.
    const releaseBase=pathToFileURL(join(host,'docs/build')+'/').href;
    globalThis.fetch=async input=>{
        const url=String(input);
        if(!url.startsWith(releaseBase))throw Error('Unexpected external asset '+url);
        try{return new Response(await readFile(new URL(url)));}
        catch(error){if(error.code==='ENOENT')return new Response(null,{status:404});throw error;}
    };
    await writeFile(join(docs,'pipeline.mjs'),pipeline);
    await writeFile(join(dir,'scripts/node-pipeline.mjs'),await readFile(join(host,'scripts/node-pipeline.mjs')));
    const {createNodePipeline}=await import(pathToFileURL(join(dir,'scripts/node-pipeline.mjs')));
    const {openPassageQA}=await import(pathToFileURL(join(host,'docs/build/agent/passage-qa.mjs')));
    resources.passageQA=await openPassageQA({assets});
    for(const row of panel) {
        const readingSource=createReadingSource(), passage=await readingSource.set(row.story);
        const trace=[];
        const session=createNodePipeline({resources,readingText:row.story,capture:event=>trace.push(event)});
        const arms=Object.fromEntries(['receipt','topic'].map(name=>{
            const checker=createContextualEvidence({readingSource,reader:resources.passageQA,
                mode:'witness',questionTopics:name==='topic',formText,chains});
            const verifier=createThinkingSession({definitions:evidenceTools,context:{readingSource,passageQA:async()=>checker}});
            return [name,{checker,verifier}];
        }));
        try {
            for(const [i,item] of row.turns.entries()){
                trace.length=0;
                let visible;
                await session.handleTurn({id:i+1,text:item.text,reader:'brainvss',spell:Boolean(specified)},event=>{
                    if(event.answer)visible=event;
                });
                if(visible?.failed)throw Error(visible.answer);
                const current=trace.findLast(event=>event.kind==='reading');
                const observed=trace.findLast(event=>event.kind==='response');
                const baseline=answerFrom(observed?.response,passage);
                const turn={id:row.id,index:i+1,expected:item.expected,control:item.none===true,baseline,
                    visible:visible?.answer,read:current?.goals?.[0]?.sop};
                for(const [name,{checker,verifier}] of Object.entries(arms)){
                    let output='',grounding;
                    if(!baseline&&current&&!current.error&&current.clean===item.text&&current.goals.length===1){
                        grounding=checker.ground(current.goals[0].sop,{turn:i+1,text:item.text,sourceId:passage.id,
                            syntax:current.syntax,unread:current.unread});
                        if(grounding.status==='grounded'){
                            const response=await verifier.submitText(grounding.requestText);
                            if(checker.validate({turn:i+1,plan:grounding,response}))output=answerFrom(response,passage);
                        }
                    }
                    turn[name]=baseline||output;
                    turn[name+'Reason']=grounding?.reason ?? grounding?.status ?? 'preserved';
                    checker.observe({turn:i+1,response:observed?.response,selectionEligible:observed?.selectionEligible});
                    if(current&&!current.error&&current.clean===item.text&&current.goals.length===1)
                        checker.observeQuestion({turn:i+1,sop:current.goals[0].sop,text:item.text,
                            sourceId:passage.id,syntax:current.syntax,unread:current.unread});
                }
                events.push(turn);
            }
        } finally { await session.close(); }
    }
} finally {
    await resources.passageQA?.close();
    for(const reader of resources.readers.values())await reader.close?.();
    await rm(dir,{force:true,recursive:true});
}
const followups=events.filter(row=>row.index>1);
const responses=Object.fromEntries(['baseline','receipt','topic'].map(field=>[field,{
    exact:followups.filter(row=>row.expected&&key(row.expected)===key(row[field])).length,
    newEmissions:followups.filter(row=>!row.baseline&&row[field]).length,
    wrongControls:followups.filter(row=>row.control&&row[field]).length,
    gains:followups.filter(row=>row.expected&&key(row.expected)!==key(row.baseline)&&key(row.expected)===key(row[field])).length,
}]));
console.log(JSON.stringify({release:revision,followups:followups.length,positive:followups.filter(row=>row.expected).length,
    controls:followups.filter(row=>row.control).length,responses,events},null,2));
