import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {observationChecked} from '../../lib/execution-protocol.mjs';
import {data as boxData,matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {readFactualQuery} from '../factual/index.mjs';
import {propertyEffect,propertyObservation} from '../catalog-read/property-evidence.mjs';
import {openRdfSource} from './store.mjs';

const rdfType='http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const sequence=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const iri=value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/iu.test(value);
const safeText=value=>typeof value==='string'&&value.length<=220&&Boolean(value.trim());
const normalize=value=>safeText(value)?value.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' '):null;
const fieldMatch=(row,keys)=>Object.keys(row).every(key=>['id','type',...keys].includes(key));
const requestFields=['sop','text','syntax'];
const sourceValues='sourced-rdf-values';
const sourceEffect={concept:sourceValues,provide:false,outcomes:['partial','ok'],required:true,
    inputRole:'input',parameters:{field:'field',entity:'entity'},outputs:{typedValues:'typedValues'},
    fields:{input:'Record',entity:'string',field:'string',identity:'Record',predicate:'string',
        typedValues:'Records',enumerationComplete:'boolean'}};

const miss=reason=>result({reason},'This RDF release did not establish the requested property.',
    {status:'not-found',epistemic:'summary'});

function readQuery(sop,normalize){
    if(typeof sop!=='string'||sop.length>8192||!checkSemanticGoal(sop).ok)return null;
    const query=readFactualQuery(sop,{normalize});
    if(!query||query.alternativeAttribute||parseSop(sop).wires.some(row=>
        row.animacy!==undefined||row.gender!==undefined||row.inferred!==undefined||row.purpose!==undefined))return null;
    return query;
}

function fieldResolution(store,attribute,profile,signal){
    const declared=profile.fields.get(attribute);
    if(declared)return {status:'ok',predicate:declared.predicate,language:declared.language,declaration:declared.id.$ref,evidence:[]};
    const aliases=store.resolveIdentity(attribute,{languages:profile.languages,components:profile.ontology,signal});
    if(aliases.truncated)return {status:'ambiguous'};
    const choices=aliases.status==='ok'?[aliases.identity]:aliases.candidates??[];
    const byPredicate=new Map();
    function accept(predicate,citations){
        byPredicate.set(predicate,[...byPredicate.get(predicate)??[],...citations]);
    }
    const unresolved=[];
    for(const candidate of choices){
        const paths=store.readPredicate(candidate,profile.path,{limit:8,signal});
        if(!paths.complete)return {status:'ambiguous'};
        const unqualified=paths.rows.filter(row=>row.object[0]==='iri'&&row.qualifiersComplete&&!row.qualifiers.length);
        if(unqualified.length!==paths.rows.length)return {status:'ambiguous'};
        for(const row of unqualified)accept(row.object[1],[candidate.citation,row.citation]);
        if(unqualified.length)continue;
        const types=store.readPredicate(candidate,rdfType,{limit:8,signal});
        if(!types.complete)return {status:'ambiguous'};
        const direct=types.rows.find(row=>row.object[0]==='iri'&&row.object[1]===profile.property_type&&
            row.qualifiersComplete&&!row.qualifiers.length);
        if(direct)accept(candidate.iri,[candidate.citation,direct.citation]);
        else unresolved.push(candidate);
    }
    // A labelled predicate often has no independent rdf:Property typing.
    // Its identical IRI can still be proven by an independently labelled shape path.
    if(unresolved.length&&!unresolved.every(candidate=>byPredicate.has(candidate.iri)))
        return {status:choices.length>1?'ambiguous':'not-found'};
    if(byPredicate.size!==1)return {status:byPredicate.size?'ambiguous':'not-found'};
    const [[predicate,evidence]]=byPredicate;
    return {status:'ok',predicate,evidence};
}

