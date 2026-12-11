import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop,validateWires} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {readFactualQuery} from '../factual/index.mjs';
import {focusedCatalogRequest,namedCatalogIntent,namedCatalogRequest} from './native-focus.mjs';
import {createAttestedCatalogProjection,createCatalogContext,createFocusedCatalogProjection} from './continuation.mjs';
import {attestedCatalogRequest} from './attested-tools.mjs';
import {catalogName} from './store.mjs';
import {normalizeKey} from '../factual/keys.mjs';

const list=value=>value===undefined?[]:[value].flat();
const binding=(required,optional={})=>({fields:Object.fromEntries([
    ...Object.entries(required).map(([key,type])=>[key,{type,required:true}]),
    ...Object.entries(optional).map(([key,type])=>[key,{type}])
])});
const schemas={
    'catalog-read.profile':binding({name:'string',world:'string',record:'string',title:'string'},{note:'string',subject_kind:'string',reference_noun:'string',narrow:'string'}),
    'catalog-read.attribute':binding({profile:'ref',label:'string',field:'string',alias:'term'},{unit:'string',exclude:'term'}),
    'catalog-read.frame':binding({attribute:'ref',predicate:'string',entity:'string'},
        {tense:'string',asked:'string',container:'string',qualifier:'string',value:'string',
         scope:'string',demand:'string',demand_concept:'string',demand_role:'string'})
};
const rejectedSurface=/\b(?:not|never|and|or|unless|except|without|my|mine|our|used to|after|before|during)\b|n['’]t\b/iu;
const words=value=>normalizeKey(value)?.match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ')??'';
const only=(wire,fields)=>wire&&wire.slots.every(slot=>fields.includes(slot.key));
const marker=token=>/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’. \-]{0,219}$/u.test(token);

