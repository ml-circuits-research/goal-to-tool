import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {openPropertyVocabulary,predicates} from '../../knowledge/wikidata-property/index.mjs';

export const seed='schema-intuition-v1';
export const hash=value=>createHash('sha256').update(seed+'/'+value).digest('hex');
const roles=['label','alias','description'];
export const formulations=[...roles,'description-fragment'];
const counts={train:180,calibration:60,heldout:90};
const weights=[4,3,1];
const tokens=key=>[...new Set(key.split(' ').filter(Boolean))];
const size={postings:128,tokens:12,shortlist:12};

function componentMap(db,records){
    const parents=new Map([...records.keys()].map(id=>[id,id]));
    function find(id){
        if(id!==parents.get(id))parents.set(id,find(parents.get(id)));
        return parents.get(id);
    }
    function union(a,b){
        const x=find(a),y=find(b);
        if(x!==y)parents.set(Math.max(x,y),Math.min(x,y));
    }
    for(const {property,id} of db.prepare("SELECT s.property,p.id FROM statements s JOIN properties p ON p.iri=s.value WHERE s.predicate IN ('http://www.wikidata.org/prop/direct/P1647','http://www.wikidata.org/prop/direct/P1696')").iterate())union(property,id);
    const spellings=new Map();
    for(const [id,{lexical}] of records)for(const {key,role} of lexical){
        if(role==='description')continue;
        if(spellings.has(key))union(id,spellings.get(key));else spellings.set(key,id);
    }
    const families=new Map();
    for(const id of records.keys()){
        const root=find(id),members=families.get(root)??[];
        members.push(id);
        families.set(root,members);
    }
    const groups=new Map(),partition={},largest=[];
    let max=0;
    for(const ids of families.values()){
        const opaque=hash(ids.map(id=>records.get(id).iri).sort().join(','));
        const bucket=Number.parseInt(opaque.slice(0,6),16)%10;
        const split=bucket<7?'train':bucket===7?'calibration':'heldout';
        const group={split,opaque};
        partition[split]=(partition[split]??0)+ids.length;
        for(const id of ids)groups.set(id,group);
        if(ids.length>max){max=ids.length;largest.length=0;}
        if(ids.length===max)largest.push({size:max,split});
    }
    return {groups,partition,components:families.size,largest};
}

export function loadStudy(path){
    const db=new DatabaseSync(path,{readOnly:true}),store=openPropertyVocabulary(path);
    try{
        const records=new Map(db.prepare('SELECT id,iri,short FROM properties ORDER BY id').all()
            .map(row=>[row.id,{...row,lexical:[],types:new Set()}]));
        const shortToId=new Map([...records.values()].map(row=>[row.short,row.id]));
        for(const row of db.prepare('SELECT property,role,term,key FROM lexical ORDER BY property,role,term').iterate())
            records.get(row.property).lexical.push({...row,tokens:tokens(row.key)});
        for(const row of db.prepare("SELECT property,value FROM statements WHERE predicate=? AND kind='uri'").iterate(predicates.datatype))
            records.get(row.property).types.add(row.value);
        const groups=componentMap(db,records),postings=new Map();
        for(const row of records.values())for(const term of row.lexical)for(const token of term.tokens){
            const match=postings.get(token)??new Map();
            const stored=match.get(row.id);
            match.set(row.id,stored===undefined||stored===term.key?term.key:null);
            postings.set(token,match);
        }
        const selected=[];
        for(const [split,count] of Object.entries(counts)){
            const used=new Set();
            for(const form of formulations){
                const ordered=[...records.values()].filter(target=>groups.groups.get(target.id).split===split)
                    .map(target=>({target,key:hash('select/'+split+'/'+form+'/'+target.iri)})).sort((a,b)=>a.key.localeCompare(b.key));
                let seen=0;
                for(const {target,key} of ordered){
                    if(used.has(target.id))continue;
                    const fragment=form==='description-fragment';
                    const terms=target.lexical.filter(row=>row.role===(fragment?'description':form)&&row.term.length<=240&&
                        (!fragment||row.tokens.length>=6)&&
                        (form!=='alias'||!target.lexical.some(other=>other.role==='label'&&other.key===row.key)));
                    if(!terms.length)continue;
                    const source=terms[Number.parseInt(key.slice(-6),16)%terms.length];
                    const includeType=Number.parseInt(hash('type/'+form+'/'+target.iri).slice(0,4),16)%2===0;
                    const requestedType=includeType&&target.types.size===1?[...target.types][0]:null;
                    const phrase=fragment?source.tokens.filter((_,index)=>index%3!==1).join(' '):source.term;
                    const queryKey=fragment?phrase:source.key;
                    selected.push({split,form,group:groups.groups.get(target.id).opaque,key,source,target,requestedType,
                        phrase,queryKey,expectedRole:'property-identity',queryTokens:tokens(queryKey)});
                    used.add(target.id);
                    if(++seen===count)break;
                }
                if(seen!==count)throw Error('Undersized property/form partition '+split+'/'+form);
            }
        }
        return {groups,store,records,shortToId,postings,selected};
    }catch(error){store.close();throw error;}
    finally{db.close();}
}
export function confirmationStudy(study){
    const excluded=new Set(study.selected.filter(row=>row.split==='heldout').map(row=>row.group));
    const used=new Set(excluded),selected=[];
    for(const form of formulations){
        const ordered=[...study.records.values()]
            .filter(target=>study.groups.groups.get(target.id).split==='heldout')
            .map(target=>({target,key:hash('untouched-confirmation/'+form+'/'+target.iri)}))
            .sort((a,b)=>a.key.localeCompare(b.key));
        let seen=0;
        for(const {target,key} of ordered){
            const group=study.groups.groups.get(target.id).opaque;
            if(used.has(group))continue;
            const fragment=form==='description-fragment';
            const terms=target.lexical.filter(row=>row.role===(fragment?'description':form)&&row.term.length<=240&&
                (!fragment||row.tokens.length>=6)&&(form!=='alias'||
                    !target.lexical.some(other=>other.role==='label'&&other.key===row.key)));
            if(!terms.length)continue;
            const source=terms[Number.parseInt(key.slice(-6),16)%terms.length];
            const typed=Number.parseInt(hash('untouched-type/'+key).slice(0,4),16)%2===0;
            const requestedType=typed&&target.types.size===1?[...target.types][0]:null;
            const phrase=fragment?source.tokens.filter((_,index)=>index%3!==1).join(' '):source.term;
            const queryKey=fragment?phrase:source.key;
            selected.push({split:'confirmation',form,group,key,source,target,requestedType,
                phrase,queryKey,expectedRole:'property-identity',queryTokens:tokens(queryKey)});
            used.add(group);
            if(++seen===100)break;
        }
        if(seen!==100)throw Error('Undersized untouched family partition for '+form);
    }
    return {selected,excluded:[...excluded].sort()};
}

