const normalize=value=>value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ')??'';
const identity=entry=>entry.property;
const unique=items=>[...new Map(items.map(row=>[row.id,row])).values()];

export function createPropertyHypothesisIndex({vocabulary,encoder,vectors,mode='semantic'}){
    if(!['lexical','semantic'].includes(mode)||typeof vocabulary?.search!=='function'||
        mode==='semantic'&&(!encoder||!vectors||vectors.revision!==vocabulary.metadata?.release))
        throw new TypeError('Expected one pinned source vocabulary and a compatible retrieval strategy');
    const revision=vocabulary.metadata?.release;
    return {
        async search(demand,capabilities,{limit=2,signal}={}){
            signal?.throwIfAborted();
            if(!Number.isInteger(limit)||limit<1||limit>2||!Array.isArray(capabilities)||capabilities.length>50000)
                throw new TypeError('Invalid source hypothesis search bounds');
            const criterion=demand.relation;
            const cue=demand.answerClass??(!['agent','theme','value','relative-gap'].includes(demand.answerRole)?demand.answerRole:null);
            const retrievalText=cue&&cue!==criterion?criterion+' '+cue:criterion;
            const lexical=vocabulary.search(retrievalText,{limit:32,signal}).candidates;
            const key=normalize(retrievalText);
            const first=new Map();
            for(const cap of capabilities){
                const alternatives=first.get(identity(cap))??[];
                alternatives.push(cap);
                first.set(identity(cap),alternatives);
            }
            const exactInVocabulary=lexical.filter(row=>row.matches.some(match=>
                ['label','alias'].includes(match.role)&&normalize(match.text)===key)).map(row=>row.id);
            const exact=exactInVocabulary.filter(id=>first.has(id));
            let order=lexical.map(row=>row.id);
            let semanticScores;
            if(mode==='semantic'&&!exactInVocabulary.length){
                const [{vector}]=await encoder.encode([retrievalText],{signal});
                const scored=vectors.rank(vector,{limit:5,signal});
                semanticScores=new Map(scored.map(row=>[row.id,row.score]));
                order=scored.filter(row=>row.score>=0.25).map(row=>row.id);
            }
            // A documented exact spelling remains available even if an
            // embedding, quantization or equal-score tie changes its rank.
            const hasHypotheses=exactInVocabulary.length||order.length;
            order=exactInVocabulary.length?exact:order.filter(id=>first.has(id));
            const notes=new Map(lexical.map(row=>[row.id,row]));
            const ranked=new Map();
            for(const id of order){
                const meta=notes.get(id)??vocabulary.search(id,{limit:1,signal}).candidates[0];
                if(!meta)continue;
                const label=meta.notes.label[0]?.value??meta.matches.find(row=>row.role==='alias')?.text;
                if(!label||label.length>240)continue;
                const eligibleTypes=meta.notes.datatype.map(row=>row.value);
                const declarations=first.get(id)??[];
                const countByBackend=new Map();
                const eligible=declarations.filter(cap=>meta.notes.directClaim.some(row=>row.value===cap.claim)&&
                    (!cap.datatype||!eligibleTypes.length||eligibleTypes.includes(cap.datatype)));
                const roundRobin=eligible.map(cap=>{
                    const count=countByBackend.get(cap.backend)??0;
                    countByBackend.set(cap.backend,count+1);
                    return {cap,count};
                }).sort((left,right)=>left.count-right.count);
                for(const {cap} of roundRobin){
                    const claim=meta.notes.directClaim.find(row=>row.value===cap.claim);
                    const evidence=unique([claim.citation,...(cap.evidence??[]),...meta.notes.label.slice(0,1).map(row=>row.citation),
                        ...meta.notes.description.slice(0,1).map(row=>row.citation)]);
                    const key=JSON.stringify([cap.backend,cap.revision,cap.predicate,cap.direction]);
                    if(ranked.has(key))continue;
                    ranked.set(key,{predicate:cap.predicate,backend:cap.backend,revision:cap.revision,property:meta.iri,
                        claim:cap.claim,label,direction:cap.direction,metadataRevision:revision,method:mode,evidence,...(semanticScores?.has(id)&&{score:semanticScores.get(id)})});
                    if(ranked.size>=limit)return {candidates:[...ranked.values()]};
                }
            }
            return {candidates:[...ranked.values()],...(!ranked.size&&{
                disposition:hasHypotheses?'unsupported-mapping':'unconfirmed-mapping',
            })};
        },
    };
}
