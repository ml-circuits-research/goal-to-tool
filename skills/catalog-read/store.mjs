// Shared exact-name and typed-field lookup against an immutable source distribution.
export const catalogName=value=>value.normalize('NFC').trim().toLowerCase().replace(/[’‘]/gu,"'").replace(/\s+/gu,' ');
export function openCatalogFactStore(db,{source,revision}={}) {
    const raw=Object.fromEntries(db.prepare('SELECT key, value FROM metadata').all().map(row=>[row.key,row.value]));
    if(raw.format!=='1'||raw.source!==source||raw.revision!==revision)throw Error('Unexpected catalog fact source');
    const named=db.prepare('SELECT e.* FROM alias a JOIN entity e ON e.id=a.entity WHERE a.normalized=? ORDER BY e.id LIMIT 17');
    const fact=db.prepare('SELECT value FROM assertion WHERE entity=? AND field=?');
    const paths=JSON.parse(raw.paths);
    const origin=JSON.parse(raw.origin);
    function citation(entity) {
        return {id:entity.id,title:origin.title,source:origin.source,url:origin.base+paths[entity.file]+'#L'+entity.line,
            sourceRevision:raw.revision,license:origin.license,licenseUrl:origin.licenseUrl};
    }
    return Object.freeze({
        accounting:Object.freeze(JSON.parse(raw.accounting)),close:()=>db.close(),
        lookup({entity,attribute,record}={}, {signal}={}) {
            signal?.throwIfAborted();
            if(typeof entity!=='string'||!entity.trim()||entity.length>220||
                typeof attribute!=='string'||!/^[a-z_]{1,48}$/u.test(attribute))return {status:'unmatched'};
            const candidates=named.all(catalogName(entity));
            if(!candidates.length)return {status:'not-found'};
            if(candidates.length===17)return {status:'ambiguous',candidates:[]};
            const chosen=record===undefined?candidates:candidates.filter(candidate=>candidate.id===record);
            if(chosen.length!==1) return chosen.length?{status:'ambiguous',candidates:chosen.map(row=>({
                id:row.id,name:row.name,disambiguator:row.disambiguator,citation:citation(row)
            }))}:{status:'not-found'};
            const [item]=chosen, evidence=citation(item);
            const value=fact.get(item.id,attribute);
            return {status:value?'ok':'unreported',entity:{id:item.id,name:item.name},attribute,
                ...(value&&{values:[{value:JSON.parse(value.value),...evidence}]}),citations:[evidence]};
        }
    });
}
