import {createHash} from 'node:crypto';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {exactTitleKey} from '../passage-search/title-index.mjs';
import {verifyPassageIdentity} from '../catalog-read/passage-identity.mjs';
import {rankSemanticEvidence} from '../semantic-evidence-search/index.mjs';
import {proveSemanticPolarity} from '../semantic-polarity/index.mjs';

const intent='answer.public-proposition';
const found='public-proposition-pages', annotated='public-proposition-sentences', verified='verified-public-proposition';
const excerpt='public-proposition-excerpt';
const participants=new Set(['agent','theme','patient','possessor','standard','recipient','location','destination','instrument']);
const tokens=text=>text.normalize('NFKC').toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+/gu)?.join(' ')??'';
const words=(text,term)=>term&&(' '+tokens(text)+' ').includes(' '+tokens(term)+' ');
const validText=(text,length)=>typeof text==='string'&&text.length>0&&text.length<=length;
const persona=new Set(['user','assistant','he','she','it','they','we','i','you','asked']);
const noNames=(wire)=>wire?.type==='semantic-goal.query'&&wire.slots.every(slot=>slot.key==='name');
function read(sop){
    if(!validText(sop,8192))return null;
    const checked=checkSemanticGoal(sop);
    const [root]=checked.wires;
    if(!checked.ok||root?.type!=='semantic-goal.query'||!validText(root.attrs.concept,100)||
        !root.slots.some(slot=>slot.key==='polarity'&&slot.kind==='atom'&&slot.value==='asked')||
        checked.wires.some(wire=>!['semantic-goal.query','semantic-goal.info'].includes(wire.type)||
            wire.slots.some(slot=>slot.key==='source'||participants.has(slot.key)&&typeof slot.value==='string'&&
                persona.has(tokens(slot.value)))))return null;
    const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const named=[], other=[];
    for(const slot of root.slots){
        if(!participants.has(slot.key))continue;
        const wire=byId.get(slot.value?.$ref);
        if(noNames(wire)){
            const value=wire.slots.map(slot=>slot.value).join(' ');
            if(validText(value,180)&&tokens(value)&&!persona.has(tokens(value)))named.push({role:slot.key,value});
        }else if(slot.kind==='string'&&validText(slot.value,180)){
            other.push({role:slot.key,value:slot.value});
        }
    }
    if(!named.length)return null;
    return {named,anchors:[...named,...other],concept:tokens(root.attrs.concept)};
}
const signature=page=>createHash('sha256').update(JSON.stringify([page.id,page.sourceRevision,page.url,page.text])).digest('hex');
const verifiesTitle=(page,subject)=>page.titleMatch==='exact-index'
    ?typeof page.title==='string'&&exactTitleKey(page.title)===exactTitleKey(subject)
    :verifyPassageIdentity(page,subject);
const miss=reason=>result({reason},'The sources did not establish an attributable proposition excerpt.',
    {status:'not-found',epistemic:'summary'});
const inputs=[field('sop','string'),field('text','string'),field('syntax','Strings')];
const observation=concept=>({concept,inputRole:'input',parameters:{payload:'value'},required:true,
    fields:{input:'Record',payload:'Record'}});
const prerequisite=concept=>({concept,as:concept===found?'pages':'assertions',inputRole:'input',valueRole:'payload'});
const tool=(name,description,concept,prerequisites,run,{candidate}={})=>({
    name,description,kind:'read',family:'knowledge',inputFields:inputs,continueOnMiss:true,
    prerequisites:prerequisites.map(prerequisite),observedFacts:[observation(concept),
        ...(candidate?[{...observation(candidate),required:false,provide:false,outcomes:['not-found']}]:[])],
    async run(input,context){
        const output=await run(input,context);
        const effect=output.status==='ok'?concept:output.value.disposition==='supporting-excerpt'?candidate:null;
        return effect?{...output,facts:[{concept:effect,input,payload:output.value}]}:output;
    }
});
function request(input){
    if(!validText(input?.text,900)||!Array.isArray(input.syntax)||input.syntax.length>4||
        !input.syntax.every(row=>validText(row,16_384)))return null;
    const query=read(input.sop);
    return query?.named.every(anchor=>words(input.text,anchor.value))?query:null;
}

