import {nestedPropertyProbe,nestedRelationProbe} from '../compositional-query/nested-provider.mjs';

const identifier=value=>typeof value==='string'&&/^Q[1-9][0-9]*$/u.test(value);
const identity=(hashes,id)=>({source:'wikidata5m',graph:hashes.graph,aliases:hashes.aliases,id});
const isIdentity=(value,hashes)=>value?.source==='wikidata5m'&&value.graph===hashes.graph&&
    value.aliases===hashes.aliases&&identifier(value.id);
const validRows=(result,owner,predicate,direction,hashes)=>{
    const [from,to]=direction==='forward'?['subject','object']:['object','subject'];
    return result.status==='ok'&&result.complete&&result.entity?.id===owner&&result.relation?.id===predicate&&
        result.direction===direction&&result.citations?.length&&result.citations.every(row=>
            row[from]===owner&&row.predicate===predicate&&row.sourceRevision===hashes.graph)&&
        result.values.every(value=>identifier(value.id)&&result.citations.some(row=>row[to]===value.id));
};

export function createNestedGraphInvestigation({store,backend,openIndex}){
    return [
        nestedRelationProbe({name:'graph.inspect-nested-relation',async findCandidate({demand,anchor},{signal}){
            const hashes=store.snapshot.hashes;
            if(!isIdentity(anchor,hashes))return null;
            const {revision,predicates}=backend.capabilities({signal});
            const eligible=predicates.flatMap(row=>row.directions.map(direction=>({...row,direction,revision,backend:backend.scope})));
            const index=await openIndex({signal});
            if(!index)return null;
            const {candidates}=await index.search({relation:demand.relation,subject:demand.anchor.label,
                anchorRole:demand.anchor.role,answerRole:demand.target.role,asked:'participant',
                answerClass:demand.target.className,pending:demand.pending},eligible,{limit:1,signal});
            const [mapping]=candidates;
            if(!mapping||candidates.length!==1||!eligible.some(row=>row.backend===mapping.backend&&
                row.revision===mapping.revision&&row.predicate===mapping.predicate&&row.direction===mapping.direction))return null;
            const found=await store.lookup({entity:anchor.id,attribute:mapping.predicate,direction:mapping.direction,limit:2},{signal});
            if(!validRows(found,anchor.id,mapping.predicate,mapping.direction,hashes)||found.values.length!==1)return null;
            const [record]=found.values;
            const {backend:source,revision:sourceRevision,predicate,direction,property,claim,label,metadataRevision,method,score}=mapping;
            const hypothesis={status:'unconfirmed',source,sourceRevision,predicate,direction,property,claim,label,
                metadataRevision,method,...(Number.isFinite(score)&&{score}),
                evidence:mapping.evidence.slice(0,8)};
            return {anchor,identity:identity(hashes,record.id),label:record.aliases[0]??record.id,
                predicate,direction,hypothesis,citations:found.citations};
        }}),
        nestedPropertyProbe({name:'graph.inspect-nested-property',async findProperty({demand,candidate},{signal}){
            const hashes=store.snapshot.hashes;
            if(!isIdentity(candidate.identity,hashes))return null;
            const field=demand.continuation.field;
            const found=await store.lookup({entity:candidate.identity.id,attribute:field,limit:4},{signal});
            if(!validRows(found,candidate.identity.id,found.relation?.id,'forward',hashes))return null;
            return {identity:candidate.identity,field,predicate:found.relation.id,values:found.values.map(row=>({label:row.aliases[0]??row.id,
                term:identity(hashes,row.id)})),citations:found.citations};
        }})
    ];
}