export function statusFor(study,query,id) {
    const row=study.records.get(id);
    if(query.requestedType&&row.types.size===1&&!row.types.has(query.requestedType))return 'datatype-conflict';
    const exact=row.lexical.some(term=>term.key===query.source.key&&(query.form.startsWith('description')?term.role==='description':term.role!=='description'));
    return exact&&(!query.requestedType||row.types.has(query.requestedType))?'attested':'unknown';
}

export const featureNames=[
    'labelCoverage','aliasCoverage','descriptionCoverage','labelJaccard','aliasJaccard','descriptionJaccard',
    'typeKnown','typeCompatible','typeContradictory','requiredRoleCount','sourceTermKinds',
];
function features(study,query,id,cue,idf,mass,stableKindCount,masked=true){
    const row=study.records.get(id);
    const cover=[0,0,0],jaccard=[0,0,0], kinds=new Set();
    for(const term of row.lexical){
        if(masked&&(term.key===query.source.key||term.key===query.queryKey))continue;
        const index=roles.indexOf(term.role),overlap=term.tokens.filter(value=>cue.has(value));
        kinds.add(term.role);
        cover[index]=Math.max(cover[index],overlap.reduce((sum,value)=>sum+idf(value),0)/mass);
        jaccard[index]=Math.max(jaccard[index],overlap.length/(term.tokens.length+cue.size-overlap.length));
    }
    const compatible=query.requestedType&&row.types.has(query.requestedType);
    const contradiction=query.requestedType&&row.types.size===1&&!compatible;
    return [...cover,...jaccard,Number(row.types.size>0),Number(Boolean(compatible)),Number(Boolean(contradiction)),
        query.requestedType?2:1,stableKindCount?new Set(row.lexical.map(term=>term.role)).size:kinds.size];
}