function display(term){
    if(term[0]==='literal')return '“'+term[1].slice(0,160)+(term[1].length>160?'…':'')+'”'+
        (term[3]?' ('+term[3]+')':'');
    if(term[0]==='iri')return term[1];
    return null;
}
function sourceRead(store,requested,profile,signal){
    const relation=fieldResolution(store,requested.attribute,profile,signal);
    if(relation.status!=='ok')return miss('rdf-field-'+relation.status);
    const resolved=store.resolveIdentity(requested.entity,{languages:profile.languages,signal});
    if(resolved.status!=='ok')return miss('rdf-subject-'+resolved.status);
    const read=store.readPredicate(resolved.identity,relation.predicate,{limit:16,signal});
    const rows=read.rows?.filter(row=>relation.language===undefined||
        row.object[0]==='literal'&&row.object[3]===relation.language)??[];
    if(!rows.length)return miss('rdf-source-property-'+read.status);
    const typedValues=rows.map(row=>({term:row.object,citation:{...row.citation,recordId:resolved.identity.iri},
        qualifiers:row.qualifiers,qualifiersComplete:row.qualifiersComplete}));
    const citations=typedValues.map(row=>row.citation);
    const distinct=[...new Map(typedValues.map(value=>[JSON.stringify(value.term),value.term])).values()];
    const rendered=distinct.map(display).filter(value=>value!==null);
    const formatted=new Intl.ListFormat('en').format(rendered.slice(0,4));
    const subject=requested.entity;
    const label=requested.attribute;
    const value={values:typedValues,entity:resolved.identity.iri,field:label,citations,fieldEvidence:relation.evidence,
        ...(relation.declaration&&{fieldDeclaration:relation.declaration})};
    const evidence={identity:resolved.identity,predicate:relation.predicate,typedValues,enumerationComplete:read.complete};
    const reasons=[];
    if(!read.complete)reasons.push('the source page was incomplete');
    if(typedValues.some(row=>!row.qualifiersComplete||row.qualifiers.length))reasons.push('the records carry scope qualifiers');
    if(distinct.length!==1)reasons.push('multiple distinct values are recorded');
    if(rendered.length!==distinct.length)reasons.push('the value needs a structured interpretation');
    if(reasons.length){
        const found=formatted?' The snapshot contains '+formatted+'.':'';
        const summary='The RDF snapshot has some evidence for '+label+
            ' of '+subject+'.'+found+' The requested value stays open because '+reasons.join(' and ')+'.';
        return {value:{...value,reason:reasons.join(', ')},summary,citations,evidence,partial:true};
    }
    const summary=resolved.identity.release+' records '+label+' for '+subject+' as '+formatted+'.';
    const [citation]=citations;
    const selector={record:citation.id,entity:resolved.identity.iri,name:subject,profile:profile.version,
        source:citation.source,revision:store.manifestSha256,sourceUrl:citation.url,sourceField:relation.predicate};
    return {value,summary,citations,citation,selector,typedValues,evidence};
}

