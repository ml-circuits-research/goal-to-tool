import {release,sopSha256} from './release.mjs';

export const normalizeLabel=value=>value.normalize('NFC').trim().toLowerCase();
const source='https://schema.org/';
const bounded=value=>Number.isSafeInteger(value)&&value>=1&&value<=128;
export const queries=Object.freeze({
    metadata:'SELECT key,value FROM metadata',
    term:'SELECT * FROM term WHERE iri=?',
    id:'SELECT * FROM term WHERE identifier=?',
    label:'SELECT t.* FROM alias a JOIN term t ON t.iri=a.iri WHERE a.normalized=? ORDER BY a.iri LIMIT 3',
    forward:'SELECT * FROM relation WHERE subject=? AND predicate=? ORDER BY ordinal LIMIT ?',
    reverse:'SELECT * FROM relation WHERE predicate=? AND target=? ORDER BY subject,ordinal LIMIT ?',
    literal:'SELECT * FROM literal WHERE subject=? AND predicate=? ORDER BY ordinal LIMIT ?',
    literalMatches:'SELECT subject,predicate,lexical,datatype,language FROM literal WHERE predicate=? AND normalized=? ORDER BY subject,ordinal LIMIT ?'
});

export function makeVocabularyReader(driver) {
    const statement=Object.fromEntries(Object.entries(queries).map(([name,sql])=>[name,driver.prepare(sql)]));
    const meta=Object.fromEntries(statement.metadata.all().map(row=>[row.key,row.value]));
    if(meta.format!=='1'||meta.sopSha256!==sopSha256||meta.sourceSha256!==release.sha256||meta.release!==release.version)
        throw Error('Unsupported Schema.org SQLite distribution');
    const prefixes=JSON.parse(meta.context), accounting=Object.freeze(JSON.parse(meta.accounting));
    const citation=row=>({id:row.identifier,url:row.iri,dataset:release.source,release:release.version,
        sha256:release.sha256,license:release.license,credit:release.credit});
    const readEdges=(iri,predicate,max)=>statement.forward.all(iri,predicate,max).map(edge=>({
        id:edge.identifier,iri:edge.target,inSnapshot:Boolean(edge.resolved),wireId:edge.wireId,targetWire:edge.targetWire
    }));
    function termRecord(row) {
        return {id:row.identifier,iri:row.iri,kind:row.kind,inSnapshot:true,label:row.label||null,comment:row.comment||null,
            retired:Boolean(row.retired),section:row.section,
            types:readEdges(row.iri,'@type',129),
            subclassOf:readEdges(row.iri,'rdfs:subClassOf',129),
            subpropertyOf:readEdges(row.iri,'rdfs:subPropertyOf',129),
            domainIncludes:readEdges(row.iri,'schema:domainIncludes',129),
            rangeIncludes:readEdges(row.iri,'schema:rangeIncludes',129),
            supersededBy:readEdges(row.iri,'schema:supersededBy',129),
            record:JSON.parse(row.record),citation:citation(row)};
    }
    function find(term) {
        const kind=term.indexOf(':');
        const prefix=kind>0?term.slice(0,kind):null;
        const iri=!prefix?source+term:Object.hasOwn(prefixes,prefix)?prefixes[prefix]+term.slice(kind+1):term;
        const exact=statement.term.get(iri)??statement.id.get(term);
        return exact?[exact]:statement.label.all(normalizeLabel(term));
    }
    function related(first,{operation,inherited,maxItems,maxVisited,signal}) {
        const queue=[{iri:first.iri}], visited=new Set(), included=new Set(), rows=[];
        let limited=false;
        while(queue.length&&visited.size<maxVisited&&!limited) {
            signal?.throwIfAborted();
            const next=queue.shift();
            if(visited.has(next.iri)) continue;
            visited.add(next.iri);
            const current=statement.term.get(next.iri);
            if(operation==='ancestors'&&next.iri!==first.iri) {
                if(rows.length>=maxItems) { limited=true; break; }
                rows.push(current?{...termRecord(current),via:next.edge}:{...next.edge,kind:'unresolved-reference'});
            }
            if(operation==='properties') for(const edge of statement.reverse.all('schema:domainIncludes',next.iri,maxItems+included.size+1)) {
                if(included.has(edge.subject)) continue;
                if(rows.length>=maxItems) { limited=true; break; }
                const term=statement.term.get(edge.subject);
                if(!term) throw Error('Unresolved indexed property source');
                rows.push({...termRecord(term),matchedDomain:next.iri,inherited:next.iri!==first.iri,
                    via:{predicate:'schema:domainIncludes',wireId:edge.wireId,targetWire:edge.targetWire}});
                included.add(edge.subject);
            }
            if(!limited&&(operation==='ancestors'||inherited)) {
                const type=first.kind==='property'?'rdfs:subPropertyOf':'rdfs:subClassOf';
                for(const edge of readEdges(next.iri,type,maxVisited+1)) if(!visited.has(edge.iri))
                    queue.push({iri:edge.iri,edge});
            }
        }
        const complete=!limited&&!queue.some(entry=>!visited.has(entry.iri));
        return {status:complete?'ok':'partial',complete,rows,visited:visited.size};
    }
    return Object.freeze({
        release,accounting,close:()=>driver.close(),
        read({term,operation='lookup',predicate,lexical,maxItems=64,maxVisited=64,inherited=false,signal}={}) {
            signal?.throwIfAborted();
            if(!['lookup','ancestors','properties','literal','literal-matches'].includes(operation)||!bounded(maxItems)||
                !bounded(maxVisited)||typeof inherited!=='boolean') return {status:'invalid',complete:false};
            if(operation==='literal-matches') {
                if(typeof lexical!=='string'||lexical.length>512||typeof predicate!=='string'||predicate.length>512)
                    return {status:'invalid',complete:false};
                const matches=statement.literalMatches.all(predicate,normalizeLabel(lexical),maxItems+1);
                return {status:matches.length>maxItems?'partial':'ok',complete:matches.length<=maxItems,
                    rows:matches.slice(0,maxItems).map(match=>({...match,citation:citation(statement.term.get(match.subject))}))};
            }
            if(typeof term!=='string'||!term.trim()||term.length>512) return {status:'invalid',complete:false};
            const found=find(term.trim());
            if(!found.length) return {status:'not-found',complete:false};
            if(found.length!==1) return {status:'partial',complete:false,reason:'ambiguous-label',rows:found.map(termRecord)};
            const [first]=found, record=termRecord(first);
            if(operation==='lookup') return {status:'ok',complete:true,term:record,rows:[record]};
            if(operation==='literal') {
                if(typeof predicate!=='string'||predicate.length>512) return {status:'invalid',complete:false};
                const entries=statement.literal.all(first.iri,predicate,maxItems+1);
                const complete=entries.length<=maxItems;
                return {status:complete?'ok':'partial',complete,term:record,
                    rows:entries.slice(0,maxItems).map(entry=>({...entry,citation:record.citation}))};
            }
            if(operation==='properties'&&first.kind!=='class'||
                operation==='ancestors'&&!['class','property'].includes(first.kind)) return {status:'invalid',complete:false};
            return {...related(first,{operation,inherited,maxItems,maxVisited,signal}),term:record};
        }
    });
}