export function pools(study,query,{stableKindCount=false}={}){
    const full=study.store.search(query.phrase,{limit:size.shortlist,maxPerTerm:size.postings});
    const fullIds=full.candidates.map(row=>study.shortToId.get(row.id));
    // A single retained string identifies a token indexed only by that field.
    // Null identifies two or more distinct texts. For a two-form mask check
    // the underlying records before even admitting that property to the pool.
    const eligible=new Map();
    for(const token of query.queryTokens){
        const ids=[];
        for(const [id,key] of study.postings.get(token)??[]){
            if(key===query.source.key||key===query.queryKey)continue;
            if(key===null&&query.source.key!==query.queryKey&&!study.records.get(id).lexical.some(term=>
                term.key!==query.source.key&&term.key!==query.queryKey&&term.tokens.includes(token)))continue;
            ids.push(id);
        }
        eligible.set(token,ids);
    }
    const words=query.queryTokens.slice().sort((a,b)=>eligible.get(a).length-eligible.get(b).length);
    const cue=new Set(words.slice(0,size.tokens)),bounded=new Set();
    const idf=token=>Math.log(1+study.records.size/(1+eligible.get(token).length));
    const mass=[...cue].reduce((sum,token)=>sum+idf(token),0);
    let complete=words.length<=size.tokens;
    for(const token of cue){
        const posting=eligible.get(token);
        if(posting.length>size.postings)complete=false;
        for(const id of posting.slice(0,size.postings))bounded.add(id);
    }
    const scored=[...bounded].map(id=>{
        const values=features(study,query,id,cue,idf,mass,stableKindCount);
        return {id,features:values,score:weights.reduce((sum,weight,i)=>sum+weight*(values[i]+values[3+i]),0),
            status:statusFor(study,query,id),tie:hash('candidate/'+study.records.get(id).iri)};
    }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.tie.localeCompare(b.tie));
    return {full:fullIds,fullComplete:full.complete,masked:scored.slice(0,size.shortlist),maskedComplete:complete&&scored.length<=size.shortlist};
}

export function fullPool(study,query){
    const found=study.store.search(query.phrase,{limit:size.shortlist,maxPerTerm:size.postings});
    const count=term=>study.postings.get(term)?.size??0;
    const words=query.queryTokens.slice().sort((a,b)=>count(a)-count(b));
    const cue=new Set(words.slice(0,size.tokens));
    const idf=token=>Math.log(1+study.records.size/(1+count(token)));
    const mass=[...cue].reduce((sum,token)=>sum+idf(token),0);
    const candidates=found.candidates.map(candidate=>{
        const id=study.shortToId.get(candidate.id);
        return {id,features:features(study,query,id,cue,idf,mass,true,false),score:candidate.score};
    });
    return {candidates,complete:found.complete&&words.length<=size.tokens};
}

export function scoreStudy(study,{stableKindCount=false}={}){
    const counters={},dataset=[];
    const metrics=(ids,query)=>({
        origin1:Number(ids[0]===query.target.id),origin5:Number(ids.slice(0,5).includes(query.target.id)),
        origin12:Number(ids.includes(query.target.id)),attested1:Number(Boolean(ids.length)&&statusFor(study,query,ids[0])==='attested'),
        attested12:Number(ids.some(id=>statusFor(study,query,id)==='attested')),empty:Number(!ids.length),
    });
    for(const query of study.selected){
        const {full,masked,fullComplete,maskedComplete}=pools(study,query,{stableKindCount});
        const key=query.split+'/'+query.form,bucket=counters[key]??={groups:0,full:{},masked:{}};
        bucket.groups++;
        for(const [method,ids,complete] of [['full',full,fullComplete],['masked',masked.map(row=>row.id),maskedComplete]])
            for(const [name,value] of Object.entries({...metrics(ids,query),limited:Number(!complete)}))
                bucket[method][name]=(bucket[method][name]??0)+value;
        dataset.push({group:query.group,example:query.key,split:query.split,form:query.form,expectedRole:query.expectedRole,typed:Boolean(query.requestedType),
            candidates:masked.map(row=>({...row,order:hash('export/'+query.key+'/'+row.tie)}))
                .sort((a,b)=>a.order.localeCompare(b.order)).map(({features,status})=>({features,status}))});
    }
    return {counters,dataset};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const [database,output,mode]=process.argv.slice(2);
    if(!database||!output||mode!==undefined&&mode!=='--fit')throw Error('Usage: node dataset.mjs PROPERTY_SQLITE OUTPUT_JSON [--fit]');
    const study=loadStudy(database);
    try{
        const {counters,dataset}=scoreStudy(study,{stableKindCount:mode==='--fit'});
        const {partition,components,largest}=study.groups;
        await writeFile(output,JSON.stringify({release:study.store.metadata.release,partition,components,largest,...(mode==='--fit'&&{featureVersion:'query-independent-source-kinds-v1'}),featureNames,counters,dataset})+'\n');
        console.log(JSON.stringify({partition,components,largest,counters,pairs:dataset.reduce((n,row)=>n+row.candidates.length,0)}));
    }finally{study.store.close();}
}
