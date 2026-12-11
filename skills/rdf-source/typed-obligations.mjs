import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {isIsoDay} from '../calendar-day/index.mjs';
import {createObligationSource} from '../typed-obligations/source.mjs';
import {openRdfSource} from './store.mjs';

const xsd='http://www.w3.org/2001/XMLSchema#';
const xsdDate=xsd+'date';
const coarseDate=(datatype,lexical)=>datatype===xsd+'gYear'&&/^-?\d{4,}$/u.test(lexical)||
    datatype===xsd+'gYearMonth'&&/^-?\d{4,}-(?:0[1-9]|1[0-2])$/u.test(lexical);
const iri=value=>typeof value==='string'&&value.length<=2048&&/^[a-z][a-z0-9+.-]*:[^\s<>"{}]+$/iu.test(value);
const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const distinct=rows=>new Set(rows).size===rows.length;
const only=(row,...fields)=>Object.keys(row).every(key=>['id','type',...fields].includes(key));
const scope=(predicate,orientation)=>JSON.stringify([predicate,orientation]);
const safeRow=row=>row.qualifiersComplete&&row.qualifiers.length===0;
const citations=rows=>[...new Map(rows.flatMap(row=>[row.citation,...(row.qualifiers??[]).map(annotation=>annotation.citation)])
    .map(citation=>[citation.id,citation])).values()];

function unresolvedReads(release){
    const unknown=[];
    let remainingBytes=32_768,remainingRows=64;
    return {
        add(entity,reasons,rows,upstreamRowsOmitted=false){
            const observations=[];
            let rowsOmitted=upstreamRowsOmitted;
            for(const row of rows){
                const observed={subject:row.subject??['iri',entity],predicate:row.predicate,object:row.object,
                    citation:row.citation,qualifiersComplete:row.qualifiersComplete,qualifiers:row.qualifiers};
                const bytes=Buffer.byteLength(JSON.stringify(observed));
                if(!remainingRows||bytes>remainingBytes){
                    rowsOmitted=true;
                    continue;
                }
                remainingRows--;
                remainingBytes-=bytes;
                observations.push(observed);
            }
            unknown.push({entity,reasons,observations,rowsOmitted});
        },
        observation:()=>unknown.length?{release,unknown}:undefined
    };
}

function dateReasons(read){
    const reasons=new Set(),dates=new Set();
    if(!read.rowsComplete)reasons.add('date-row-limit');
    if(read.rows.some(row=>!row.qualifiersComplete))reasons.add('date-annotation-limit');
    if(read.rowsComplete&&!read.rows.length)reasons.add('no-recorded-date-rows');
    for(const row of read.rows){
        if(row.qualifiers.length)reasons.add('qualified-date');
        const [kind,lexical,datatype,language]=row.object;
        if(kind==='literal'&&coarseDate(datatype,lexical)){
            reasons.add('imprecise-date');
        }else if(kind!=='literal'||datatype!==xsdDate||language||!isIsoDay(lexical)){
            reasons.add('invalid-or-unsupported-day');
        }else {
            dates.add(lexical);
        }
    }
    if(dates.size>1)reasons.add('conflicting-dates');
    return {reasons:[...reasons],dates};
}

export function readRdfObligationProfile(text){
    const [profile,...declarations]=parseSop(text).wires;
    if(profile?.type!=='rdf-obligation.profile'||!only(profile,'name','component','language','limit')||
        typeof profile.name!=='string'||!/^[a-z][a-z0-9.-]{0,120}$/u.test(profile.name)||
        !Number.isInteger(profile.limit)||profile.limit<1||profile.limit>128)
        throw new TypeError('Invalid RDF collection profile');
    const components=list(profile.component),languages=list(profile.language);
    if(!components.length||components.length>32||!distinct(components)||components.some(name=>
        typeof name!=='string'||!/^[-_a-zA-Z0-9]+$/u.test(name))||!languages.length||languages.length>8||
        !distinct(languages)||languages.some(language=>typeof language!=='string'||!/^[a-z0-9-]{0,40}$/u.test(language)))
        throw new TypeError('Invalid RDF collection scope');

    const relations=new Set(),classes=new Set(),dates=new Set();
    for(const row of declarations){
        let accepted=false;
        if(row.type==='rdf-obligation.relation'&&only(row,'predicate','orientation')&&iri(row.predicate)&&
            ['forward','inverse'].includes(row.orientation)){
            const key=scope(row.predicate,row.orientation);
            accepted=!relations.has(key);
            relations.add(key);
        }else if(row.type==='rdf-obligation.class'&&only(row,'iri')&&iri(row.iri)){
            accepted=!classes.has(row.iri);
            classes.add(row.iri);
        }else if(row.type==='rdf-obligation.date'&&only(row,'predicate','datatype','basis')&&iri(row.predicate)&&
            row.datatype===xsdDate&&row.basis==='gregorian-civil-day'){
            accepted=!dates.has(row.predicate);
            dates.add(row.predicate);
        }
        if(!accepted)throw new TypeError('Invalid or duplicate RDF collection declaration');
    }
    if(!relations.size||!classes.size||!dates.size)throw new TypeError('Incomplete RDF collection profile');
    return {name:profile.name,limit:profile.limit,components,languages,relations,classes,dates};
}

/** Owns one complete release handle for the lifetime of the installed providers. */
export function openRdfObligationSource({directory,manifestSha256,profileText}){
    const profile=readRdfObligationProfile(profileText);
    const store=openRdfSource({directory,manifestSha256,requiredComponents:profile.components});
    try{
        if(store.scopeEvidence.included.length!==profile.components.length)
            throw new TypeError('RDF collection profile must declare all release components');
        const source=store.name,revision=store.manifestSha256;
        const identity=iri=>({iri,release:store.release,manifestSha256:revision});
        const tools=createObligationSource({
            name:profile.name,source,revision,
            capabilities:{
                profile:contentHash(JSON.stringify([profile.components,profile.languages,profile.limit,[...profile.relations].sort(),
                    [...profile.classes].sort(),[...profile.dates].sort()])),
                relations:[...profile.relations].map(key=>{
                    const [relation,orientation]=JSON.parse(key);
                    return {relation,orientation};
                }),
                classes:[...profile.classes].map(classKey=>({classKey})),
                dates:[...profile.dates].map(dateField=>({dateField}))
            },
            resolve({label},{signal}){
                const resolved=store.resolveIdentity(label,{languages:profile.languages,signal});
                if(resolved.status==='ambiguous'){
                    const candidates=resolved.candidates.filter(candidate=>iri(candidate.iri));
                    return {status:'ambiguous',candidates:candidates.map(candidate=>candidate.iri),
                        truncated:resolved.truncated||candidates.length!==resolved.candidates.length,
                        evidence:candidates.map(candidate=>candidate.citation),
                        sourceObservation:{candidates:candidates.map(candidate=>({
                            iri:candidate.iri,label:candidate.attestedLabel,row:candidate.citation.id
                        }))}};
                }
                if(resolved.status!=='ok'||!iri(resolved.identity.iri))return null;
                return {status:'ok',anchor:resolved.identity.iri,evidence:[resolved.identity.citation]};
            },
            enumerate({anchor,relation,orientation},{signal}){
                if(!iri(anchor)||!profile.relations.has(scope(relation,orientation)))return null;
                const read=orientation==='inverse'?store.readIncoming(anchor,relation,{limit:profile.limit,signal}):
                    store.readPredicate(identity(anchor),relation,{limit:profile.limit,signal});
                if(!read.rows)return null;
                const emptyAnchorWitness=!read.rows.length&&read.complete&&store.assertedResourceWitness(identity(anchor),{signal});
                if(!read.rows.length&&!emptyAnchorWitness)return null;
                const items=new Set(),unresolved=[];
                let representable=true;
                for(const row of read.rows){
                    const term=orientation==='inverse'?row.subject:row.object;
                    const usableMember=term?.[0]==='iri'&&iri(term[1]);
                    if(usableMember)items.add(term[1]);
                    else representable=false;
                    if(!usableMember||!safeRow(row)){
                        unresolved.push({
                            edge:row.citation.id,subject:row.subject??['iri',anchor],predicate:row.predicate,object:row.object,
                            qualifiersComplete:row.qualifiersComplete,usableMember,
                            qualifiers:row.qualifiers.map(annotation=>({
                                predicate:annotation.predicate,object:annotation.object,row:annotation.citation.id
                            }))
                        });
                    }
                }
                const enumerationComplete=read.rowsComplete&&representable;
                return {items:[...items].sort(),enumerationComplete,
                    scopeVerified:read.complete&&enumerationComplete&&!unresolved.length,
                    evidence:citations(emptyAnchorWitness?[emptyAnchorWitness]:read.rows),
                    sourceObservation:{release:store.scopeEvidence,rowsComplete:read.rowsComplete,
                        ...(emptyAnchorWitness&&{emptyAnchorWitness:emptyAnchorWitness.citation.id}),
                        unresolved}};
            },
            classes({items,classKey},{signal}){
                if(!profile.classes.has(classKey))return null;
                const evidence=[],rows=[],unresolved=unresolvedReads(store.scopeEvidence);
                for(const entity of items){
                    signal?.throwIfAborted();
                    if(!iri(entity))return null;
                    const proof=store.proveType(identity(entity),classKey,{signal,diagnostics:true});
                    if(proof.path){
                        evidence.push(...proof.path);
                        rows.push({entity,membership:'member',evidence:proof.path.at(-1).citation.id});
                    }else{
                        const search=proof.search;
                        const reasons=['type-proof-not-established'];
                        if(search?.directRows===0&&!search.rowLimit)reasons.push('no-recorded-type-rows');
                        if(proof.alternatives.some(path=>path.at(-1).qualifiers.length))reasons.push('qualified-type-path');
                        if(search?.rowLimit)reasons.push('type-row-limit');
                        if(search?.annotationLimit)reasons.push('type-annotation-limit');
                        if(search?.depthLimit||search?.nodeLimit)reasons.push('type-traversal-limit');
                        unresolved.add(entity,reasons,search?.examined??[],search?.rowsOmitted);
                    }
                }
                return {rows,evidence:citations(evidence),sourceObservation:unresolved.observation()};
            },
            dates({items,dateField},{signal}){
                if(!profile.dates.has(dateField))return null;
                const evidence=[],rows=[],unresolved=unresolvedReads(store.scopeEvidence);
                for(const entity of items){
                    signal?.throwIfAborted();
                    if(!iri(entity))return null;
                    const read=store.readPredicate(identity(entity),dateField,{limit:8,signal});
                    const {reasons,dates}=dateReasons(read);
                    if(!read.complete||reasons.length||dates.size!==1){
                        unresolved.add(entity,reasons,read.rows);
                        continue;
                    }
                    rows.push({entity,value:dates.values().next().value,precision:'day',evidence:read.rows[0].citation.id});
                    evidence.push(...read.rows);
                }
                return {rows,evidence:citations(evidence),sourceObservation:unresolved.observation()};
            }
        });
        return {source,revision,tools,close:()=>store.close()};
    }catch(error){
        store.close();
        throw error;
    }
}
