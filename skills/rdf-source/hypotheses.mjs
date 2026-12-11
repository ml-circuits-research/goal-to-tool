import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';
import {field} from '../../tools/default/reasoning-common.mjs';
import {createRelationHypothesisReader} from '../property-hypotheses/tools.mjs';
import {linkedIdentityRequirement,scopedLinkedIdentity} from './linked-identity.mjs';
import {displayRdfTerm} from './property.mjs';
import {stableKey} from '../../lib/terms.mjs';

const iri=value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/iu.test(value)&&value.length<=240;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const pId=value=>typeof value==='string'&&/^P[1-9][0-9]*$/u.test(value);
const citation=row=>typeof row?.id==='string'&&row.id.length<=240&&typeof row.url==='string'&&row.url.startsWith('https://');
const distinct=rows=>[...new Map(rows.map(row=>[row.id,row])).values()];
const labelPredicate='http://www.w3.org/2000/01/rdf-schema#label';

function sourceRelation(store,profile,predicate,signal){
    const result={predicate};
    const subject={iri:predicate,release:store.release,manifestSha256:store.manifestSha256};
    const {rows=[]}=store.readPredicate(subject,labelPredicate,{components:profile.ontology,limit:8,signal});
    // A capped label list cannot establish an unambiguous display label.
    if(rows.length===8)return result;
    const candidates=rows.filter(row=>row.object[0]==='literal'&&row.qualifiersComplete&&!row.qualifiers.length&&
        citation(row.citation)&&typeof row.object[1]==='string'&&row.object[1].trim()&&row.object[1].length<=240);
    for(const language of profile.languages){
        const matches=candidates.filter(row=>row.object[3]===language);
        if(!matches.length)continue;
        if(new Set(matches.map(row=>row.object[1])).size!==1)return result;
        return {...result,label:matches[0].object[1],labelTerm:matches[0].object,citations:matches.map(row=>row.citation)};
    }
    return result;
}


function decode({text,sha256},manifest){
    if(typeof text!=='string'||text.length>2_000_000||!digest(sha256)||contentHash(text)!==sha256)
        throw Error('Invalid RDF predicate hypothesis pack digest');
    const pack=JSON.parse(text);
    if(pack.version!==1||pack.manifest!==manifest||!digest(pack.directClaimsSha256)||
        !Array.isArray(pack.inventory)||!pack.inventory.length||pack.inventory.length>4096||
        !Array.isArray(pack.mappings)||pack.mappings.length>4096||!Array.isArray(pack.unjoinedMappings))
        throw Error('Invalid RDF predicate hypothesis pack');
    const inventory=new Map();
    for(const row of pack.inventory){
        if(!iri(row.predicate)||typeof row.forward!=='boolean'||typeof row.reverse!=='boolean'||
            !Array.isArray(row.assertedComponents)||row.assertedComponents.some(value=>typeof value!=='string')||
            typeof row.declared!=='boolean'||inventory.has(row.predicate))throw Error('Invalid RDF predicate inventory');
        inventory.set(row.predicate,row);
    }
    const byPredicate=new Map();
    for(const row of pack.mappings){
        if(!inventory.has(row.predicate)||!pId(row.property)||!iri(row.propertyIri)||
            row.propertyIri.split('/').at(-1)!==row.property||!iri(row.claim)||
            !Array.isArray(row.evidence)||row.evidence.length!==3||!row.evidence.every(citation))
            throw Error('Invalid RDF crosswalk witness');
        const mappings=byPredicate.get(row.predicate)??[];
        mappings.push(row);
        byPredicate.set(row.predicate,mappings);
    }
    return {pack,inventory,byPredicate};
}

export function createRdfHypothesisBackend({source,pack:asset,manifest}){
    if(!source?.bridge||!digest(manifest))throw Error('RDF hypotheses require a pinned exact identity link source');
    const {pack,inventory,byPredicate}=decode(asset,manifest);
    const scope='rdf:'+manifest;
    const capabilities=[];
    const relationLabels=new Map();
    for(const [predicate,mappings] of byPredicate){
        const descriptor=inventory.get(predicate);
        const directions=[...(descriptor.forward?['forward']:[]),...(descriptor.reverse?['reverse']:[])];
        if(!directions.length)continue;
        const evidence=distinct(mappings.flatMap(row=>row.evidence));
        const origins=new Map(mappings.map(row=>[stableKey([row.property,row.claim]),row]));
        for(const {property,claim} of origins.values())capabilities.push({predicate,property,claim,directions,evidence});
    }
    const tool=createRelationHypothesisReader({scope,name:source.profile.name+'.probe-hypothesis',
        inputs:[field('linkedSubject','Record')],requires:[linkedIdentityRequirement('entity',manifest)],
        read({demand,hypothesis,inputs,entity,signal}){
            const stop=(reason,detail={})=>({reason,evidence:[],...detail});
            const descriptor=inventory.get(hypothesis.predicate);
            const mappings=byPredicate.get(hypothesis.predicate);
            if(hypothesis.revision!==asset.sha256||!descriptor?.[hypothesis.direction]||
                !mappings?.some(row=>row.claim===hypothesis.claim&&row.propertyIri===hypothesis.property))
                return stop('unconfirmed-mapping');
            let store;
            try{store=source.open();}catch{return stop('source-unavailable');}
            const subject=inputs.linkedSubject;
            if(!scopedLinkedIdentity(subject,entity,store))return stop('identity-not-found');
            const reverse=hypothesis.direction==='reverse';
            const {predicate}=hypothesis;
            if(!relationLabels.has(predicate))relationLabels.set(predicate,sourceRelation(store,source.profile,predicate,signal));
            const relation={...relationLabels.get(predicate),direction:hypothesis.direction};
            const read=reverse?store.readIncoming(subject.iri,predicate,{signal,limit:8}):
                store.readPredicate(subject,predicate,{signal,limit:8});
            const rows=read.rows??[];
            const witnesses=distinct([...(relation.citations??[]),...mappings.flatMap(row=>row.evidence),...subject.citations,
                ...rows.flatMap(row=>[row.citation,...row.qualifiers.map(annotation=>annotation.citation)])]);
            const terms=new Map();
            for(const row of rows){
                const term=reverse?row.subject:row.object;
                const label=displayRdfTerm(term);
                if(!label)continue;
                const key=stableKey(term);
                const prior=terms.get(key);
                const assertion={citation:row.citation,qualifiers:row.qualifiers,qualifiersComplete:row.qualifiersComplete};
                if(prior)prior.assertions.push(assertion);
                else terms.set(key,{id:row.citation.id,label:label.slice(0,240),term,assertions:[assertion]});
            }
            const data={subject:{id:subject.iri.length<=240?subject.iri:subject.citations[0].id,
                label:demand.subject,term:['iri',subject.iri]},
                sourcePredicate:predicate,sourceRelation:relation,sourceScope:store.scopeEvidence,predicateCovered:store.coversPredicate(predicate),
                mappings,evidence:witnesses,values:[...terms.values()]};
            if(!read.complete)return {...data,reason:'cutoff',truncated:true};
            if(!rows.length)return {...data,reason:'scoped-source-miss'};
            if(!terms.size)return {...data,reason:'unconfirmed-mapping',structuredRows:rows};
            return {...data,reason:'related-values'};
        }});
    return {scope,tool,capabilities:()=>({revision:asset.sha256,predicates:capabilities,
        inventory:pack.inventory,unjoinedMappings:pack.unjoinedMappings})};
}
