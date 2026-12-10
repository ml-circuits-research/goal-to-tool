import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {graphNumber} from './format.mjs';

const source='wikidata5m';
const identityConcept='public-source-entity';
const targetConcept='observed-property-target';
const answerConcept='observed-property-result';
const intent='answer.observed-property';
const ref=id=>({$ref:id});
const miss=(reason,details={})=>result({reason,...details},'The source did not establish a complete relationship.',
    {status:'not-found',epistemic:'summary'});
const sha=/^[a-f0-9]{64}$/u;
const validHashes=hashes=>typeof hashes?.graph==='string'&&typeof hashes?.aliases==='string'&&
    sha.test(hashes.graph)&&sha.test(hashes.aliases);
const validSelector=value=>typeof value==='string'&&value.trim()&&value.length<=240;

function identity(hashes,id) {
    return {source,graph:hashes.graph,aliases:hashes.aliases,id};
}
function validIdentity(subject,hashes) {
    return subject?.source===source&&Object.keys(subject).length===4&&graphNumber(subject.id,'Q')!==null&&
        validHashes(subject)&&subject.graph===hashes?.graph&&subject.aliases===hashes?.aliases;
}

function capability(name,description,parameters,outputs,observedFacts,run) {
    return semanticTool({name,description,parameters,outputs,observedFacts,run,kind:'read',family:'knowledge',
        parameterOnly:true,nativeParameters:true,inputFields:[],continueOnMiss:true});
}
export const graphRelationalTools=[
    capability('knowledge.resolve-indexed-source-entity','Resolve one unique identifier from the indexed graph alias snapshot.',
        [field('name','string'),field('source','string')],[field('identity','Record')],[{
            concept:identityConcept,required:true,parameters:{name:'name',source:'source'},outputs:{identity:'identity'},
            fields:{name:'string',source:'string',identity:'Record'}
        }],
        async ({name,source:requested},{graphStore,signal})=>{
            const hashes=graphStore?.snapshot?.hashes;
            if(requested!==source||!validHashes(hashes))return miss('source-unavailable');
            const resolved=await graphStore.resolveEntity(name,{signal});
            if(resolved.status==='ambiguous')return miss('ambiguous-entity',{
                candidates:resolved.candidates,truncated:resolved.truncated});
            if(resolved.status!=='ok')return miss(resolved.status);
            if(graphNumber(resolved.record?.id,'Q')===null)return miss('unverified-source-identity');
            const key=identity(hashes,resolved.record.id);
            return result({identity:key},'The alias uniquely matches '+resolved.record.id+' in the source snapshot.',
                {epistemic:'observed',evidence:resolved.evidence?[resolved.evidence]:[],facts:[{concept:identityConcept,name,source,identity:key}]});
        }),
    capability('knowledge.read-indexed-source-relation','Read a relation for the verified indexed source identity.',
        [field('subject','Record'),field('field','string')],[field('target','Record'),field('answer','Record')],[
            {concept:answerConcept,required:true,parameters:{subject:'subject',field:'field'},outputs:{answer:'answer'},
                fields:{subject:'Record',field:'string',answer:'Record'}},
            {concept:targetConcept,parameters:{subject:'subject',field:'field'},outputs:{target:'target'},
                fields:{subject:'Record',field:'string',target:'Record'}}
        ],
        async ({subject,field:attribute},{graphStore,signal})=>{
            const hashes=graphStore?.snapshot?.hashes;
            if(!validIdentity(subject,hashes)||!validSelector(attribute))return miss('unverified-source-identity');
            const read=await graphStore.lookup({entity:subject.id,attribute,direction:'forward'},{signal});
            if(read.status==='ambiguous')return miss('ambiguous-relation',{
                candidates:read.relationChoices,truncated:read.truncated});
            if(read.status!=='ok'||!read.complete)return miss(read.reason??read.status);
            const observed=new Set(read.values.map(row=>row.id));
            const cited=new Set(read.citations.map(row=>row.object));
            if(read.entity.id!==subject.id||graphNumber(read.relation.id,'P')===null||
                !observed.size||observed.size!==read.values.length||observed.size!==cited.size||
                [...observed].some(id=>graphNumber(id,'Q')===null||!cited.has(id))||
                read.citations.some(row=>row.sourceRevision!==subject.graph||row.subject!==subject.id||
                    row.predicate!==read.relation.id||typeof row.url!=='string'||!row.url.startsWith('https://')||
                    typeof row.id!=='string'||!Number.isSafeInteger(row.row)||row.row<1))return miss('invalid-source-evidence');
            const values=read.values.map(row=>({identity:identity(hashes,row.id),labels:row.aliases}));
            const answer={predicate:read.relation.id,values,citations:read.citations};
            const facts=[{concept:answerConcept,subject,field:attribute,answer}];
            if(values.length===1)facts.push({concept:targetConcept,subject,field:attribute,target:values[0].identity});
            const labels=values.map(row=>(row.labels[0]??row.identity.id)+' ('+row.identity.id+')').join(', ');
            return result(answer,'The graph records '+attribute+' for '+subject.id+' as '+labels+'.',
                {epistemic:'observed',evidence:read.citations,facts});
        }),
];

