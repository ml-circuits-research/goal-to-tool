import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {loadStudy,pools,formulations,hash,statusFor} from './dataset.mjs';
import {normalize,predicates,projectBindings} from '../../knowledge/wikidata-property/index.mjs';
import {buildToolCatalog,registerToolDefinitions} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {createBeliefState} from '../../lib/state.mjs';
import {planNext} from '../../lib/planner.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';

const effect='verified-metadata-binding';
const applicability='study-candidate-applicability';
const scope='property-identity';
const miss=()=>result({},'The source did not attest the supplied metadata binding.',{status:'not-found',epistemic:'summary'});

export function sourceCheck(store,record,query){
    let after,complete=false;
    const types=new Set(), evidence=[];
    for(let pages=0;pages<4&&!complete;pages++){
        const page=store.read(record.iri,{after,limit:128});
        if(page.status!=='ok')return {status:'unknown'};
        for(const {binding,citation} of page.rows)for(const [property,term] of projectBindings(citation.source,binding)){
            if(property===predicates.datatype&&term.type==='uri')types.add(term.value);
            const lexical=query.form.startsWith('description')?[predicates.description]:[predicates.label,predicates.alias];
            if(lexical.includes(property)&&term.type==='literal'&&normalize(term.value)===query.source.key)evidence.push(citation);
        }
        ({complete,next:after}=page);
    }
    if(!complete)return {status:'unknown'};
    if(query.requestedType&&types.size===1&&!types.has(query.requestedType))return {status:'datatype-conflict'};
    return evidence.length&&(!query.requestedType||types.has(query.requestedType))?{status:'attested',evidence}:{status:'unknown'};
}

function fixture(study,query,candidates,{check=sourceCheck,role=scope,supplied=false}={}){
    const active=[];
    const tools=candidates.map(id=>{
        const candidate=study.records.get(id);
        const option=hash('audit-action/'+query.key+'/'+candidate.iri).slice(0,16);
        if(statusFor(study,query,id)!=='datatype-conflict')active.push({concept:applicability,scope,option});
        return {id,option,name:'study.inspect_'+option,tool:semanticTool({
            name:'study.inspect_'+option,kind:'read',family:'knowledge',
            cost:1,description:'Check one schema candidate against source metadata.',
            inputFields:[],parameterOnly:true,nativeParameters:true,continueOnMiss:true,
            parameters:[field('scope','string')],outputs:[field('certificate','Record')],
            parameterNeeds:[{concept:applicability,parameters:{scope:'scope'},constants:{option}}],
            observedFacts:[{concept:effect,required:true,parameters:{scope:'scope'},outputs:{certificate:'certificate'},
                fields:{scope:'string',certificate:'Record'}},{concept:applicability,mode:'state',
                    provide:false,outcomes:[],keys:['scope','option'],fields:{scope:'string',option:'string'}}],
            async run({scope:asked}){
                const checked=check(study.store,candidate,query);
                if(asked!==scope||checked.status!=='attested')return miss();
                const certificate={bindingRole:scope,sourceDigest:checked.evidence[0].sourceDigest};
                return result({certificate},'One metadata binding was attested.',{epistemic:'observed',
                    evidence:checked.evidence,facts:[{concept:effect,scope,certificate}]});
            }
        })};
    });
    if(!tools.length)return null;
    const definitions=tools.map(row=>row.tool);
    const generated=buildToolCatalog(definitions);
    const catalogText=generated.catalogText+`
@intent goal.intent concept="inspect.bindings" description="Check the source for a scoped metadata binding."
@needed kb.pattern concept="${effect}" scope=?topic
@want goal.want intent=$intent pattern=$needed order=1
`;
    const compiled={...generated,catalogText};
    const registered=registerToolDefinitions(definitions,{compiled});
    const goal={concept:effect,polarity:'positive',scope:role};
    if(supplied)active.push({concept:effect,scope:role,certificate:{bindingRole:role,sourceDigest:'fixture'}});
    return {tools,active,goal,catalogText,registered};
}

