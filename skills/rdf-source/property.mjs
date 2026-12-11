import {observationChecked} from '../../lib/execution-protocol.mjs';
import {data as boxData,matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {readNamedPropertyDemand} from '../catalog-read/named-property-demand.mjs';
import {propertyEffect,propertyObservation,requiresSemanticEffect,semanticPropertyEffect,verifiedProperty,verifiedSemanticProperty} from '../catalog-read/property-evidence.mjs';
import {bindings,choiceEffects,reportRdfChoices,validateRdfChoice} from './property-choices.mjs';
import {projectRecordedCivilYear} from './measurement.mjs';
import {compileFieldCapabilities} from './field-capabilities.mjs';
import {openPositiveRdfSource,openRdfSource} from './store.mjs';
import {linkedIdentityRequirement,rdfLinkedIdentityTool,readIdentityBridge,scopedLinkedIdentity} from './linked-identity.mjs';

const rdfType='http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const sequence=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const iri=value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/iu.test(value);
const safeText=value=>typeof value==='string'&&value.length<=220&&Boolean(value.trim());
const normalize=value=>safeText(value)?value.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' '):null;
const fieldMatch=(row,keys)=>Object.keys(row).every(key=>['id','type',...keys].includes(key));
const requestFields=['sop','text','syntax'];
const selectorFields=Object.values(bindings);
const frameKey=({relation,anchorRole,answerRole})=>stableKey([normalize(relation),anchorRole,answerRole]);
const sourceValues='sourced-rdf-values';
const sourceEffect={concept:sourceValues,provide:false,outcomes:['partial','ok'],required:true,
    inputRole:'input',parameters:{field:'field',entity:'entity'},outputs:{typedValues:'typedValues'},
    fields:{input:'Record',entity:'string',field:'string',identity:'Record',predicate:'string',
        typedValues:'Records',enumerationComplete:'boolean',scope:'Record?'}};

const miss=reason=>result({reason},'This RDF release did not establish the requested property.',
    {status:'not-found',epistemic:'summary'});

export function resolveRdfField(store,attribute,profile,signal,selection){
    const declared=profile.fields.get(attribute);
    if(declared&&selection!==undefined)return {status:'invalid'};
    if(declared)return {status:'ok',predicate:declared.predicate,language:declared.language,declaration:declared.id.$ref,evidence:[]};
    const aliases=store.resolveIdentity(attribute,{languages:profile.languages,components:profile.ontology,signal});
    const choices=aliases.status==='ok'?[aliases.identity]:aliases.candidates??[];
    const byPredicate=new Map();
    function accept(predicate,choice,citations){
        const prior=byPredicate.get(predicate);
        byPredicate.set(predicate,{iri:predicate,label:prior?.label??choice.attestedLabel?.[1]??attribute,
            attestedLabel:prior?.attestedLabel??choice.attestedLabel,
            citations:prior?.citations??citations});
    }
    const unresolved=[];
    for(const candidate of choices){
        const paths=store.readPredicate(candidate,profile.path,{limit:8,signal,components:profile.ontology});
        if(!paths.complete){unresolved.push(candidate);continue;}
        const unqualified=paths.rows.filter(row=>row.object[0]==='iri'&&row.qualifiersComplete&&!row.qualifiers.length);
        if(unqualified.length!==paths.rows.length){unresolved.push(candidate);continue;}
        for(const row of unqualified)accept(row.object[1],candidate,[candidate.citation,row.citation]);
        if(unqualified.length)continue;
        const types=store.readPredicate(candidate,rdfType,{limit:8,signal,components:profile.ontology});
        if(!types.complete){unresolved.push(candidate);continue;}
        const direct=types.rows.find(row=>row.object[0]==='iri'&&row.object[1]===profile.property_type&&
            row.qualifiersComplete&&!row.qualifiers.length);
        if(direct)accept(candidate.iri,candidate,[candidate.citation,direct.citation]);
        else unresolved.push(candidate);
    }
    // A direct label and an independently attested path to the same IRI are one candidate.
    const uncertain=unresolved.filter(candidate=>!byPredicate.has(candidate.iri));
    const candidates=[...byPredicate.values()];
    const truncated=aliases.truncated===true;
    const ambiguous=candidates.length>1||uncertain.length>0&&choices.length>1||truncated;
    if(selection!==undefined){
        const predicate=ambiguous&&validateRdfChoice(selection,'property',attribute,store,candidates);
        return predicate?{status:'ok',predicate,evidence:byPredicate.get(predicate).citations}:{status:'invalid'};
    }
    if(ambiguous)return {status:'ambiguous',candidates,truncated,
        unresolved:uncertain.map(candidate=>({iri:candidate.iri,attestedLabel:candidate.attestedLabel,citation:candidate.citation}))};
    if(candidates.length!==1)return {status:'not-found'};
    const [property]=candidates;
    return {status:'ok',predicate:property.iri,evidence:property.citations};
}