/** Install a scoped release through one lazy, closeable provider descriptor. */
export function createRdfPropertySource(profileText,{directory,manifestSha256}){
    const {wires}=parseSop(profileText);
    const [policy,...fieldRows]=wires;
    const requiredComponents=sequence(policy?.component),ontology=sequence(policy?.ontology),languages=sequence(policy?.language);
    if(policy?.type!=='rdf-source.property'||
        !fieldMatch(policy,['name','version','component','ontology','language','path','property_type','field'])||
        ![policy.name,policy.version].every(safeText)||!iri(policy.path)||!iri(policy.property_type)||
        !requiredComponents.length||requiredComponents.length>32||new Set(requiredComponents).size!==requiredComponents.length||
        !requiredComponents.every(safeText)||!ontology.length||!ontology.every(name=>requiredComponents.includes(name))||
        !languages.length||languages.length>8||languages.some(lang=>typeof lang!=='string'||lang.length>40||lang!==lang.toLowerCase())||
        fieldRows.length!==sequence(policy.field).length)
        throw Error('Invalid RDF property provider profile');
    const fields=new Map();
    for(const row of fieldRows){
        if(row.type!=='rdf-source.field'||!fieldMatch(row,['alias','predicate','language'])||
            !sequence(policy.field).some(ref=>ref.$ref===row.id.$ref)||!normalize(row.alias)||!iri(row.predicate)||
            row.language!==undefined&&!languages.includes(row.language)||fields.has(normalize(row.alias)))
            throw Error('Invalid RDF property declaration');
        fields.set(normalize(row.alias),row);
    }
    const profile={...policy,requiredComponents,ontology,languages,fields};
    let store,closed=false;
    function open(){
        if(closed)throw Error('The RDF release reader is closed');
        if(!store){
            const opened=openRdfSource({directory,manifestSha256,requiredComponents});
            if(opened.release!==profile.version){opened.close();throw Error('RDF release does not match its provider profile');}
            store=opened;
        }
        return store;
    }
    const tool=semanticTool({
        name:policy.name,kind:'read',family:'knowledge',cost:2,nativeParameters:true,continueOnMiss:true,
        description:'Read a verified typed property for a uniquely identified record in an installed RDF release.',
        inputFields:requestFields.map(key=>field(key,'string')),
        parameters:[field('entity','string'),field('field','string')],outputs:[field('typedValues','Records')],
        observedFacts:[{...propertyEffect,outputs:{typedValues:'typedValues'}},sourceEffect],
        run(input,{parameters,signal}){
            if(Object.keys(input).some(key=>!requestFields.includes(key)))return miss('rdf-source-scope');
            const planned=readQuery(input.sop), requested=readQuery(input.sop,normalize);
            if(!requested||planned?.entity!==parameters.entity||planned.attribute!==parameters.field)return miss('rdf-property-scope');
            let source;
            try{source=open();}catch{return miss('rdf-release-unavailable');}
            const data=sourceRead(source,requested,profile,signal);
            if(data.status)return data;
            const scoped={concept:sourceValues,input,entity:parameters.entity,field:parameters.field,...data.evidence};
            if(data.partial)return result(data.value,data.summary,{status:'partial',epistemic:'summary',
                evidence:data.citations,facts:[scoped]});
            return result(data.value,data.summary,{epistemic:'observed',evidence:data.citations,facts:[
                propertyObservation(input,parameters.entity,{...data,field:parameters.field}),scoped
            ]});
        }
    });
    return {tools:[tool],present(response,{catalog}={}){
        const run=response?.result;
        if(!catalog||response?.status!==run?.status||!['blocked','budget','tool_stopped'].includes(run?.status)||!Array.isArray(run.calls)||!Array.isArray(run.observations))return null;
        let events;
        try{events=parseSop(run.traceText).wires.filter(row=>row.type==='agent.event'&&row.kind==='observed');}
        catch{return null;}
        const accepted=new Map(events.map(row=>[row.operation,row]));
        if(accepted.size!==events.length)return null;
        if(run.status==='tool_stopped'){
            const last=run.calls.at(-1), stop=accepted.get(last?.operation);
            const ending=catalog.tools.find(item=>item.name===last?.tool);
            const outcome=ending?.outcomes.get(stop?.outcome);
            if(stop?.tool!==last?.tool||!['not-found','partial'].includes(stop?.outcome)||
                !['read','pure'].includes(ending?.kind)||outcome?.applied!=='none'||outcome.action!=='stop')return null;
        }
        const contract=catalog.tools.find(item=>item.name===tool.name);
        if(contract?.kind!=='read')return null;
        for(const call of [...run.calls].reverse()){
            const event=accepted.get(call.operation);
            if(call.recoveryOf||call.tool!==contract.name||event?.tool!==call.tool||event.outcome!=='partial')continue;
            const candidates=run.observations.filter(row=>row.operation===call.operation&&row.tool===call.tool);
            if(candidates.length!==1||run.calls.filter(row=>row.operation===call.operation).length!==1)continue;
            let observed, scoped;
            try{
                const args=Object.fromEntries(Object.entries(call.args).map(([name,value])=>[name,boxData(value)]));
                const {observation}=observationChecked(candidates[0].text,{...call,args,tool:contract},catalog);
                if(observation.outcome!=='partial')continue;
                const receipts=observation.facts.filter(row=>row.concept==='cognition-result');
                const sources=observation.facts.filter(row=>row.concept===sourceValues);
                if(receipts.length!==1||sources.length!==1)continue;
                [observed]=receipts;
                [scoped]=sources;
            }catch{continue;}
            if(observed.epistemic!=='summary'||!run.history?.some(row=>row.active&&row.source===call.tool&&
                stableKey(row.fact)===stableKey(scoped)))continue;
            const root=run.assessments?.at(-1)?.objective?.trace?.find(row=>row.kind==='want'&&row.parent==='task'&&
                row.concept===propertyEffect.concept&&row.pattern);
            if(!root||!matchRecord({...root.pattern,concept:sourceValues},scoped))continue;
            const value=unboxData(observed.value), evidence=unboxData(observed.evidence);
            const values=unboxData(scoped.typedValues), identity=unboxData(scoped.identity);
            const citations=values.map(row=>row.citation);
            if(identity?.manifestSha256!==manifestSha256||identity.release!==profile.version||
                value?.entity!==identity.iri||stableKey(values)!==stableKey(value.values)||
                !citations.length||stableKey(citations)!==stableKey(value.citations)||
                stableKey(citations)!==stableKey(evidence)||citations.some(citation=>citation?.recordId!==identity.iri||
                    citation.sourceField!==scoped.predicate||typeof citation.url!=='string'||!citation.url.startsWith('https://')||typeof citation.id!=='string'||!citation.id))continue;
            return {openGoal:true,presentation:observed.summary,citations};
        }
        return null;
    },close(){closed=true;store?.close();}};
}