export const publicPropositionTools=[
    tool('knowledge.find-proposition-pages','Find public pages whose titles establish an attested named anchor.',found,[],
        async (input,{passageSearch,signal})=>{
            const query=request(input);
            if(!query||typeof passageSearch!=='function')return miss('missing-proposition-source');
            const pages=[];
            const search=passageSearch();
            for(const anchor of query.named.slice(0,2)){
                const exact=await search.findTitle?.(anchor.value,{signal});
                let page;
                if(exact?.status==='ok'&&exact.complete&&exact.matches===1&&exact.passages.length===1){
                    page={...exact.passages[0],titleMatch:'exact-index'};
                }else if(!exact||exact.status==='not-found'&&exact.complete){
                    const retrieved=await search.search(anchor.value,{limit:4,maxBytes:1_000_000,maxShards:16,signal});
                    const matches=retrieved.passages.filter(candidate=>validText(candidate.sourceRevision,220)&&
                        String(candidate.url).startsWith('https://')&&verifyPassageIdentity(candidate,anchor.value));
                    if(matches.length===1)[page]=matches;
                }
                if(!page||!validText(page.sourceRevision,220)||!String(page.url).startsWith('https://')||
                    !verifiesTitle(page,anchor.value)||pages.some(previous=>previous.id===page.id))continue;
                pages.push({...page,subject:anchor.value,version:signature(page)});
            }
            return pages.length?result({pages},'Located bounded public title matches.',{epistemic:'candidate'}):miss('unverified-page-identity');
        }),
    tool('knowledge.prepare-proposition-evidence','Formalize source sentences and rank candidates for the unchanged question.',
        annotated,[found],async (input,{preparePropositionSource,evidence,signal})=>{
            if(!request(input)||typeof preparePropositionSource!=='function')return miss('proposition-source-unavailable');
            const pages=[];
            for(const source of evidence.pages.pages){
                if(signature(source)!==source.version)continue;
                const assertions=await preparePropositionSource(source,{signal});
                if(!assertions?.length)continue;
                const ranked=rankSemanticEvidence({source,assertions,question:{text:input.text,sop:input.sop},limit:6});
                pages.push({source,assertions,ranked});
            }
            return pages.length?result({pages},'Prepared bounded sentence candidates.',{epistemic:'candidate'}):miss('missing-source-readings');
        }),
    tool('knowledge.check-proposition-evidence','Verify literal quote provenance or an exact complete proposition.',
        verified,[found,annotated],async (input,{evidence})=>{
            const query=request(input);
            if(!query)return miss('unverified-proposition');
            const quotes=[], proofs=[], polarities=new Set();
            for(const {source,assertions,ranked} of evidence.assertions.pages){
                if(signature(source)!==source.version||!evidence.pages.pages.some(page=>page.version===source.version&&
                    stableKey(page)===stableKey(source))||!verifiesTitle(source,source.subject))continue;
                const citation=row=>({id:source.id,title:source.title,url:source.url,source:source.source,
                    sourceRevision:source.sourceRevision,version:source.version,
                    ...(source.license&&{license:source.license}),...(source.licenseUrl&&{licenseUrl:source.licenseUrl}),
                    ...(source.contributorsUrl&&{contributorsUrl:source.contributorsUrl}),
                    text:source.text,start:row.start,end:row.end,quote:row.text});
                const proof=proveSemanticPolarity({source,question:{...input,unread:[]},assertions:
                    assertions.map(row=>({...row,sop:row.goals.length===1?row.goals[0]:undefined}))});
                for(const row of proof.evidence)polarities.add(row.negative);
                if(proof.answer&&proof.evidence.length)
                    proofs.push({answer:proof.answer,citations:proof.evidence.map(citation)});
                for(const candidate of ranked.candidates??[]){
                    const sentence=assertions.find(row=>row.start===candidate.start&&row.end===candidate.end);
                    if(!sentence||!validText(sentence.text,480)||source.text.slice(sentence.start,sentence.end)!==sentence.text)continue;
                    const matching=query.anchors.filter(anchor=>tokens(anchor.value)!==tokens(source.subject)&&
                        words(sentence.text,anchor.value));
                    if(!matching.length)continue;
                    const related=sentence.goals.some(sop=>{
                        const checked=checkSemanticGoal(sop);
                        if(!checked.ok||checked.wires[0]?.type==='semantic-goal.query')return false;
                        const substantive=checked.wires.some(wire=>wire.slots.some(slot=>
                            ['concept','property','more','less','most','least'].includes(slot.key)&&typeof slot.value==='string'&&
                            tokens(slot.value)===query.concept));
                        const names=checked.wires.flatMap(wire=>[
                            wire.slots.filter(slot=>slot.key==='name').map(slot=>slot.value).join(' '),
                            ...wire.slots.filter(slot=>slot.kind==='string'&&(participants.has(slot.key)||slot.key==='property'))
                                .map(slot=>slot.value)
                        ]);
                        return substantive&&matching.some(anchor=>names.some(name=>words(name,anchor.value)));
                    });
                    if(related){quotes.push(citation(sentence));break;}
                }
            }
            if(proofs.length&&polarities.size===1){
                const [{answer}]=proofs,citations=proofs.flatMap(proof=>proof.citations);
                return result({answer,citations,disposition:'verified-proposition'},answer==='yes'?'Yes. The cited source supports the proposition.':
                    'No. The cited source explicitly contradicts the proposition.',{epistemic:'observed',evidence:citations});
            }
            const citations=quotes.slice(0,2);
            if(!citations.length)return miss('no-role-related-source-excerpt');
            const text=citations.map(row=>'The article “'+row.title+'” says, “'+row.quote+'”').join(' ');
            return result({citations,disposition:'supporting-excerpt',originalGoalOpen:true},
                text+' This excerpt leaves the full proposition unresolved.',{status:'not-found',epistemic:'candidate',evidence:citations});
        },{candidate:excerpt})
];

