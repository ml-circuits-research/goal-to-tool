import {readFileSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {parseSop} from '../../lib/sop.mjs';
import {createRdfDictionary,losslessText} from '../../tools/knowledge-import/rdf-dictionary.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';

const rdfType='http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const subclass='http://www.w3.org/2000/01/rdf-schema#subClassOf';
const iri=(value)=>typeof value==='string'&&value.length<=2048&&/^[a-z][a-z0-9+.-]*:/iu.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const normalize=value=>value.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' ');
const sequence=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const only=(row,...keys)=>Object.keys(row).every(key=>['id','type',...keys].includes(key));
const key=value=>JSON.stringify(value);
const indexLimit=32;

function within(root,path){
    const target=realpathSync(resolve(root,path));
    const sub=relative(root,target);
    if(sub==='..'||sub.startsWith('..'+sep)||isAbsolute(sub))throw Error('RDF component escapes the release directory');
    return target;
}
function citation(source,ordinal,predicate){
    return {id:source.identity+':'+ordinal,recordId:source.identity,source:source.publisher,
        title:source.release,url:source.origin,sourceRevision:source.digest,entry:source.entry,ordinal,
        sourceField:predicate,license:source.license};
}

function openComponent(root,entry){
    const manifest=readFileSync(within(root,entry.directory+'/manifest.sop'),'utf8');
    if(contentHash(manifest)!==entry.manifest_digest)throw Error('RDF component manifest checksum mismatch');
    const [document,inventory,...extra]=parseSop(manifest).wires;
    if(document?.type!=='rdf-import.document'||document.component!==entry.name||
        !hash(document.identity)||!hash(document.digest)||typeof document.release!=='string'||
        !/^(?:https):\/\//u.test(document.origin)||inventory?.type!=='rdf-import.component'||extra.length||
        inventory.document?.$ref!==document.id.$ref||inventory.coverage!=='complete'||
        !hash(inventory.digest)||!hash(inventory.occurrence_digest)||
        !Number.isSafeInteger(inventory.quads)||inventory.quads<0)
        throw Error('RDF component is not a complete verified source');
    const db=new DatabaseSync(within(root,entry.directory+'/knowledge.sqlite'),{readOnly:true});
    try{
        const metadata=Object.fromEntries(db.prepare('SELECT key,value FROM metadata').all().map(row=>[row.key,row.value]));
        const {id,type,...details}=document;
        if(metadata.format!=='2'||metadata.coverage!=='complete'||metadata.occurrences!==String(inventory.quads)||
            metadata.document!==key(details)||metadata.sop_sha256!==inventory.digest||
            metadata.rdf_occurrence_sha256!==inventory.occurrence_digest)
            throw Error('RDF database metadata does not match its sealed SOP manifest');
        const dictionary=createRdfDictionary(db,details);
        const aliases=db.prepare(`SELECT l.subject, MIN(l.ordinal) AS ordinal FROM label l
            JOIN term t ON t.id=l.subject AND t.kind=1
            WHERE l.normalized=? AND l.language=? GROUP BY l.subject ORDER BY l.subject LIMIT ?`);
        const labelOccurrence=db.prepare('SELECT predicate,object FROM occurrence WHERE ordinal=?');
        const outgoing=db.prepare('SELECT ordinal,predicate,object FROM occurrence INDEXED BY occurrence_forward WHERE subject=? AND predicate=? ORDER BY ordinal LIMIT ?');
        const incoming=db.prepare('SELECT ordinal,subject,predicate,object FROM occurrence INDEXED BY occurrence_reverse WHERE object=? AND predicate=? ORDER BY ordinal LIMIT ?');
        const annotations=db.prepare('SELECT ordinal,predicate,object FROM occurrence INDEXED BY occurrence_forward WHERE subject=? LIMIT ?');
        const resourceSubject=db.prepare('SELECT ordinal,predicate,object FROM occurrence INDEXED BY occurrence_forward WHERE subject=? LIMIT 1');
        const resourceObject=db.prepare('SELECT ordinal,predicate,object FROM occurrence INDEXED BY occurrence_reverse WHERE object=? LIMIT 1');
        const spelling=db.prepare('SELECT terms FROM spelling WHERE ordinal=?');
        function scopeRaw(term){
            if(term[0]==='blank')return ['blank',details.identity,term[1]];
            if(term[0]==='quoted')return ['quoted',...term.slice(1).map(scopeRaw)];
            return term;
        }
        function record(row){
            const raw=spelling.get(row.ordinal);
            const restored=raw&&JSON.parse(raw.terms).map(scopeRaw);
            const predicate=(restored?.[1]??dictionary.unpack(row.predicate))[1];
            const object=restored?.[2]??dictionary.unpack(row.object);
            return {predicate,object,citation:citation(details,row.ordinal,predicate)};
        }
        return {name:entry.name,details,close:()=>db.close(),
            aliases(value,language,limit){return aliases.all(losslessText(value),language,limit).map(row=>{
                const term=dictionary.unpack(row.subject);
                const attested=record({...labelOccurrence.get(row.ordinal),ordinal:row.ordinal});
                return {iri:term[1],attestedLabel:attested.object,citation:attested.citation};
            });},
            schemaEdges(predicate,object){
                const keyId=dictionary.find(['iri',predicate]);
                const value=object&&dictionary.find(['iri',object]);
                if(keyId===undefined||object&&value===undefined)return [];
                // Offline enumeration of an explicitly declared ontology component.
                const filter=object?'predicate=? AND object=?':'predicate=?';
                const rows=db.prepare('SELECT ordinal,subject,predicate,object FROM occurrence WHERE '+filter+' ORDER BY ordinal LIMIT 4097')
                    .all(keyId,...(object?[value]:[]));
                if(rows.length>4096)throw Error('Ontology declarations exceed the supported capability pack bound');
                return rows.flatMap(row=>{
                    const subject=dictionary.unpack(row.subject);
                    return subject[0]==='iri'?[{subject:subject[1],...record(row)}]:[];
                });
            },
            *schemaAliases(subjects,languages){
                for(const row of db.prepare('SELECT l.language,o.ordinal,o.subject,o.predicate,o.object FROM label l JOIN occurrence o ON o.ordinal=l.ordinal').iterate()){
                    if(!languages.has(row.language))continue;
                    const subject=dictionary.unpack(row.subject);
                    if(subject[0]==='iri'&&subjects.has(subject[1]))yield {subject:subject[1],...record(row)};
                }
            },
            resourceWitness(value){
                const resource=dictionary.find(['iri',value]);
                if(resource===undefined)return null;
                const row=resourceSubject.get(resource)||resourceObject.get(resource);
                return row?record(row):null;
            },
            incoming(object,predicate,limit){
                const target=dictionary.find(object), property=dictionary.find(['iri',predicate]);
                if(target===undefined||property===undefined)return [];
                return incoming.all(target,property,limit).map(row=>{
                    const raw=spelling.get(row.ordinal);
                    return {...record(row),subject:raw?scopeRaw(JSON.parse(raw.terms)[0]):dictionary.unpack(row.subject)};
                });
            },
            edges(subject,predicate,limit){
                const id=dictionary.find(subject);
                const keyId=predicate&&dictionary.find(['iri',predicate]);
                if(id===undefined||predicate&&keyId===undefined)return [];
                return (predicate?outgoing.all(id,keyId,limit):annotations.all(id,limit)).map(record);
            }};
    }catch(error){db.close();throw error;}
}