function catalogPolicy(source) {
    if(typeof source!=='string'||source.length>16384)throw TypeError('Invalid catalog-read rules');
    const {wires}=parseSop(source);
    if(validateWires(wires,schemas).length)throw TypeError('Malformed catalog-read policy');
    const of=(kind)=>wires.filter(wire=>wire.type==='catalog-read.'+kind);
    const profiles=new Map(of('profile').map(row=>[row.id.$ref,row]));
    const attributes=new Map(of('attribute').map(row=>[row.id.$ref,row]));
    const aliases=new Map();
    for(const attribute of attributes.values()) {
        if(!profiles.has(attribute.profile.$ref)||!/^[a-z_]{1,48}$/u.test(attribute.field))
            throw TypeError('Malformed declared catalog field');
        for(const alias of list(attribute.alias)) {
            const key=normalizeKey(alias), values=aliases.get(key)??[];
            values.push(attribute);
            aliases.set(key,values);
        }
    }
    const frames=of('frame');
    for(const frame of frames) if(!attributes.has(frame.attribute.$ref)||(!frame.asked&&!frame.container&&!frame.scope&&!frame.demand)||
        !['agent','theme','topic','possessor','location'].includes(frame.entity)||
        frame.asked&&!['theme','time','location','quantity','topic'].includes(frame.asked)||
        frame.qualifier&&(!['purpose','manner'].includes(frame.qualifier)||typeof frame.value!=='string')||
        frame.scope&&(!['location'].includes(frame.scope)||frame.scope===frame.entity||frame.scope===frame.asked)||
        frame.demand&&(!['agent','location'].includes(frame.demand)||frame.demand===frame.entity||
            !frame.demand_concept||!['quantity','property'].includes(frame.demand_role)||!frame.value))
        throw TypeError('Invalid declared catalog semantic frame');

    const project=(sop,text,{reference,openRole,native=false}={})=>{
        if(typeof sop!=='string'||sop.length>8192||typeof text!=='string'||text.length>600||
            !text.trim().endsWith('?')||rejectedSurface.test(text)||/[;!?]\s*\S/u.test(text.trim())||
            !/\b(?:what|which|where|when|whose|how many)\b/iu.test(text))return null;
        const checked=checkSemanticGoal(sop), [root]=checked.wires;
        if(!checked.ok||root?.type!=='semantic-goal.query'||checked.wires.length>4)return null;
        const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
        const candidate=[];
        const stated=words(text);
        const contains=value=>Boolean(words(value))&&(' '+stated+' ').includes(' '+words(value)+' ');
        const mentionedEntity=entity=>contains(entity)||reference&&normalizeKey(reference)===normalizeKey(entity);
        const literal=readFactualQuery(sop,{openRole});
        if(literal&&(openRole||mentionedEntity(literal.entity))) {
            const seen=new Set();
            for(const key of [literal.attribute,literal.alternativeAttribute])for(const field of aliases.get(key)??[]) {
                if(seen.has(field.id.$ref)||!contains(key))continue;
                seen.add(field.id.$ref);
                candidate.push({entity:literal.entity,field});
            }
        }
        for(const frame of frames) {
            const used=new Set([root.id]);
            const event=frame.container&&root.attrs.concept===frame.container&&only(root,['concept','property'])?
                byId.get(root.attrs.property?.$ref):frame.container?null:root;
            if(event?.type!=='semantic-goal.query'||event.attrs.concept!==frame.predicate||event.attrs.tense!==frame.tense||
                !only(event,['concept','tense',frame.entity,frame.asked,frame.qualifier,frame.scope,frame.demand]))continue;
            const expected=frame.qualifier?'asked':frame.value??'asked';
            if(frame.asked&&event.attrs[frame.asked]!==expected||
                frame.qualifier&&event.attrs[frame.qualifier]!==frame.value||
                frame.value&&!frame.qualifier&&!frame.demand&&(!contains(frame.value)||!/\b(?:what|which)\b/iu.test(text)))continue;
            used.add(event.id);
            let scope;
            if(frame.scope) {
                scope=event.attrs[frame.scope];
                if(typeof scope!=='string'||!marker(scope)||!contains(scope))continue;
            }
            if(frame.demand) {
                const demand=byId.get(event.attrs[frame.demand]?.$ref);
                if(demand?.type!=='semantic-goal.query'||!only(demand,['concept',frame.demand_role])||
                    demand.attrs.concept!==frame.demand_concept||demand.attrs[frame.demand_role]!==frame.value)continue;
                used.add(demand.id);
            }
            if(openRole&&frame.entity!==openRole)continue;
            const bound=event.attrs[frame.entity];
            const node=byId.get(bound?.$ref);
            let entity, explicitName=false;
            if(node?.type==='semantic-goal.query'&&only(node,['concept','name','animacy','quantity',...(native?['speaker']:[])])) {
                const names=list(node.attrs.name);
                const profile=profiles.get(attributes.get(frame.attribute.$ref).profile.$ref);
                if((node.attrs.speaker!==undefined&&(!names.length||!['assistant','user'].includes(node.attrs.speaker)))||
                    (node.attrs.quantity!==undefined&&(!names.length||node.attrs.quantity!==1))||
                    (node.attrs.animacy!==undefined&&(!names.length||node.attrs.animacy!==profile.subject_kind))) {
                    if(!openRole)continue;
                } else {
                    explicitName=names.length>0;
                    entity=explicitName?names.join(' '):node.attrs.concept;
                    used.add(node.id);
                }
            } else if(typeof bound==='string'&&bound!=='user'&&bound!=='assistant')entity=bound;
            const openOwner=openRole&&node?.type==='semantic-goal.query'&&
                only(node,['quantity','animacy'])&&node.attrs.quantity===1;
            if(openOwner)used.add(node.id);
            if((openRole?!openOwner:!entity||!marker(entity)||!(native&&explicitName||mentionedEntity(entity)))||used.size!==checked.wires.length)continue;
            candidate.push({entity,scope,field:attributes.get(frame.attribute.$ref)});
        }
        const options=new Map(candidate.map(row=>[JSON.stringify([normalizeKey(row.entity),row.scope,row.field.id.$ref]),row]));
        if(options.size!==1)return null;
        const [{entity,field,scope}]=options.values();
        if(list(field.exclude).some(contains))return null;
        return {entity,scope,attribute:field.field,label:field.label,unit:field.unit,profile:profiles.get(field.profile.$ref)};
    };
    return {project,profiles:new Map([...profiles.values()].map(row=>[row.name,row])),attributes:[...attributes.values()]};
}

