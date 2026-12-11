export const releaseFormat='wikidata-property-vocabulary-v1';
export const predicates=Object.freeze({
    label:'http://www.w3.org/2000/01/rdf-schema#label',
    alias:'http://www.w3.org/2004/02/skos/core#altLabel',
    description:'http://schema.org/description',
    datatype:'http://wikiba.se/ontology#propertyType',
    equivalent:'http://www.wikidata.org/prop/direct/P1628',
    directClaim:'http://wikiba.se/ontology#directClaim',
});
export const normalize=value=>value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ')??'';
const lexicalWeight={label:6,alias:5,description:1};
const exactWeight={label:40,alias:35,description:10};
const positiveInteger=(value,max)=>Number.isSafeInteger(value)&&value>0&&value<=max;

export function readPropertyVocabulary(db,{expectedRelease}={}){
    const metadata=Object.fromEntries(db.prepare('SELECT key,value FROM meta').all().map(row=>[row.key,JSON.parse(row.value)]));
    if(metadata.format!==releaseFormat||typeof metadata.release!=='string'||expectedRelease&&expectedRelease!==metadata.release)
        throw Error('Unexpected Wikidata vocabulary release');
    const sources=new Map(db.prepare('SELECT id,descriptor FROM sources').all().map(row=>[row.id,JSON.parse(row.descriptor)]));
    const byIri=db.prepare('SELECT id,iri,short FROM properties WHERE iri=? OR short=?');
    const byClaim=db.prepare('SELECT DISTINCT p.id,p.iri,p.short FROM statements s JOIN properties p ON p.id=s.property WHERE s.predicate=? AND s.value=? AND s.kind=\'uri\' ORDER BY p.iri LIMIT ?');
    const byId=db.prepare('SELECT id,iri,short FROM properties WHERE id=?');
    const exact=db.prepare('SELECT id,property,role,term,source,ordinal FROM lexical WHERE key=? ORDER BY role,property LIMIT ?');
    const term=db.prepare('SELECT l.id,t.property,t.role,l.term,l.source,l.ordinal FROM tokens t JOIN lexical l ON l.id=t.lexical WHERE t.token=? AND t.role=? ORDER BY t.property LIMIT ?');
    const details=db.prepare('SELECT predicate,value,kind,language,datatype,source,ordinal FROM statements WHERE property=? AND predicate=? ORDER BY source,ordinal LIMIT ?');
    const outgoing=db.prepare('SELECT predicate,value,kind,language,datatype,source,ordinal FROM statements WHERE property=? AND predicate=? ORDER BY source,ordinal LIMIT ?');
    const incoming=db.prepare("SELECT p.iri,p.short,s.predicate,s.source,s.ordinal FROM statements s JOIN properties p ON p.id=s.property WHERE s.predicate=? AND s.value=? AND s.kind='uri' ORDER BY s.property,s.source,s.ordinal LIMIT ?");
    const rows=db.prepare('SELECT source,ordinal,binding FROM bindings WHERE property=? AND (source,ordinal)>(?,?) ORDER BY source,ordinal LIMIT ?');
    function cite(source,ordinal){
        const descriptor=sources.get(source);
        return {id:descriptor.sha256+':'+ordinal,url:descriptor.url,title:'Wikidata property vocabulary',
            source:descriptor.name,sourceDigest:descriptor.sha256,row:ordinal,release:metadata.release};
    }
    function search(query,{limit=8,maxPerTerm=128,signal}={}){
        signal?.throwIfAborted();
        if(typeof query!=='string'||query.length>240||!positiveInteger(limit,32)||!positiveInteger(maxPerTerm,512))
            throw TypeError('Invalid vocabulary query limits');
        const key=normalize(query);
        if(!key)return {status:'unknown',complete:true,candidates:[]};
        const selector=query.trim();
        const uri=/^https?:\/\//u.test(selector);
        const identifier=/^P[1-9][0-9]*$/iu.test(selector);
        const literal=byIri.all(selector,selector.toUpperCase());
        const claims=uri?byClaim.all(predicates.directClaim,selector,maxPerTerm+1):[];
        if((uri||identifier)&&!literal.length&&!claims.length)return {status:'unknown',complete:true,candidates:[]};
        let complete=claims.length<=maxPerTerm;
        const matches=new Map();
        let exactNames=0;
        for(const item of [...literal,...claims.slice(0,maxPerTerm)])matches.set(item.id,{score:1000,hits:[]});
        if(!literal.length&&!claims.length){
            const add=(item,score,seen)=>{
                if(seen.has(item.property))return;
                seen.add(item.property);
                const pending=matches.get(item.property)??{score:0,hits:[]};
                pending.score+=score;
                pending.hits.push(item);
                matches.set(item.property,pending);
            };
            const exactHits=exact.all(key,maxPerTerm+1);
            exactNames=new Set(exactHits.filter(hit=>hit.role!=='description').map(hit=>hit.property)).size;
            if(exactHits.length>maxPerTerm)complete=false;
            const best=exactHits.slice(0,maxPerTerm).sort((a,b)=>exactWeight[b.role]-exactWeight[a.role]);
            const seenExact=new Set();
            for(const hit of best)add(hit,exactWeight[hit.role],seenExact);
            const tokens=[...new Set(key.split(' '))];
            if(tokens.length>8)complete=false;
            for(const token of tokens.slice(0,8)){
                signal?.throwIfAborted();
                const seen=new Set();
                for(const role of ['label','alias','description']){
                    const hits=term.all(token,role,maxPerTerm+1);
                    if(hits.length>maxPerTerm)complete=false;
                    for(const hit of hits.slice(0,maxPerTerm))add(hit,lexicalWeight[role],seen);
                }
            }
        }
        const order=[...matches].sort(([a,x],[b,y])=>y.score-x.score||a-b);
        const candidates=order.slice(0,limit).map(([id,match])=>{
            const {iri,short}=byId.get(id);
            const notes=Object.fromEntries(Object.entries(predicates).filter(([key])=>key!=='alias').map(([role,predicate])=>{
                const hits=details.all(id,predicate,5);
                return [role,[...new Map(hits.map(row=>[row.value,{value:row.value,kind:row.kind,language:row.language,
                    datatype:row.datatype,citation:cite(row.source,row.ordinal)}])).values()].slice(0,4)];
            }));
            return {iri,id:short,score:match.score,notes,
                matches:[...new Map(match.hits.map(row=>[row.id,{role:row.role,text:row.term,citation:cite(row.source,row.ordinal)}])).values()]};
        });
        return {status:candidates.length?'candidate':'unknown',complete:complete&&order.length<=limit,
            matched:order.length,exactNames,ambiguous:exactNames>1||
                order.length>1&&(exactNames===0||order[0][1].score===order[1][1].score),candidates};
    }
    function read(iri,{limit=32,after=[0,0],signal}={}){
        signal?.throwIfAborted();
        if(typeof iri!=='string'||iri.length>240||!positiveInteger(limit,128)||!Array.isArray(after)||after.length!==2||
            after.some(value=>!Number.isSafeInteger(value)||value<0))throw TypeError('Invalid vocabulary row query');
        const property=byIri.get(iri,iri.toUpperCase());
        if(!property)return {status:'unknown',rows:[],complete:true};
        const hits=rows.all(property.id,...after,limit+1);
        const page=hits.slice(0,limit), complete=hits.length<=limit;
        return {status:'ok',iri:property.iri,complete,rows:page.map(row=>({binding:JSON.parse(row.binding),
            citation:cite(row.source,row.ordinal)})),next:complete?null:[page.at(-1).source,page.at(-1).ordinal]};
    }
    function relations(iri,predicate,{reverse=false,limit=32,signal}={}){
        signal?.throwIfAborted();
        if(typeof iri!=='string'||iri.length>240||typeof predicate!=='string'||!predicate.trim()||
            predicate.length>300||typeof reverse!=='boolean'||!positiveInteger(limit,128))
            throw TypeError('Invalid relation lookup');
        const subject=byIri.get(iri,iri.toUpperCase());
        if(!subject&&!reverse)return {rows:[],complete:true};
        const hits=reverse?incoming.all(predicate,subject?.iri??iri,limit+1):outgoing.all(subject.id,predicate,limit+1);
        return {complete:hits.length<=limit,rows:hits.slice(0,limit).map(row=>({
            subject:reverse?row.iri:subject.iri,predicate:row.predicate,
            object:reverse?{type:'uri',value:subject?.iri??iri}:{
                type:row.kind,value:row.value,...(row.language!==null&&{'xml:lang':row.language}),
                ...(row.datatype!==null&&{datatype:row.datatype}),
            },citation:cite(row.source,row.ordinal),
        }))};
    }
    return Object.freeze({search,read,relations,metadata:Object.freeze(metadata),close:()=>db.close()});
}