export function displayRdfTerm(term){
    if(term[0]==='literal')return '“'+term[1].slice(0,160)+(term[1].length>160?'…':'')+'”'+
        (term[3]?' ('+term[3]+')':'');
    if(term[0]==='iri')return term[1];
    return null;
}
function proveScope(store,subject,requested,profile,signal){
    const pending=[],proofs=[];
    for(const obligation of requested.obligations){
        if(obligation.role==='polarity'&&obligation.value==='positive')continue;
        if(obligation.role==='entity-class'&&store.coversPredicate(rdfType)&&
            store.coversPredicate('http://www.w3.org/2000/01/rdf-schema#subClassOf')){
            const type=store.resolveIdentity(obligation.value,{languages:profile.languages,components:profile.ontology,signal});
            const proof=type.status==='ok'&&store.proveType(subject,type.identity.iri,{signal});
            if(proof?.path){
                proofs.push({obligation,type:type.identity.iri,citations:[type.identity.citation,...proof.path.map(row=>row.citation)]});
                continue;
            }
        }
        pending.push(obligation);
    }
    return {requestedRole:requested.requestedRole,pending,proofs};
}
function sourceRead(store,requested,profile,signal,input,linked,frame){
    const relation=frame?{status:'ok',predicate:frame.predicate,declaration:frame.id.$ref,
        evidence:[{id:frame.id.$ref+':'+frame.predicate,url:frame.provenance}]}:
        resolveRdfField(store,requested.rawField,profile,signal,input.rdfPredicate);
    if(relation.status==='ambiguous')return reportRdfChoices({input,requested:requested.rawField,role:'property',store,...relation});
    if(relation.status!=='ok')return miss('rdf-field-'+relation.status);
    const resolved=linked?{status:'ok',identity:linked}:
        store.resolveIdentity(requested.rawEntity,{languages:profile.languages,signal});
    let subjectIdentity;
    if(resolved.status==='ambiguous'){
        const candidates=resolved.candidates.map(row=>({iri:row.iri,label:row.attestedLabel?.[1]??row.label,attestedLabel:row.attestedLabel,citations:[row.citation]}));
        if(input.rdfSubject===undefined){
            return reportRdfChoices({input,requested:requested.rawEntity,role:'subject',store,candidates,truncated:resolved.truncated});
        }
        const selected=validateRdfChoice(input.rdfSubject,'subject',requested.rawEntity,store,candidates);
        subjectIdentity=resolved.candidates.find(row=>row.iri===selected);
    }else if(resolved.status==='ok'&&input.rdfSubject===undefined){
        subjectIdentity=resolved.identity;
    }
    if(!subjectIdentity)return miss('rdf-subject-'+resolved.status);
    const reverse=frame?.direction==='reverse';
    const read=reverse?store.readIncoming(subjectIdentity.iri,relation.predicate,{limit:16,signal}):
        store.readPredicate(subjectIdentity,relation.predicate,{limit:16,signal});
    const rows=(read.rows??[]).map(row=>({...row,term:reverse?row.subject:row.object}))
        .filter(row=>relation.language===undefined||row.term[0]==='literal'&&row.term[3]===relation.language);
    if(!rows.length)return miss('rdf-source-property-'+read.status);
    const typedValues=rows.map(row=>({term:row.term,citation:{...row.citation,recordId:subjectIdentity.iri},
        qualifiers:row.qualifiers,qualifiersComplete:row.qualifiersComplete}));
    const citations=[...typedValues.map(row=>row.citation),...(linked?.citations??[])];
    const distinct=[...new Map(typedValues.map(value=>[JSON.stringify(value.term),value.term])).values()];
    const rendered=distinct.map(displayRdfTerm).filter(value=>value!==null);
    const formatted=new Intl.ListFormat('en').format(rendered.slice(0,4));
    const year=requested.requestedRole==='year'&&distinct.length===1?projectRecordedCivilYear(distinct[0])?.low:undefined;
    const subject=requested.rawEntity;
    const label=requested.rawField;
    const scope=proveScope(store,subjectIdentity,requested,profile,signal);
    const value={values:typedValues,entity:subjectIdentity.iri,field:label,citations,scope,fieldEvidence:relation.evidence,...(year!==undefined&&{year}),
        ...(relation.declaration&&{fieldDeclaration:relation.declaration})};
    const predicateCovered=store.coversPredicate(relation.predicate);
    if(linked)Object.assign(scope,{...store.scopeEvidence,predicateCovered});
    if(frame)Object.assign(scope,{direction:frame.direction,interpretation:requested.interpretation});
    const evidence={identity:subjectIdentity,predicate:relation.predicate,typedValues,
        enumerationComplete:read.complete&&predicateCovered,scope};
    const reasons=[];
    if(scope.pending.length)reasons.push('the requested '+[...new Set(scope.pending.map(row=>row.role.replace('-',' ')))].join(' and ')+' scope was unverified');
    if(requested.requestedRole==='time'&&distinct.some(term=>!projectRecordedCivilYear(term)))
        reasons.push('the source values do not establish a time literal');
    if(['location','agent'].includes(requested.requestedRole)&&distinct.some(term=>term[0]!=='iri'))
        reasons.push('the source values do not establish the requested identity');
    if(requested.requestedRole==='year'&&year===undefined)
        reasons.push('the source values do not establish the requested civil year');
    if(!read.complete&&predicateCovered)reasons.push('the source page was incomplete');
    if(!predicateCovered)reasons.push('the omitted source components may contain additional records for this property');
    if(typedValues.some(row=>!row.qualifiersComplete||row.qualifiers.length))reasons.push('the records carry scope qualifiers');
    if(distinct.length!==1)reasons.push('multiple distinct values are recorded');
    if(rendered.length!==distinct.length)reasons.push('the value needs a structured interpretation');
    if(reasons.length){
        const found=formatted?' The snapshot contains '+formatted+'.':'';
        const summary='The RDF snapshot has some evidence for '+label+
            ' of '+subject+'.'+found+' The requested value stays open because '+reasons.join(' and ')+'.';
        return {value:{...value,reason:reasons.join(', ')},summary,citations,evidence,partial:true};
    }
    const summary=year===undefined?subjectIdentity.release+' records '+label+' for '+subject+' as '+formatted+'.':
        subjectIdentity.release+' records '+year+' CE for the requested year of '+label+' for '+subject+'.';
    const [citation]=citations;
    const selector={record:citation.id,entity:subjectIdentity.iri,name:subject,profile:profile.version,
        source:citation.source,revision:store.manifestSha256,sourceUrl:citation.url,sourceField:relation.predicate};
    return {value,summary,citations,citation,selector,typedValues,evidence};
}