export const compileCatalogRead=source=>catalogPolicy(source).project;

export function createCatalogFactReader({source,open,referenceGrammar}) {
    const {project,profiles,attributes}=catalogPolicy(source);
    let currentTurn=0;
    const attest=referenceGrammar&&createAttestedCatalogProjection({project,referenceGrammar});
    const context=referenceGrammar ? createCatalogContext({project,referenceGrammar}) : undefined;
    return {
        project,
        context,
        lowerFocused:referenceGrammar&&createFocusedCatalogProjection({project,referenceGrammar,request:focusedCatalogRequest,attributes}),
        lowerAttested(sop,{text,syntax,turn}={}) {
            if(!Number.isSafeInteger(turn)||turn<2)return null;
            const input={sop,text,syntax:Array.isArray(syntax)?syntax.join('\n'):syntax??'',turn};
            const demand=attest?.read(sop,input);
            return demand?{requestText:attestedCatalogRequest(input,demand),evidence:{
                originalSemanticGoal:sop,attestedDemand:{field:demand.field,role:demand.role,turn}
            }}:null;
        },
        bindAttested(input,attestation,field) {
            if(input.turn!==currentTurn)return null;
            const demand=attest?.read(input.sop,input);
            if(!demand||demand.field!==field)return null;
            const proposal=attest.propose(input.sop,{...input,role:demand.role,kind:demand.kind,mentions:[attestation]});
            if(proposal.status!=='proposed')return null;
            const request=project(proposal.sop,input.text,{reference:attestation.name});
            return request&&request.profile.name===demand.profile&&request.attribute===field&&
                catalogName(request.entity)===attestation.lookup?{...request,recovery:{
                    epistemic:'hypothesis',original:proposal.original,proposed:proposal.sop,evidence:proposal.evidence
                }}:null;
        },
        async readAttested(request,{signal}={}) {
            if(!request||request.scope)return null;
            const {entity,attribute,profile}=request;
            const database=await open(profile.name);
            if(!database)return null;
            const read=await database.lookup({entity,attribute},{signal});
            if(read.status==='ambiguous') {
                const question='Which record for “'+entity+'” should I use? Please name the subject with a distinguishing detail.';
                return result({reason:'ambiguous-attested-source',question,
                    citations:read.candidates.map(candidate=>candidate.citation)},question,
                    {status:'invalid',epistemic:'summary'});
            }
            if(read.status!=='ok'||read.values.length!==1)return null;
            const observed=citedCatalogResult(read,{...request,turn:currentTurn});
            return {...observed,value:{...observed.value,recovery:request.recovery}};
        },
        beginTurn(turn) {if(Number.isSafeInteger(turn)&&turn>currentTurn)currentTurn=turn;},
        lower(sop,{text,syntax,native=false}={}) {
            const projected=project(sop,text,{native});
            if(!projected)return null;
            const original=Array.isArray(syntax)?syntax.join('\n'):syntax;
            const input={sop,text,syntax:original??''};
            return native?namedCatalogRequest(input,projected):cognitiveRequest('answer.source-question',input);
        },
        async read(input,{signal,native=false,expected}={}) {
            const bound=input?.catalogBinding && context?.resolve(input);
            if(input?.catalogBinding && !bound)return result({reason:'stale-catalog-reference'},
                    'The previous catalog reference is no longer available.',{status:'invalid',epistemic:'summary'});
            if(bound?.status==='clarify') {
                const question='Does this refer to '+bound.prior.name+'? Please include the name in your question.';
                return result({question,citations:[bound.prior.citation]},question,{status:'invalid',epistemic:'summary'});
            }
            const requested=bound?.projection??project(input?.sop,input?.text,{native});
            if(!requested||native&&(expected?.field!==requested.attribute||expected?.entity!==requested.entity))return null;
            const {attribute,entity,scope,label,unit,profile}=requested;
            const database=await open(profile.name);
            if(!database)return null;
            const read=await database.lookup({entity,attribute,scope,record:bound?.prior.id??input.catalogChoice},{signal});
            if(!read||read.status==='unmatched')return null;
            if(read.status==='not-found') {
                if(!scope)return null;
                const citations=[database.catalogCitation].filter(Boolean);
                return result({reason:'no-qualified-record',citations},
                    profile.title+' has no source record for “'+entity+'” in “'+scope+'”.',
                    {status:'partial',epistemic:'observed',evidence:citations});
            }
            if(read.status==='ambiguous') {
                const choices=read.candidates.map(candidate=>({
                    label:candidate.name+' — '+(candidate.disambiguator||'record')+' ['+candidate.id+']',
                    terms:[candidate.id,candidate.scope,candidate.disambiguator].filter(Boolean),
                    plan:{status:'grounded',reference:true,intent:native?namedCatalogIntent:'answer.source-question',
                        requestText:native?namedCatalogRequest({...input,catalogChoice:candidate.id},requested):
                            cognitiveRequest('answer.source-question',{...input,catalogChoice:candidate.id}),
                        evidence:{originalSemanticGoal:input.sop,record:candidate.id}}
                }));
                const output={question:choices.length?'Which record for “'+entity+'” should I use?':
                    'More than sixteen records share “'+entity+'”. '+(profile.narrow??'Which more specific name should I look up?'),choices,
                    citations:choices.length?read.candidates.map(candidate=>candidate.citation):[database.catalogCitation].filter(Boolean)};
                return result(output,output.question,{status:'invalid',epistemic:'summary'});
            }
            if(read.status==='unreported')return result(read,profile.title+' lists '+read.entity.name+
                ', but its record has no reported '+label+'.',{status:'partial',epistemic:'observed',evidence:read.citations});
            if(read.status!=='ok'||read.values.length!==1)return null;
            return citedCatalogResult(read,{attribute,label,unit,profile,turn:currentTurn},bound&&{id:bound.prior.id,
                source:bound.prior.citation.source,turn:bound.prior.turn,projection:bound.evidence,original:input.sop,bound:bound.sop});
        },
        async readFocused(selector,attribute,{signal,turn}={}) {
            if(!Number.isSafeInteger(turn)||turn!==currentTurn)return null;
            const profile=profiles.get(selector.profile);
            const field=attributes.find(row=>row.profile.$ref===profile?.id.$ref&&row.field===attribute);
            if(!field)return null;
            const database=await open(profile.name);
            const citation=database?.catalogCitation;
            if(citation?.source!==selector.source||citation?.sourceRevision!==selector.revision)return null;
            const read=await database.lookup({entity:selector.name,record:selector.record,attribute},{signal});
            if(read.entity?.id!==selector.record||read.entity.name!==selector.name)return null;
            if(read.status==='unreported')return result(read,profile.title+' lists '+read.entity.name+
                ', but its record has no reported '+field.label+'.',
                {status:'partial',epistemic:'observed',evidence:read.citations});
            if(read.status!=='ok'||read.values.length!==1)return null;
            return citedCatalogResult(read,{attribute,label:field.label,unit:field.unit,profile,turn});
        }
    };
}

function citedCatalogResult(read,{attribute,label,unit,profile,turn},retained) {
    const source=read.citations[0], value=read.values[0].value;
    const identity={source:source.source,revision:source.sourceRevision,record:read.entity.id};
    const selector={...identity,name:read.entity.name,profile:profile.name};
    const summary='Recorded '+label+' of '+read.entity.name+': '+String(value)+(unit?' '+unit:'')+
        '. Source: '+profile.title+'.'+(profile.note?' '+profile.note:'');
    const facts=[{concept:'source-record',...identity,name:read.entity.name,url:source.url},
        {concept:'source-focus',scope:'public-catalog',turn,profile:profile.name,field:attribute,name:catalogName(read.entity.name),selector},
        {concept:'source-field',...identity,field:attribute,selector,turn,summary,citation:source,
            ...(typeof value==='number'?{numericValue:value}:{textValue:String(value)})}];
    return result({...read,catalogProfile:profile.name,...(retained&&{retained})},
        summary,{epistemic:'observed',evidence:read.citations,facts});
}
