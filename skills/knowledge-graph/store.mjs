import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {format,graphNumber,normalizeAlias} from './format.mjs';

const link=id=>'https://www.wikidata.org/wiki/'+(id.startsWith('P')?'Property:':'')+id;
const aliasInput=value=>typeof value==='string'&&value.length<=240&&value.trim();

export function openGraphStore(path,{expectedGraph,expectedAliases}={}) {
    const db=new DatabaseSync(path instanceof URL?fileURLToPath(path):path,{readOnly:true});
    try {
        const metadata=Object.fromEntries(db.prepare('SELECT key,value FROM metadata').all()
            .map(({key,value})=>[key,JSON.parse(value)]));
        if(metadata.format!==format||!metadata.hashes||!metadata.counts||
            expectedGraph&&metadata.hashes.graph!==expectedGraph||expectedAliases&&metadata.hashes.aliases!==expectedAliases)
            throw Error('Unexpected graph SQLite snapshot');
        Object.freeze(metadata.hashes);
        const lookupAlias=db.prepare('SELECT DISTINCT owner FROM alias WHERE kind=? AND key=? ORDER BY owner LIMIT ?');
        const exactAlias=db.prepare('SELECT 1 AS found,source_row,ordinal,text FROM alias INDEXED BY alias_lookup WHERE kind=? AND key=? AND owner=? ORDER BY source_row,ordinal LIMIT 1');
        const displayAliases=db.prepare("SELECT text FROM alias INDEXED BY alias_display WHERE kind=? AND owner=? AND length(text) BETWEEN 1 AND 160 ORDER BY source_row,ordinal LIMIT 3");
        const bySource=db.prepare('SELECT row,subject,predicate,object FROM edge WHERE subject=? AND predicate=? ORDER BY object,row LIMIT ?');
        const byTarget=db.prepare('SELECT row,subject,predicate,object FROM edge WHERE object=? AND predicate=? ORDER BY subject,row LIMIT ?');
        const idExists={
            Q:db.prepare('SELECT 1 AS found WHERE EXISTS(SELECT 1 FROM alias INDEXED BY alias_display WHERE kind=\'Q\' AND owner=?) OR EXISTS(SELECT 1 FROM edge WHERE subject=?) OR EXISTS(SELECT 1 FROM edge WHERE object=?)'),
            P:db.prepare("SELECT 1 AS found WHERE EXISTS(SELECT 1 FROM alias_owner WHERE kind='P' AND owner=?) OR EXISTS(SELECT 1 FROM edge WHERE predicate=?)")
        };
        const declaredPredicates=db.prepare(`WITH RECURSIVE indexed(predicate) AS (
            SELECT min(predicate) FROM edge
            UNION ALL SELECT (SELECT min(edge.predicate) FROM edge WHERE edge.predicate>indexed.predicate)
            FROM indexed WHERE indexed.predicate IS NOT NULL LIMIT 5002
        ), described(owner) AS (
            SELECT DISTINCT owner FROM alias_owner WHERE kind='P' LIMIT 5001
        ) SELECT predicate FROM indexed WHERE predicate IS NOT NULL
        UNION SELECT owner FROM described ORDER BY predicate LIMIT 5001`);
        let capabilities;
        function propertyCapabilities({signal}={}){
            signal?.throwIfAborted();
            if(!capabilities){
                const rows=declaredPredicates.all();
                if(rows.length>5000)throw RangeError('Graph predicate inventory exceeds source budget');
                capabilities=Object.freeze(rows.map(row=>'P'+row.predicate));
            }
            return capabilities;
        }
        function record(kind,owner) {
            const id=kind+owner;
            const alternatives=[...new Set(displayAliases.all(kind,owner).map(row=>row.text))];
            return {id,aliases:alternatives,url:link(id)};
        }
        function resolve(kind,value,limit,selected) {
            if(selected!==undefined) {
                const id=graphNumber(selected,kind);
                if(id===null)return [];
                const literal=graphNumber(value.trim().toUpperCase(),kind);
                if(literal===null)return exactAlias.get(kind,normalizeAlias(value),id)?.found?[id]:[];
                if(literal!==id)return [];
            }
            const id=graphNumber(value.trim().toUpperCase(),kind);
            if(id!==null) {
                const parameters=kind==='Q'?[id,id,id]:[id,id];
                return idExists[kind].get(...parameters)?.found?[id]:[];
            }
            return lookupAlias.all(kind,normalizeAlias(value),limit).map(row=>row.owner);
        }
        function resolveEntity(entity,{signal}={}) {
            signal?.throwIfAborted();
            if(!aliasInput(entity))return {status:'invalid'};
            const ids=resolve('Q',entity,3);
            signal?.throwIfAborted();
            if(!ids.length)return {status:'not-found'};
            if(ids.length>1)return {status:'ambiguous',candidates:ids.slice(0,2).map(id=>record('Q',id)),truncated:ids.length>2};
            return {status:'ok',...entityEvidence(entity,ids[0])};
        }
        function entityEvidence(entity,id) {
            const item=record('Q',id);
            const alias=exactAlias.get('Q',normalizeAlias(entity),id);
            const observed=alias?{id:'wikidata5m:alias:'+alias.source_row+':'+alias.ordinal,
                alias:alias.text,row:alias.source_row,ordinal:alias.ordinal,sourceRevision:metadata.hashes.aliases}:
                {id:'wikidata5m:entity:'+item.id,sourceRevision:metadata.hashes.graph};
            return {record:item,evidence:{...observed,entity:item.id,title:'Wikidata5M entity index',
                source:'Wikidata5M',url:metadata.publisher,entityUrl:item.url}};
        }
        function inspectEntityAliases(entity,{signal,limit=8}={}) {
            signal?.throwIfAborted();
            if(!aliasInput(entity)||!Number.isSafeInteger(limit)||limit<2||limit>16)return {status:'invalid'};
            const ids=resolve('Q',entity,limit+1);
            const candidates=ids.slice(0,limit).map(id=>{
                signal?.throwIfAborted();
                return entityEvidence(entity,id);
            });
            return {status:'ok',candidates,truncated:ids.length>limit};
        }
        function lookup({entity,attribute,direction='forward',limit=16}={}, {signal,selection}={}) {
            if(selection!==undefined&&(!selection||selection.graph!==metadata.hashes.graph||selection.aliases!==metadata.hashes.aliases))
                return {status:'not-found',reason:'source-snapshot-changed'};
            signal?.throwIfAborted();
            if(!aliasInput(entity)||!aliasInput(attribute)||!['forward','reverse'].includes(direction)||
                !Number.isSafeInteger(limit)||limit<1||limit>64)return {status:'invalid'};
            const entities=resolve('Q',entity,limit+1,selection?.entity);
            const predicates=resolve('P',attribute,limit+1,selection?.relation);
            signal?.throwIfAborted();
            if(!entities.length||!predicates.length)return {status:'not-found',
                reason:!entities.length?'unresolved-entity':'unresolved-relation'};
            if(entities.length>1||predicates.length>1)return {status:'ambiguous',
                entityChoices:entities.slice(0,limit).map(id=>record('Q',id)),
                relationChoices:predicates.slice(0,limit).map(id=>record('P',id)),
                truncated:entities.length>limit||predicates.length>limit,
                graph:metadata.hashes.graph,aliases:metadata.hashes.aliases};
            const [id]=entities,[pid]=predicates;
            const query=direction==='forward'?bySource:byTarget;
            const hits=query.all(id,pid,limit+1);
            signal?.throwIfAborted();
            if(!hits.length)return {status:'not-found',reason:'no-edge-in-snapshot',entity:record('Q',id),
                relation:record('P',pid),direction};
            const values=[], citations=[];
            const preview=hits.slice(0,limit);
            const seen=new Set();
            for(const edge of preview) {
                const target=direction==='forward'?edge.object:edge.subject;
                const citation={id:'wikidata5m:'+edge.row,title:'Wikidata5M raw graph, row '+edge.row,
                    source:'Wikidata5M raw graph',url:metadata.publisher,dataset:metadata.publisher,archiveUrl:metadata.graphUrl,
                    subjectUrl:link('Q'+edge.subject),predicateUrl:link('P'+edge.predicate),objectUrl:link('Q'+edge.object),
                    sourceRevision:metadata.hashes.graph,row:edge.row,subject:'Q'+edge.subject,
                    predicate:'P'+edge.predicate,object:'Q'+edge.object};
                citations.push(citation);
                if(seen.has(target))continue;
                seen.add(target);
                values.push({...record('Q',target),value:'Q'+target,citation});
            }
            const complete=hits.length<=limit;
            return {status:complete?'ok':'partial',complete,entity:record('Q',id),relation:record('P',pid),
                attribute:'P'+pid,schemaSlot:'P'+pid,direction,values,citations};
        }
        return Object.freeze({lookup,resolveEntity,inspectEntityAliases,propertyCapabilities,snapshot:Object.freeze(metadata),close:()=>db.close()});
    } catch(error) {
        db.close();
        throw error;
    }
}