/** Open an explicitly installed complete release. No external lookup or downloader. */
export function openRdfSource({directory,manifestSha256,requiredComponents=[]}){
    return openSource({directory,manifestSha256,requiredComponents});
}

/** Open only explicitly listed complete documents under a positive-evidence scope. */
export function openPositiveRdfSource({directory,manifestSha256,requiredComponents}){
    if(!requiredComponents?.length)throw TypeError('The included RDF components must be declared');
    return openSource({directory,manifestSha256,requiredComponents,positive:true});
}

function openSource({directory,manifestSha256,requiredComponents,positive=false}){
    if(!hash(manifestSha256)||!Array.isArray(requiredComponents))throw TypeError('An expected RDF release manifest hash is required');
    const root=realpathSync(directory);
    const text=readFileSync(within(root,positive?'positive-scope.sop':'release.sop'),'utf8');
    if(contentHash(text)!==manifestSha256)throw Error('RDF release manifest checksum mismatch');
    const [release,...wires]=parseSop(text).wires;
    const omissions=wires.filter(row=>row.type==='rdf-source.omission');
    const entries=wires.filter(row=>row.type!=='rdf-source.omission');
    const omittedPredicates=new Set();
    let omittedQuotes=false;
    if(positive){
        const refs=sequence(release?.omission).map(value=>value?.$ref);
        if(!refs.length||refs.length!==omissions.length||new Set(refs).size!==refs.length||
            new Set(omissions.map(row=>row.name)).size!==omissions.length||
            omissions.some(row=>!only(row,'name','census','census_digest')||!refs.includes(row.id?.$ref)||
                !/^[A-Za-z0-9_-]+$/u.test(row.name)||!hash(row.census_digest)||
                !/^[A-Za-z0-9_-]+\.json$/u.test(row.census)||requiredComponents.includes(row.name)))
            throw Error('Invalid RDF omission census declaration');
        for(const row of omissions){
            const censusText=readFileSync(within(root,row.census),'utf8');
            if(contentHash(censusText)!==row.census_digest)throw Error('RDF omission census checksum mismatch');
            const census=JSON.parse(censusText), predicates=Object.entries(census.predicates??{});
            if(census.component!==row.name||!hash(census.archiveSha256)||!hash(census.entrySha256)||
                !Number.isSafeInteger(census.quads)||census.quads<0||
                !Number.isSafeInteger(census.quotedTermOccurrences)||census.quotedTermOccurrences<0||
                predicates.some(([predicate,count])=>!iri(predicate)||!Number.isSafeInteger(count)||count<1)||
                predicates.reduce((sum,[,count])=>sum+count,0)!==census.quads)
                throw Error('Invalid complete RDF omission census');
            omittedQuotes||=census.quotedTermOccurrences>0;
            for(const [predicate] of predicates)omittedPredicates.add(predicate);
        }
    }else if(omissions.length)throw Error('Unexpected omitted RDF component');
    const ids=sequence(release?.component).map(row=>row?.$ref);
    const names=new Set(entries.map(row=>row.name));
    if(release?.type!=='rdf-source.release'||!only(release,'name','version','coverage','component',...(positive?['omission']:[]))||
        release.coverage!==(positive?'positive-subset':'complete')||
        typeof release.name!=='string'||typeof release.version!=='string'||entries.length<1||entries.length>32||
        ids.length!==entries.length||new Set(ids).size!==entries.length||names.size!==entries.length||
        (positive&&names.size!==requiredComponents.length)||requiredComponents.some(name=>!names.has(name))||entries.some(row=>row.type!=='rdf-source.component'||
            !only(row,'name','directory','manifest_digest')||!ids.includes(row.id.$ref)||
            typeof row.name!=='string'||!hash(row.manifest_digest)||typeof row.directory!=='string'||
            !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u.test(row.directory)))
        throw Error('Invalid or incomplete RDF release manifest');
    const parts=[];
    try{
        for(const entry of entries)parts.push(openComponent(root,entry));
        if(parts.some(part=>part.details.release!==release.version))throw Error('RDF components do not belong to one release');
    }catch(error){for(const part of parts)part.close();throw error;}

    const active={release:release.version,manifestSha256};
    function edges(subject,predicate,limit,signal,components){
        const rows=[];
        for(const part of parts){
            if(components&&!components.includes(part.name))continue;
            signal?.throwIfAborted();
            rows.push(...part.edges(subject,predicate,limit+1-rows.length));
            if(rows.length>limit)return {complete:false,rows:rows.slice(0,limit)};
        }
        return {complete:true,rows};
    }
    function identity(value){
        return value?.release===active.release&&value.manifestSha256===active.manifestSha256&&iri(value.iri)?
            value.iri:null;
    }
    function describe(subject,predicate,{complete,rows},limit,signal){
        const rowsComplete=complete;
        complete&&=!omittedQuotes;
        let sound=complete, quoteBudget=limit;
        const cached=new Map();
        const output=rows.map(row=>{
            const owner=row.subject??subject;
            const termKey=key([owner,row.object]);
            let linked=cached.get(termKey);
            if(!linked){
                if(!quoteBudget){sound=false;return {...row,qualifiers:[],qualifiersComplete:false};}
                linked=edges(['quoted',owner,['iri',predicate],row.object],null,quoteBudget,signal);
                cached.set(termKey,linked);
                quoteBudget-=linked.rows.length;
            }
            sound&&=linked.complete;
            return {...row,qualifiers:linked.rows,qualifiersComplete:linked.complete&&!omittedQuotes};
        });
        return {complete:sound,rowsComplete,rows:output};
    }
    function describedEdges(subject,predicate,limit,signal,components){
        return describe(subject,predicate,edges(subject,predicate,limit,signal,components),limit,signal);
    }
    function typeEvidence(subject,requiredClass,neutral,signal,diagnostics=false){
        const pending=[];
        const alternatives=[];
        const visited=new Set();
        const examined=[];
        let rowsOmitted=false, rowLimit=false, annotationLimit=false, depthLimit=false;
        function consider(read,path,owner){
            if(diagnostics){
                rowLimit||=!read.rowsComplete;
                annotationLimit||=read.rows.some(row=>!row.qualifiersComplete);
            }
            for(const row of read.rows){
                if(diagnostics){
                    if(examined.length<16)examined.push({...row,subject:['iri',owner]});
                    else rowsOmitted=true;
                }
                if(row.object[0]!=='iri')continue;
                const next=[...path,row];
                if(row.qualifiersComplete&&row.qualifiers.every(annotation=>neutral.has(annotation.predicate))){
                    pending.push({type:row.object[1],path:next});
                }else if(alternatives.length<indexLimit){
                    alternatives.push(next);
                }
            }
        }
        const direct=describedEdges(['iri',subject],rdfType,indexLimit,signal);
        consider(direct,[],subject);
        while(pending.length&&visited.size<96){
            signal?.throwIfAborted();
            const node=pending.shift();
            if(node.type===requiredClass)return {path:node.path,alternatives};
            if(visited.has(node.type))continue;
            if(node.path.length>=8){depthLimit=true;continue;}
            visited.add(node.type);
            const parents=describedEdges(['iri',node.type],subclass,16,signal);
            consider(parents,node.path,node.type);
        }
        return {path:null,alternatives,...(diagnostics&&{search:{
            directRows:direct.rows.length,examined,rowsOmitted,rowLimit,annotationLimit,
            depthLimit,nodeLimit:pending.length>0
        }})};
    }

    return Object.freeze({
        ...active,
        name:release.name,
        scopeEvidence:Object.freeze({
            coverage:release.coverage,manifestSha256,
            included:Object.freeze(entries.map(row=>row.name)),
            omitted:Object.freeze(omissions.map(row=>row.name))
        }),
        coversPredicate(predicate){return !omittedPredicates.has(predicate);},
        assertedResourceWitness(resolved,{signal}={}){
            const subject=identity(resolved);
            if(!subject)return null;
            for(const part of parts){
                signal?.throwIfAborted();
                const witness=part.resourceWitness(subject);
                if(witness)return witness;
            }
            return null;
        },
        readIncoming(object,predicate,{limit=32,signal}={}){
            if(!iri(object)||!iri(predicate)||!Number.isSafeInteger(limit)||limit<1||limit>128)
                return {status:'invalid',complete:false,rows:[]};
            const target=['iri',object], rows=[];
            for(const part of parts){
                signal?.throwIfAborted();
                rows.push(...part.incoming(target,predicate,limit+1-rows.length));
                if(rows.length>limit)break;
            }
            const described=describe(null,predicate,{complete:rows.length<=limit&&!omittedPredicates.has(predicate),
                rows:rows.slice(0,limit)},limit,signal);
            return {status:!described.complete?'truncated':rows.length?'ok':'not-found',...described};
        },
        close(){for(const part of parts.splice(0))part.close();},
        resolveIdentity(selector,{languages=['en','mul',''],requiredClass,neutralTypeQualifiers=[],components,signal}={}){
            if(positive&&components===undefined||typeof selector!=='string'||selector.length>220||!normalize(selector)||
                !Array.isArray(languages)||!languages.length||languages.length>8||
                languages.some(lang=>typeof lang!=='string'||lang.length>40||lang!==lang.toLowerCase())||
                requiredClass!==undefined&&!iri(requiredClass)||!Array.isArray(neutralTypeQualifiers)||
                neutralTypeQualifiers.length>32||!neutralTypeQualifiers.every(iri)||components!==undefined&&
                (!Array.isArray(components)||!components.length||components.some(name=>!parts.some(part=>part.name===name))))return {status:'invalid'};
            const seen=new Map();
            let truncated=false;
            for(const part of parts.filter(part=>!components||components.includes(part.name)))for(const language of new Set(languages)){
                signal?.throwIfAborted();
                const aliases=part.aliases(normalize(selector),language,indexLimit+1);
                if(aliases.length>indexLimit)truncated=true;
                for(const row of aliases){
                    if(seen.has(row.iri))continue;
                    if(seen.size>=indexLimit){truncated=true;continue;}
                    seen.set(row.iri,{...active,iri:row.iri,label:selector,attestedLabel:row.attestedLabel,citation:row.citation});
                }
            }
            const matches=[...seen.values()];
            if(truncated||matches.length>1)return {status:'ambiguous',truncated,candidates:matches};
            if(!matches.length)return {status:'not-found'};
            const [resolved]=matches;
            const evidence=requiredClass?typeEvidence(resolved.iri,requiredClass,new Set(neutralTypeQualifiers),signal):{path:[],alternatives:[]};
            if(evidence.path===null)return {status:'unverified-type',identity:resolved,typeEvidence:evidence};
            return {status:'ok',identity:resolved,typeCitations:evidence.path.map(row=>row.citation),typeEvidence:evidence};
        },
        proveType(resolved,requiredClass,{signal,neutralTypeQualifiers=[],diagnostics=false}={}){
            const subject=identity(resolved);
            if(!subject||!iri(requiredClass)||omittedPredicates.has(rdfType)||omittedPredicates.has(subclass)||
                !Array.isArray(neutralTypeQualifiers)||neutralTypeQualifiers.length>32||!neutralTypeQualifiers.every(iri))
                return {path:null,alternatives:[]};
            return typeEvidence(subject,requiredClass,new Set(neutralTypeQualifiers),signal,diagnostics);
        },
        componentDocuments(){return parts.map(part=>({...part.details}));},
        /** Return indexed source ontology statements without requiring labels to exist. */
        schemaStatements(predicate,components){
            if(!iri(predicate)||!Array.isArray(components)||!components.length||
                components.some(name=>!parts.some(part=>part.name===name)))throw TypeError('Invalid RDF ontology scope');
            return parts.filter(part=>components.includes(part.name)).flatMap(part=>part.schemaEdges(predicate));
        },
        /** Inspect declared property metadata for an offline capability sidecar. */
        *propertySchemaRows({components,languages,path,propertyType}){
            const ontology=parts.filter(part=>components.includes(part.name));
            const edges=ontology.flatMap(part=>[
                ...part.schemaEdges(path),
                ...part.schemaEdges(rdfType,propertyType)
            ]);
            const owners=new Map();
            function add(iri,edge){
                const list=owners.get(iri)??[];
                list.push(edge);
                owners.set(iri,list);
            }
            for(const edge of edges){
                if(edge.object[0]!=='iri')continue;
                const predicate=edge.predicate===path?edge.object[1]:edge.subject;
                const proof={predicate,citation:edge.citation,shape:edge.subject};
                add(edge.subject,proof);
                if(predicate!==edge.subject)add(predicate,proof);
            }
            const usableLanguages=new Set(languages);
            for(const part of ontology)for(const alias of part.schemaAliases(owners,usableLanguages))
                for(const proof of owners.get(alias.subject))
                    yield {alias,proof};
        },
        readPredicate(resolved,predicate,{limit=32,signal,components}={}){
            const subject=identity(resolved);
            if(!subject||!iri(predicate)||!Number.isSafeInteger(limit)||limit<1||limit>128||components!==undefined&&
                (!Array.isArray(components)||!components.length||components.some(name=>!parts.some(part=>part.name===name))))return {status:'invalid'};
            const read=describedEdges(['iri',subject],predicate,limit,signal,components);
            const complete=read.complete&&!omittedPredicates.has(predicate);
            return {status:!complete?'truncated':read.rows.length?'ok':'not-found',complete,rowsComplete:read.rowsComplete&&!omittedPredicates.has(predicate),rows:read.rows};
        }
    });
}