function present(response,{catalog}){
    const [root]=parseSop(response.effectiveRequestText??'').wires;
    if(root?.concept!==intent||!['solved','blocked','budget'].includes(response.status))return null;
    const run=response.result;
    const wanted=run.assessments.at(-1)?.objective.trace.find(row=>row.kind==='want'&&row.concept===verified&&row.pattern);
    if(!wanted)return null;
    const terminal=response.status==='solved'&&wanted.state==='supported'&&wanted.support?.length===1&&
        run.history.find(row=>row.active&&row.id===wanted.support[0]);
    if(response.status==='solved'&&(!terminal||!matchRecord(wanted.pattern,terminal.fact,new Map())))return null;
    const accepted=new Set(parseSop(run.traceText).wires.filter(row=>row.kind==='observed').map(row=>row.operation));
    for(const receipt of run.observations.filter(row=>accepted.has(row.operation)).slice().reverse()){
        const call=run.calls.find(row=>row.operation===receipt.operation&&row.tool===receipt.tool);
        if(!call||catalog.tools.find(tool=>tool.name===call.tool)?.kind!=='read')continue;
        const parsed=parseObservation(receipt.text,{tool:receipt.tool,operation:receipt.operation,catalog});
        const observations=parsed.facts.filter(row=>row.concept==='cognition-result'&&row.tool===receipt.tool);
        const [final]=observations;
        if(observations.length!==1||stableKey(call.args.input)!==stableKey(unboxData(final.input))||
            stableKey(wanted.pattern.input)!==stableKey(final.input))continue;
        const value=unboxData(final.value);
        if(stableKey(value?.citations)!==stableKey(unboxData(final.evidence))||!value?.citations?.length)continue;
        if(terminal){
            if(receipt.tool===terminal.source&&final.status==='ok'&&final.complete&&final.epistemic==='observed'&&
                value.disposition==='verified-proposition'&&stableKey(final.value)===stableKey(terminal.fact.payload)&&
                parsed.facts.some(row=>stableKey(row)===stableKey(terminal.fact)))return {observation:{...final,value}};
        }else if(final.status==='not-found'&&final.epistemic==='candidate'&&value.disposition==='supporting-excerpt'&&
            value.originalGoalOpen===true&&parsed.facts.some(row=>row.concept===excerpt&&
                stableKey(row.input)===stableKey(final.input)&&stableKey(row.payload)===stableKey(final.value)))
            return {presentation:final.summary,citations:value.citations,openGoal:true};
    }
    return null;
}

export function createPublicPropositionStrategy(catalogText){
    return {catalogText,tools:publicPropositionTools,present,project(input){
        if(!request(input))return null;
        return {status:'grounded',reference:true,intent,requestText:cognitiveRequest(intent,input),
            evidence:{originalSemanticGoal:input.sop,projection:'public-proposition-evidence'}};
    }};
}
