import {parseSop} from '../../lib/sop.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';

const sha=/^[a-f0-9]{64}$/u;
const iri=value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/iu.test(value)&&value.length<=2048;
export const linkedIdentity='linked-source-identity';
const linkEvidence='source-identity-links';

export function linkedIdentityRequirement(selector,manifest){
    return {concept:linkedIdentity,parameters:{name:selector,identity:'linkedSubject'},constants:{manifest}};
}

export function scopedLinkedIdentity(identity,selector,source){
    return identity?.selector===selector&&identity.manifestSha256===source.manifestSha256&&
        identity.release===source.release&&iri(identity.iri)&&Array.isArray(identity.citations)&&identity.citations.length>0;
}


/** A pinned external identifier scheme only constructs the lookup term, never an RDF subject. */
export function readIdentityBridge(text){
    const [bridge,...extra]=parseSop(text).wires;
    if(bridge?.type!=='rdf-source.identity-bridge'||extra.length||
        Object.keys(bridge).some(key=>!['id','type','name','source','namespace','id_prefix','predicate'].includes(key))||
        !/^[a-z][a-z0-9.-]+$/u.test(bridge.name)||!/^[a-z][a-z0-9-]+$/u.test(bridge.source)||
        !/^[A-Z]$/u.test(bridge.id_prefix)||!iri(bridge.namespace)||!/[\/#:]$/u.test(bridge.namespace)||!iri(bridge.predicate))
        throw Error('Invalid RDF identity bridge');
    return bridge;
}

export function rdfLinkedIdentityTool(bridge,manifestSha256,open){
    const parameters={name:'name',external:'external'};
    const fields={name:'string',external:'Record',manifest:'string'};
    const constants={manifest:manifestSha256};
    return semanticTool({
        name:bridge.name,kind:'read',family:'knowledge',cost:1,parameterOnly:true,nativeParameters:true,
        continueOnMiss:true,inputFields:[],
        description:'Follow an exact sourced RDF identity link from an independently verified external identifier.',
        parameters:[field('name','string'),field('external','Record')],
        outputs:[field('identity','Record'),field('links','Record')],
        parameterNeeds:[{concept:'public-source-entity',parameters:{name:'name',identity:'external'},constants:{source:bridge.source}}],
        observedFacts:[
            {concept:linkedIdentity,parameters,outputs:{identity:'identity'},constants,fields:{...fields,identity:'Record'}},
            {concept:linkEvidence,parameters,outputs:{links:'links'},constants,fields:{...fields,links:'Record'},
                outcomes:['ok','not-found'],provide:false}
        ],
        run({name,external},{signal}){
            const miss=(reason,data={},facts=[])=>result({reason,...data},'The scoped RDF evidence did not resolve an exact identity link.',
                {status:'not-found',epistemic:'summary',facts,evidence:data.citations??[]});
            let store;
            try{store=open();}catch{return miss('rdf-release-unavailable');}
            const checked=readExternalRdfIdentity(store,bridge,external,{signal});
            if(!checked.links)return miss(checked.reason);
            const matching={name,external,manifest:manifestSha256};
            const {links,citations}=checked;
            const facts=[{concept:linkEvidence,...matching,links}];
            if(!checked.iri)return miss(checked.reason,{links,citations},facts);
            const identity={iri:checked.iri,release:store.release,manifestSha256,selector:name,external,links,citations};
            return result({identity,links},'An exact identity link is recorded in the scoped RDF source.',
                {epistemic:'observed',evidence:citations,facts:[...facts,{concept:linkedIdentity,...matching,identity}]});
        }
    });
}

export function readExternalRdfIdentity(store,bridge,external,{signal}={}){
    if(!bridge||external?.source!==bridge.source||!sha.test(external.graph)||!sha.test(external.aliases)||
        typeof external.id!=='string'||!new RegExp('^'+bridge.id_prefix+'[1-9][0-9]{0,17}$','u').test(external.id))
        return {reason:'invalid-external-identity'};
    const target=bridge.namespace+external.id;
    const observed=store.readIncoming(target,bridge.predicate,{signal});
    const rows=observed.rows;
    const subjects=new Set(rows.filter(row=>row.subject[0]==='iri').map(row=>row.subject[1]));
    const citations=rows.flatMap(row=>[row.citation,...row.qualifiers.map(qualifier=>qualifier.citation)]);
    const links={target,predicate:bridge.predicate,complete:observed.complete,scope:store.scopeEvidence,rows};
    if(!observed.complete||subjects.size!==1||rows.some(row=>row.subject[0]!=='iri'||!row.qualifiersComplete||row.qualifiers.length)){
        const reason=!observed.complete?'rdf-identity-cutoff':!rows.length?'rdf-identity-not-found':
            subjects.size>1?'ambiguous-rdf-identity':'qualified-rdf-identity';
        return {reason,links,citations};
    }
    const [iri]=subjects;
    return {iri,links,citations};
}