export const graphAliasInspectionTool=capability('knowledge.inspect-indexed-source-aliases',
    'Collect exact alias candidates and a declared source description without choosing an identity.',
    [field('name','string'),field('source','string'),field('descriptionField','string')],[field('inspection','Record')],[{
        concept:'source-entity-options',required:true,parameters:{name:'name',source:'source',descriptionField:'descriptionField'},
        outputs:{inspection:'inspection'},fields:{name:'string',source:'string',descriptionField:'string',inspection:'Record'}
    }],
    async ({name,source:requested,descriptionField},{graphStore,signal})=>{
        if(requested!==source||!validSelector(name)||graphNumber(descriptionField,'P')===null||!graphStore?.inspectEntityAliases)
            return miss('source-unavailable');
        const aliases=await graphStore.inspectEntityAliases(name,{signal});
        if(aliases.status!=='ok')return miss(aliases.status);
        const descriptions=await Promise.all(aliases.candidates.map(({record:entity})=>
            graphStore.lookup({entity:entity.id,attribute:descriptionField,limit:3},{signal})));
        const evidence=aliases.candidates.map(row=>row.evidence);
        const candidates=aliases.candidates.map(({record:entity},index)=>{
            const observation=descriptions[index];
            if(observation.status!=='ok'||!observation.complete)return {...entity,descriptions:[]};
            evidence.push(...observation.citations);
            return {...entity,descriptionLabel:observation.relation.aliases[0]??descriptionField,
                descriptions:observation.values.map(value=>({id:value.id,label:value.aliases[0]??value.id}))};
        });
        const inspection={candidates,truncated:aliases.truncated,descriptionField};
        return result(inspection,'Inspected source alias candidates. No identity was selected.',
            {epistemic:'candidate',evidence,facts:[{concept:'source-entity-options',name,source,descriptionField,inspection}]});
    });

/** Build an explicit source-relation request from already grounded selectors. */
export function graphRelationalRequest({entity,fields}) {
    if(!Array.isArray(fields)||!fields.length||!(validSelector(entity)||validIdentity(entity,entity)))return null;
    for(const field of fields)if(!validSelector(field))return null;
    const writer=createValueWriter('relation');
    const rows=[];
    let subject;
    if(typeof entity==='string'){
        subject=ref('subject');
        rows.push({id:subject,type:'semantic-goal.query',concept:identityConcept,topic:writer.lower('topic',entity),source});
    }else subject=writer.lower('topic',entity);
    for(const [index,attribute] of fields.slice(0,-1).entries()){
        const id=ref('hop_'+(index+1));
        rows.push({id,type:'semantic-goal.query',concept:targetConcept,possessor:subject,
            property:writer.lower('property',attribute)});
        subject=id;
    }
    const request=emitSemantic([{id:ref('task'),type:'semantic-goal.task',concept:intent,agent:'assistant',
        topic:subject,property:writer.lower('property',fields.at(-1))},...rows.reverse(),...writer.wires]);
    return checkSemanticGoal(request).ok?request:null;
}
