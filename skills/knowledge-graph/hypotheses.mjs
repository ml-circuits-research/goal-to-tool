import {parseSop} from '../../lib/sop.mjs';
import {createRelationHypothesisReader} from '../property-hypotheses/tools.mjs';

const absent=reason=>({reason,evidence:[]});
export function createGraphHypothesisBackend({store,sourceText}){
    const [schema,...rest]=parseSop(sourceText).wires;
    const directions=[].concat(schema?.direction??[]);
    if(rest.length||schema?.type!=='hypothesis.graph-source'||typeof schema.scope!=='string'||
        typeof schema.claim_namespace!=='string'||typeof schema.datatype!=='string'||
        !directions.length||directions.some(direction=>!['forward','reverse'].includes(direction)))
        throw Error('Invalid source-owned relation capability declaration');
    const {scope,claim_namespace:namespace,datatype}=schema;
    const descriptors=new Map();
    let revision;
    function capabilities({signal}={}){
        const current=store.snapshot.hashes.graph;
        if(current!==revision){descriptors.clear();revision=current;}
        if(!descriptors.size)for(const id of store.propertyCapabilities({signal})){
            descriptors.set(id,{predicate:id,property:id,claim:namespace+id,datatype,directions});
        }
        return {revision,predicates:[...descriptors.values()]};
    }
    const tool=createRelationHypothesisReader({scope,name:'graph.inspect-relation-hypothesis',
        async read({demand,hypothesis,signal}){
            capabilities({signal});
            if(hypothesis.revision!==revision||!descriptors.has(hypothesis.predicate)||
                hypothesis.claim!==descriptors.get(hypothesis.predicate).claim||
                !directions.includes(hypothesis.direction))return absent('unconfirmed-mapping');
            const aliases=await store.inspectEntityAliases(demand.subject,{limit:4,signal});
            if(aliases.status!=='ok')return absent('source-unavailable');
            if(!aliases.candidates.length)return absent('identity-not-found');
            if(aliases.truncated||aliases.candidates.length>1)return {reason:'ambiguous-identity',truncated:aliases.truncated,
                options:aliases.candidates.map(row=>({id:row.record.id,label:row.record.aliases[0]??row.record.id})),
                evidence:aliases.candidates.map(row=>row.evidence)};
            const [{record:owner,evidence:identity}]=aliases.candidates;
            const outcome=await store.lookup({entity:owner.id,attribute:hypothesis.predicate,direction:hypothesis.direction,
                limit:5},{signal});
            if(outcome.status==='not-found')return {reason:'scoped-source-miss',evidence:[identity]};
            if(!['ok','partial'].includes(outcome.status))return {reason:'source-unavailable',evidence:[identity]};
            const [anchor,target]=hypothesis.direction==='forward'?['subject','object']:['object','subject'];
            if(outcome.direction!==hypothesis.direction||outcome.entity?.id!==owner.id||outcome.relation?.id!==hypothesis.predicate||
                !outcome.citations.length||outcome.citations.some(row=>row.sourceRevision!==revision||
                    row[anchor]!==owner.id||row.predicate!==hypothesis.predicate)||
                outcome.values.some(value=>!outcome.citations.some(row=>row[target]===value.id)))
                return absent('source-unavailable');
            return {reason:outcome.complete?'related-values':'cutoff',
                subject:{id:owner.id,label:owner.aliases[0]??demand.subject},truncated:!outcome.complete,
                values:outcome.values.map(row=>({id:row.id,label:row.aliases[0]??row.id})),
                evidence:[identity,...outcome.citations]};
        }});
    return {scope,tool,capabilities};
}
