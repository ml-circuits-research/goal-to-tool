import {readFile,writeFile} from 'node:fs/promises';
import {normalize} from '../../knowledge/wikidata-property/index.mjs';
import {fullPool,hash,loadStudy,statusFor} from '../schema-intuition-study/dataset.mjs';
import {auditOne} from '../schema-intuition-study/audit.mjs';
import {digest} from '../schema-intuition-study/confirmation.mjs';

const sourceDigests=new Set(['38aabfe92facc934219a82095271245be1df76e14ddbe23be9350dc0e79b459c',
    'ebdeae0f4c4df4f7caf0acf689de31ae45495375e857c236b8692328dcf9287a']);
const [mode,database,manifestPath,questionPath,rankPath,output]=process.argv.slice(2);
if(!['audit','evaluate'].includes(mode)||!rankPath)throw Error(
    'Usage: node evaluate.mjs audit|evaluate PROPERTY_SQLITE SOURCE_JSON QUESTIONS_JSONL AUDIT_OUTPUT_OR_RANKINGS_JSON [OUTPUT_JSON]');
const sourceText=await readFile(manifestPath,'utf8');
const sourceDigest=digest(sourceText);
if(!sourceDigests.has(sourceDigest))throw Error('Frozen source manifest differs');
const manifest=JSON.parse(sourceText);
const generated=(await readFile(questionPath,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
const questions=new Map(generated.map(row=>[row.id,row]));
const records=new Map(manifest.records.map(row=>[row.id,row]));
function typeFamily(record){
    const types=record.promptFields.datatype;
    if(types.length!==1)return 'ambiguousOrUnknown';
    if(types[0]==='ExternalId')return 'externalId';
    return types[0].startsWith('Wikibase')?'entity':'literal';
}
const familyCounts=ids=>{
    const counts={externalId:0,entity:0,literal:0,ambiguousOrUnknown:0};
    for(const id of ids)counts[typeFamily(records.get(id))]++;
    return counts;
};
if(questions.size!==generated.length||questions.size!==records.size||[...questions.keys()].some(id=>!records.has(id)))
    throw Error('Generation corpus incomplete or contains additional rows');
const auditIds=manifest.confirm.filter(id=>questions.get(id).question).sort((a,b)=>
    hash('blind-semantic-audit/'+records.get(a).opaque).localeCompare(hash('blind-semantic-audit/'+records.get(b).opaque))).slice(0,40);
if(mode==='audit'){
    const audit=auditIds.map(id=>({id,metadata:records.get(id).promptFields,question:questions.get(id).question}));
    await writeFile(rankPath,JSON.stringify(audit,null,2)+'\n',{flag:'wx'});
}else{
    if(!output)throw Error('An evaluation output path is required');
    const auditPath=process.argv[8];
    if(!auditPath)throw Error('Blind fidelity notes are required before reading rankings');
    const blind=JSON.parse(await readFile(auditPath,'utf8'));
    if(blind.rows.length!==auditIds.length||blind.rows.some((row,index)=>row.id!==auditIds[index]||
        !['faithful','drift','unclear'].includes(row.verdict)))throw Error('Blind audit does not account for the frozen cases');
    const cleanIds=new Set(blind.rows.filter(row=>row.verdict==='faithful').map(row=>row.id));
    const rankings=JSON.parse(await readFile(rankPath,'utf8'));
    const semantic=new Map(rankings.queries.map(row=>[row.id+'/'+row.variant,row.candidates]));
    const study=loadStudy(database);
    if(study.store.metadata.release!==manifest.release)throw Error('Source database release differs');
    const indexed=new Set([...study.records.values()].flatMap(record=>record.lexical.map(term=>term.key)));
    const cutoffs=[1,5,12], arms=['lexical','semantic'];
    const counts=()=>({cases:0,requests:0,empty:0,missingOrigin:0,sourceTop:[0,0,0],nativeTop:[0,0,0]});
    const totals={};
    const groupCells=label=>totals[label]??=Object.fromEntries(arms.map(arm=>[arm,counts()]));
    const cases=[];
    try{
        for(const id of manifest.confirm){
            const target=study.records.get(id);
            const literal=target.lexical.find(row=>row.role==='alias')??target.lexical.find(row=>row.role==='label');
            const anchor=literal??target.lexical.find(row=>row.role==='description');
            const requestedType=target.types.size===1&&parseInt(hash('semantic-type/'+target.iri).slice(0,4),16)%2===0?
                [...target.types][0]:null;
            for(const [variant,phrase] of [['generated',questions.get(id).question?.replace(/^For \[SUBJECT\], /u,'').replace('[SUBJECT]','').trim()],['literal',literal?.term]]){
                const queryKey=normalize(phrase??'');
                const groups=[variant];
                if(variant==='generated'&&queryKey&&!indexed.has(queryKey)){
                    groups.push('nonliteral');
                    const wrapped=' '+queryKey+' ';
                    if(!target.lexical.some(term=>term.role!=='description'&&wrapped.includes(' '+term.key+' ')))
                        groups.push('unquotedHeading');
                }
                if(variant==='generated'&&cleanIds.has(id))groups.push('blindFaithful');
                groups.push(variant+(requestedType?'.typed':'.untyped'));
                for(const label of groups)for(const arm of arms)groupCells(label)[arm].requests++;
                if(!queryKey||!anchor)continue;
                const query={target,requestedType,source:anchor,key:hash(variant+'/'+target.iri),form:anchor.role,
                    phrase,queryKey,queryTokens:[...new Set(queryKey.split(' '))]};
                const pool=fullPool(study,query);
                const raw={lexical:pool.candidates.map(row=>row.id),semantic:semantic.get(id+'/'+variant)};
                if(!raw.semantic)throw Error('Missing semantic ranking for a generated request');
                const orderings=Object.fromEntries(arms.map(arm=>[arm,raw[arm].filter(candidate=>
                    statusFor(study,query,candidate)!=='datatype-conflict')]));
                const union=[...new Set(Object.values(raw).flat())];
                const check=await auditOne(study,query,union,{orderings,metadata:pool.candidates});
                const caseResult={id,variant,novel:groups.includes('nonliteral'),typed:Boolean(requestedType),eligible:check.eligible,unknown:check.unknown,arms:{}};
                for(const arm of arms){
                    const ordered=orderings[arm], position=ordered.indexOf(id);
                    const measured=check.measured?.[arm];
                    for(const label of groups){
                        const cell=totals[label][arm];
                        cell.cases++;
                        cell.empty+=Number(!ordered.length);
                        cell.missingOrigin+=Number(position<0);
                        cutoffs.forEach((k,index)=>{
                            cell.sourceTop[index]+=Number(position>=0&&position<k);
                            cell.nativeTop[index]+=measured?.['top'+k]??0;
                        });
                    }
                    caseResult.arms[arm]={position,native:measured??null};
                }
                cases.push(caseResult);
            }
        }
        const result={sourceDigest,generationDigest:digest(await readFile(questionPath)),rankingsDigest:digest(await readFile(rankPath)),
            totals,sourceDatatypeFamilies:{complete:familyCounts(records.keys()),
                confirmation:familyCounts(manifest.confirm),blindFaithful:familyCounts(cleanIds)},
            auditDigest:digest(await readFile(auditPath)),cases};
        await writeFile(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
        console.log(JSON.stringify(totals,null,2));
    }finally{study.store.close();}
}
