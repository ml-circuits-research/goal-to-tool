import {catalogFactSources} from './sources.mjs';

// Shared exact-name and typed-field lookup against an immutable source distribution.
export const catalogName=value=>value.normalize('NFC').trim().toLowerCase().replace(/[’‘]/gu,"'").replace(/\s+/gu,' ');
export function openCatalogFactStore(db,{source,revision}={}) {
    const raw=Object.fromEntries(db.prepare('SELECT key, value FROM metadata').all().map(row=>[row.key,row.value]));
    if(raw.format!=='1'||raw.source!==source||raw.revision!==revision)throw Error('Unexpected catalog fact source');
    const named=db.prepare('SELECT e.* FROM alias a JOIN entity e ON e.id=a.entity WHERE a.normalized=? ORDER BY e.id LIMIT 17');
    const qualified=raw.scope&&db.prepare('SELECT e.* FROM alias a JOIN qualifier q ON q.entity=a.entity AND q.value=? JOIN entity e ON e.id=a.entity WHERE a.normalized=? ORDER BY e.id LIMIT 17');
    const exact=db.prepare('SELECT e.* FROM alias a JOIN entity e ON e.id=a.entity WHERE a.normalized=? AND e.id=?');
    const exactScope=raw.scope&&db.prepare('SELECT e.* FROM alias a JOIN qualifier q ON q.entity=a.entity AND q.value=? JOIN entity e ON e.id=a.entity WHERE a.normalized=? AND e.id=?');
    const scopeOf=raw.scope?db.prepare('SELECT value FROM qualifier WHERE entity=?'):null;
    const fact=db.prepare('SELECT value FROM assertion WHERE entity=? AND field=?');
    const paths=JSON.parse(raw.paths);
    const origin=JSON.parse(raw.origin);
    const catalogCitation=Object.freeze({id:source,title:origin.title,source:origin.source,
        url:origin.base+paths[0].replace(/\/shards\/[^/]+$/u,'/inventory.sop'),
        sourceRevision:raw.revision,license:origin.license,licenseUrl:origin.licenseUrl});
    const spec=catalogFactSources[source];
    // Format 1 stores homogeneous entity tables. The pinned build verifies every source wire's type.
    const datasetScope=spec?.revision===revision&&paths.length>0&&
        paths.every(path=>path.startsWith('docs/worlds/'+spec.world+'/shards/'))?
        Object.freeze({world:spec.world,type:spec.type,sourceRevision:revision,inventory:spec.inventory,citation:catalogCitation}):null;
    function citation(entity) {
        return {id:entity.id,title:origin.title,source:origin.source,url:origin.base+paths[entity.file]+'#L'+entity.line,
            sourceRevision:raw.revision,license:origin.license,licenseUrl:origin.licenseUrl};
    }
    return Object.freeze({
        accounting:Object.freeze(JSON.parse(raw.accounting)),catalogCitation,close:()=>db.close(),
        lookup({entity,attribute,scope,record}={}, {signal}={}) {
            signal?.throwIfAborted();
            if(typeof entity!=='string'||!entity.trim()||entity.length>220||
                typeof attribute!=='string'||!/^[a-z_]{1,48}$/u.test(attribute))return {status:'unmatched'};
            if(record!==undefined&&(typeof record!=='string'||record.length>80)||scope!==undefined&&
                (!qualified||typeof scope!=='string'||!scope.trim()||scope.length>220))return {status:'unmatched'};
            const name=catalogName(entity);
            const candidates=scope!==undefined ? (record!==undefined?exactScope.all(catalogName(scope),name,record):
                qualified.all(catalogName(scope),name)) : record!==undefined ? exact.all(name,record) : named.all(name);
            if(!candidates.length)return {status:'not-found'};
            if(candidates.length===17)return {status:'ambiguous',candidates:[]};
            if(candidates.length!==1) return {status:'ambiguous',candidates:candidates.map(row=>({
                id:row.id,name:row.name,disambiguator:row.disambiguator,scope:scopeOf?.get?.(row.id)?.value,
                citation:citation(row)
            }))};
            const [item]=candidates, evidence=citation(item);
            const value=fact.get(item.id,attribute);
            return {status:value?'ok':'unreported',entity:{id:item.id,name:item.name,...(datasetScope&&{type:datasetScope.type,world:datasetScope.world})},attribute,
                ...(datasetScope&&{entityScope:datasetScope}),
                ...(value&&{values:[{value:JSON.parse(value.value),...evidence}]}),citations:[evidence]};
        }
    });
}