export function readRdfPropertyProfile(profileText){
    const {wires}=parseSop(profileText);
    const [policy,...fieldRows]=wires;
    const requiredComponents=sequence(policy?.component),ontology=sequence(policy?.ontology),languages=sequence(policy?.language);
    if(policy?.type!=='rdf-source.property'||
        !fieldMatch(policy,['name','version','component','ontology','language','path','property_type','field','related_frame'])||
        ![policy.name,policy.version].every(safeText)||!iri(policy.path)||!iri(policy.property_type)||
        !requiredComponents.length||requiredComponents.length>32||new Set(requiredComponents).size!==requiredComponents.length||
        !requiredComponents.every(safeText)||!ontology.length||!ontology.every(name=>requiredComponents.includes(name))||
        !languages.length||languages.length>8||languages.some(lang=>typeof lang!=='string'||lang.length>40||lang!==lang.toLowerCase())||
        fieldRows.length!==sequence(policy.field).length+sequence(policy.related_frame).length)
        throw Error('Invalid RDF property provider profile');
    const fields=new Map(),frames=new Map();
    for(const row of fieldRows){
        if(row.type==='rdf-source.composition-frame'){
            const key=frameKey({relation:row.relation,anchorRole:row.anchor_role,answerRole:row.answer_role});
            if(!fieldMatch(row,['relation','anchor_role','answer_role','predicate','direction','provenance'])||
                !sequence(policy.related_frame).some(ref=>ref.$ref===row.id.$ref)||!normalize(row.relation)||
                !safeText(row.anchor_role)||!safeText(row.answer_role)||row.anchor_role===row.answer_role||
                !iri(row.predicate)||!['forward','reverse'].includes(row.direction)||!/^https:\/\//u.test(row.provenance)||frames.has(key))
                throw Error('Invalid RDF related evidence frame');
            frames.set(key,row);
            continue;
        }
        if(row.type!=='rdf-source.field'||!fieldMatch(row,['alias','predicate','language'])||
            !sequence(policy.field).some(ref=>ref.$ref===row.id.$ref)||!normalize(row.alias)||!iri(row.predicate)||
            row.language!==undefined&&!languages.includes(row.language)||fields.has(normalize(row.alias)))
            throw Error('Invalid RDF property declaration');
        fields.set(normalize(row.alias),row);
    }
    return {...policy,requiredComponents,ontology,languages,fields,frames};
}


/** Install a scoped release through one lazy, closeable provider descriptor. */
export function createRdfPropertySource(profileText,{directory,manifestSha256,identityBridgeText,
    coverage=identityBridgeText===undefined?'complete':'positive-subset'},capabilities){
    if(!['complete','positive-subset'].includes(coverage))throw TypeError('Invalid RDF release coverage');
    const bridge=identityBridgeText===undefined?undefined:readIdentityBridge(identityBridgeText);
    if(coverage==='positive-subset'&&!bridge)throw TypeError('A positive RDF property source requires an exact identity bridge');
    const profile=readRdfPropertyProfile(profileText);
    const policy=profile;
    const {requiredComponents}=profile;
    let constraint;
    if(capabilities!==undefined){
        try{constraint=compileFieldCapabilities(capabilities,{profileText,manifestSha256});}
        catch{constraint={unavailableReason:'The installed RDF field capability sidecar is missing or does not match this release and profile.'};}
    }
    let store,closed=false;
    function open(){
        if(closed)throw Error('The RDF release reader is closed');
        if(!store){
            const createStore=coverage==='positive-subset'?openPositiveRdfSource:openRdfSource;
            const opened=createStore({directory,manifestSha256,requiredComponents});
            if(opened.release!==profile.version){opened.close();throw Error('RDF release does not match its provider profile');}
            store=opened;
        }
        return store;
    }
    const identityTool=bridge&&rdfLinkedIdentityTool(bridge,manifestSha256,open);
    const tool=semanticTool({
        ...constraint,
        name:policy.name,kind:'read',family:'knowledge',cost:2,nativeParameters:true,continueOnMiss:true,
        description:'Read a verified typed property for a uniquely identified record in an installed RDF release.',
        inputFields:[...requestFields.map(key=>field(key,'string')),...selectorFields.map(key=>field(key,'Record',false))],
        parameters:[field('entity','string'),field('field','string'),...(bridge?[field('linkedSubject','Record')]:[])],
        ...(bridge&&{parameterNeeds:[linkedIdentityRequirement('entity',manifestSha256)]}),
        outputs:[field('typedValues','Records')],
        observedFacts:[{...propertyEffect,required:false,outputs:{typedValues:'typedValues'}},{...semanticPropertyEffect,outputs:{typedValues:'typedValues'}},sourceEffect,...choiceEffects,...constraint?.observedFacts??[]],
        run(input,{parameters,signal}){
            if(Object.keys(input).some(key=>!requestFields.includes(key)&&!selectorFields.includes(key)))return miss('rdf-source-scope');
            const projection=readNamedPropertyDemand(input.sop,{allowOpenRelations:true});
            if(!projection||projection.entity!==parameters.entity||projection.attribute!==parameters.field)
                return miss('rdf-property-scope');
            const {demand}=projection;
            const frame=demand&&profile.frames.get(frameKey(demand));
            if(demand&&!frame)return miss('rdf-unconfirmed-relation-mapping');
            if(frame&&input.rdfPredicate!==undefined)return miss('rdf-property-scope');
            const requested=projection.reading??{
                rawEntity:demand.subject,rawField:demand.relation,operation:'open-relation',requestedRole:demand.answerRole,
                interpretation:demand,
                obligations:[...demand.pending,{role:'relation interpretation',value:demand.relation},
                    ...(demand.answerClass?[{role:'requested class',value:demand.answerClass}]:[]),
                    ...(demand.asked==='count'?[{role:'requested count',value:demand.answerRole}]:[])],
            };
            let source;
            try{source=open();}catch{return miss('rdf-release-unavailable');}
            const linked=parameters.linkedSubject;
            if(bridge&&(!scopedLinkedIdentity(linked,parameters.entity,source)||input.rdfSubject!==undefined))
                return miss('rdf-linked-identity-unverified');
            const data=sourceRead(source,requested,profile,signal,input,bridge?linked:undefined,frame);
            if(data.status)return data;
            const scoped={concept:sourceValues,input,entity:parameters.entity,field:parameters.field,...data.evidence};
            if(data.partial)return result(data.value,data.summary,{status:'partial',epistemic:'summary',
                evidence:data.citations,facts:[scoped]});
            return result(data.value,data.summary,{epistemic:'observed',evidence:data.citations,facts:[
                propertyObservation(input,parameters.entity,{...data,field:parameters.field},
                    requiresSemanticEffect(requested)?verifiedSemanticProperty:verifiedProperty),scoped
            ]});
        }
    });
    return {tools:identityTool?[identityTool,tool]:[tool],open,profile,bridge,present(response,{catalog}={}){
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
                [verifiedProperty,verifiedSemanticProperty].includes(row.concept)&&row.pattern);
            if(!root||!matchRecord({...root.pattern,concept:sourceValues},scoped))continue;
            const value=unboxData(observed.value), evidence=unboxData(observed.evidence);
            const values=unboxData(scoped.typedValues), identity=unboxData(scoped.identity);
            const propertyCitations=values.map(row=>row.citation);
            if(bridge&&stableKey(identity)!==stableKey(call.args.linkedSubject))continue;
            const citations=[...propertyCitations,...(bridge?identity?.citations??[]:[])];
            if(identity?.manifestSha256!==manifestSha256||identity.release!==profile.version||
                value?.entity!==identity.iri||stableKey(values)!==stableKey(value.values)||
                !citations.length||stableKey(citations)!==stableKey(value.citations)||
                stableKey(citations)!==stableKey(evidence)||propertyCitations.some(citation=>citation?.recordId!==identity.iri||
                    citation.sourceField!==scoped.predicate||typeof citation.url!=='string'||!citation.url.startsWith('https://')||typeof citation.id!=='string'||!citation.id))continue;
            return {openGoal:true,presentation:observed.summary,citations};
        }
        return null;
    },close(){closed=true;store?.close();}};
}