export async function auditOne(study,query,candidateIds,options={}){
    const setup=fixture(study,query,candidateIds,options);
    if(!setup)return {proposed:0,eligible:0,verified:0,unknown:0,tie:0,plansComplete:true};
    const {tools,active,goal,catalogText,registered}=setup;
    const state=createBeliefState(registered.catalog,active);
    const limit={maxDepth:6,maxExpansions:512,maxSolutions:32};
    const requestText=`@g semantic-goal.task concept="inspect.bindings" agent=assistant topic="${goal.scope}"`;
    if(options.supplied){
        const reused=await runAgent({catalogText,requestText,domainContextText:serializeNativeFacts(active),
            invoke:registered.invoke,readOnly:true,limits:{maxSteps:2,maxCost:1,planner:limit}});
        assert.equal(reused.status,'solved');
        assert.deepEqual(reused.calls,[]);
        return {supplied:true,solvedWithoutCall:true};
    }
    const rank=planNext({catalog:registered.catalog,state,goal,limits:limit,
        planIntuition:{name:'ties-for-offline-inspection',score:()=>0}});
    if(rank.status!=='planned')return {proposed:tools.length,eligible:0,verified:0,unknown:0,tie:0,plansComplete:rank.complete};
    const traced=rank.intuition.candidates;
    const available=new Set(traced.map(row=>row.first));
    const ordered=tools.filter(row=>available.has(row.name));
    const executed=[];
    for(const candidate of ordered){
        const readOnlyRegistry=Object.assign((request)=>registered.invoke(request),{
            availability:tools.filter(row=>row.name!==candidate.name)
                .map(row=>({tool:row.name,available:false,reason:'Isolated verification of one checked branch'}))
        });
        const response=await runAgent({catalogText,requestText,domainContextText:serializeNativeFacts(active),
            invoke:readOnlyRegistry,readOnly:true,limits:{maxSteps:2,maxCost:1,planner:limit}});
        assert.ok(response.calls.length===1&&response.calls[0].tool===candidate.name,
            'A replay must use exactly its eligible branch: '+response.status);
        const observed=response.facts.some(row=>row.concept===effect&&row.scope===goal.scope);
        assert.equal(observed,response.status==='solved');
        executed.push({id:candidate.id,name:candidate.name,observed});
    }
    const positives=executed.filter(row=>row.observed);
    const features=new Set(traced.map(row=>JSON.stringify(row.features)));
    const lexical=options.metadata??pools(study,query).masked;
    const metadata=new Map(lexical.map(row=>[row.id,JSON.stringify(row.features)]));
    const unknownFeatures=new Set(executed.filter(row=>!row.observed).map(row=>metadata.get(row.id)).filter(Boolean));
    const structurallyMixed=positives.length>0&&positives.length<executed.length;
    const byId=new Map(executed.map(row=>[row.id,row.observed]));
    const measured=options.orderings&&Object.fromEntries(Object.entries(options.orderings).map(([key,ids])=>{
        const verified=ids.filter(id=>byId.has(id)).map(id=>byId.get(id));
        const first=verified.findIndex(Boolean)+1;
        return [key,{top1:Number(first===1),top5:Number(first>0&&first<=5),
            top12:Number(first>0&&first<=12),reciprocalRank:first?1/first:0}];
    }));
    return {proposed:tools.length,eligible:traced.length,verified:positives.length,unknown:executed.length-positives.length,
        tie:Number(traced.length>1&&features.size===1),features:features.size,plansComplete:rank.complete,
        nativeFirst:Number(executed.find(row=>row.name===rank.first.tool.name)?.observed??false),
        lexicalFirst:Number(executed[0]?.observed??false),
        lexical5:Number(executed.slice(0,5).some(row=>row.observed)),
        oracleAll:Number(positives.length>0),mixedStructuralTie:Number(structurallyMixed&&features.size===1),
        positiveUniqueNumeric:Number(structurallyMixed&&positives.some(row=>
            metadata.has(row.id)&&!unknownFeatures.has(metadata.get(row.id)))),...(measured&&{measured})};
}

async function run(path,output){
    const study=loadStudy(path);
    try{
        const cases=[], controls={};
        for(const form of formulations){
            const selected=study.selected.filter(row=>row.split==='heldout'&&row.form===form)
                .sort((a,b)=>hash('native/'+a.key).localeCompare(hash('native/'+b.key))).slice(0,12);
            for(const query of selected){
                const {masked}=pools(study,query);
                const result=await auditOne(study,query,masked.map(row=>row.id));
                cases.push({form,group:query.group,key:query.key,typed:Boolean(query.requestedType),...result});
            }
        }
        const query=study.selected.find(row=>row.split==='heldout'&&row.requestedType&&row.form==='label');
        const real=[query.target.id];
        controls.sourced=await auditOne(study,query,real);
        controls.supplied=await auditOne(study,query,real,{supplied:true});
        controls.missingObservation=await auditOne(study,query,real,{check:()=>({status:'unknown'})});
        controls.literalRoleUnavailable=await auditOne(study,query,real,{role:'event-time'});
        const conflict=[...study.records.values()].find(row=>row.types.size===1&&!row.types.has(query.requestedType));
        controls.closedDatatypeConflict=await auditOne(study,query,[conflict.id]);
        await writeFile(output,JSON.stringify({release:study.store.metadata.release,cases,controls},null,2)+'\n');
        const totals=cases.reduce((summary,row)=>{
            for(const [key,value] of Object.entries(row))if(typeof value==='number')summary[key]=(summary[key]??0)+value;
            return summary;
        },{});
        console.log(JSON.stringify({tasks:cases.length,totals,controls}));
    }finally{study.store.close();}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const [database,output]=process.argv.slice(2);
    if(!database||!output)throw Error('Usage: node audit.mjs PROPERTY_SQLITE OUTPUT_JSON');
    await run(database,output);
}
