import {sourceRecordFacts} from './facts.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {catalogName} from './store.mjs';
import {readFactualQuery} from '../factual/index.mjs';
import {normalizeKey} from '../factual/keys.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {catalogFactSources} from './sources.mjs';

export const catalogContextIntent='answer.catalog-evidence';
export const retainedCatalogTools=[{
    observedFacts:sourceRecordFacts,
    name:'knowledge.read-retained-catalog-field',kind:'read',family:'knowledge',
    description:'Read one field for the same source record after checking the prior observed identity.',
    inputFields:['sop','text','syntax','catalogBinding'].map(name=>field(name,'string')),
    async run(input,{catalogFacts,signal}={}) {
        return await catalogFacts?.read(input,{signal})??result({reason:'no-source-bound-result'},
            'I could not confirm a field for the preceding source record.',{status:'not-found',epistemic:'summary'});
    }
}];
const list=value=>value===undefined?[]:[value].flat();
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&catalogName(a)===catalogName(b);
const slots=(wire,names)=>Object.keys(wire).every(key=>key==='id'||key==='type'||names.includes(key));
const query=wire=>wire?.type==='semantic-goal.query';
const roles=['agent','theme','possessor','location'];
function compileReferenceForms(source) {
    const forms=new Map();
    for(const row of parseSop(source).wires) {
        if(row.type!=='w.lang.en.pron'||row.person!==3&&!list(row.case).includes('demonstrative'))continue;
        if(typeof row.text!=='string'||!/^[a-z]+$/u.test(row.text)||forms.has(row.text))
            throw TypeError('Invalid declared English reference form');
        forms.set(row.text,{roles:list(row.case),gender:row.gender,number:row.number,refers:list(row.refers)});
    }
    return forms;
}
function grammarRoles(marker,entry,syntax) {
    const options=entry.roles;
    if(options.includes('demonstrative'))return roles;
    const possessive=options.includes('possessive');
    if(!possessive)return options.includes('subject')?['agent','theme']:['theme'];
    if(options.length===1)return ['possessor'];
    // A form such as 'her' is a determiner only when the upstream syntax says so.
    const {wires}=parseSop(syntax);
    const uses=wires.filter(row=>row.type==='syntax.nominal'&&
       [...list(row.dependent),...list(row.determiner),row.head].some(term=>eq(term,marker)));
    if(uses.length!==1)return [];
    return eq(uses[0].head,marker)?['theme']:['possessor'];
}

function collect(wire,index,seen=new Set()) {
    if(!wire||seen.has(wire.id.$ref))return seen;
    seen.add(wire.id.$ref);
    for(const value of Object.values(wire).flatMap(list))
        if(value?.$ref&&value.$ref!==wire.id.$ref)collect(index.get(value.$ref),index,seen);
    return seen;
}

function sourceSubject(value,index,prior,project,syntax,text,lines) {
    if(typeof value==='string')
        return eq(value,prior.name)?'matched':'different';
    const node=index.get(value?.$ref);
    if(!query(node))return null;
    if(slots(node,['name'])&&list(node.name).length&&list(node.name).every(name=>typeof name==='string'))
        return eq(list(node.name).join(' '),prior.name)?'matched':'different';
    if(/^[a-z]+$/u.test(prior.noun??'')&&slots(node,['concept'])&&eq(node.concept,prior.noun)&&
        new RegExp('\\b(?:that|this)\\s+'+prior.noun+'\\b','iu').test(text)) {
        const witnesses=typeof syntax==='string'&&parseSop(syntax).wires.filter(row=>
            row.type==='syntax.nominal'&&eq(row.head,prior.noun)&&
            [...list(row.determiner),...list(row.dependent)].some(term=>['that','this'].includes(term?.toLowerCase?.())));
        if(witnesses?.length===1)return 'class-witness';
    }
    // Readers sometimes point an anaphor to an earlier property query rather than its owner.
    // Consume the entire old subtree only when the declared old field and its verified subject agree.
    const hasExactOwner=roles.some(role=>{
        const owner=node[role], named=index.get(owner?.$ref);
        return eq(owner,prior.name)||query(named)&&slots(named,['name'])&&eq(list(named.name).join(' '),prior.name);
    });
    if(!hasExactOwner)return null;
    const nested=collect(node,index);
    const subtree=[node.id.$ref,...[...nested].filter(id=>id!==node.id.$ref)]
        .map(id=>lines.get(id).sourceLine).join('\n');
    for(const receipt of prior.fields) {
        const echoed=project(subtree,receipt.text,{reference:prior.name});
        if(echoed?.profile?.name===prior.profile&&echoed.attribute===receipt.attribute&&eq(echoed.entity,prior.name))
            return 'verified-property-owner';
    }
    return null;
}

export function createCatalogContext({project,referenceGrammar}) {
    const forms=compileReferenceForms(referenceGrammar);
    let order, previous, offered, currentResolved;
    function resolve(input) {
        const {sop,text,syntax,catalogBinding}=input??{};
        const prior=previous;
        if(!prior||catalogBinding!==prior.turn+'_'+prior.id||typeof text!=='string'||text.length>600||
            !text.trim().endsWith('?'))return null;
        const markers=(text.toLowerCase().match(/\b[a-z]+\b/gu)??[]).filter(word=>forms.has(word));
        if(markers.length!==1)return null;
        const marker=markers[0], entry=forms.get(marker);
        const demonstrative=entry.roles.includes('demonstrative');
        const gendered=['f','m'].includes(entry.gender);
        if(demonstrative ? entry.number!=='sg':
            prior.kind==='human' ? !entry.refers.some(kind=>['f','m','any'].includes(kind)) :
            prior.kind!=='nonhuman'||!entry.refers.includes('thing'))return null;
        const checked=checkSemanticGoal(sop);
        if(!checked.ok||checked.wires.length>5)return null;
        const {wires}=parseSop(sop), [root]=wires;
        if(!query(root))return null;
        const index=new Map(wires.map(wire=>[wire.id.$ref,wire]));
        const lines=new Map(checked.wires.map(wire=>[wire.id,wire]));
        if(collect(root,index).size!==wires.length)return null;
        const candidates=[];
        for(const role of grammarRoles(marker,entry,syntax)) {
            const owner=root[role];
            if(!owner||Array.isArray(owner)||owner==='asked')continue;
            const evidence=sourceSubject(owner,index,prior,project,syntax,text,lines);
            if(!evidence)continue;
            if(demonstrative&&evidence!=='class-witness'||gendered&&!['matched','different'].includes(evidence))continue;
            let label='catalog_subject';
            while(index.has(label))label+='_';
            const name={id:{$ref:label},type:'semantic-goal.query',name:prior.name.split(/\s+/u)};
            const reachable=collect(root,index);
            const removed=owner?.$ref?collect(index.get(owner.$ref),index):new Set();
            const checkedRoot=lines.get(root.id.$ref);
            const boundRoot='@'+checkedRoot.id+' '+checkedRoot.type+' '+checkedRoot.slots.map(slot=>
                slot.key+'='+(slot.key===role?'$'+label:slot.raw)).join(' ');
            const boundSop=[boundRoot,...checked.wires.slice(1).filter(wire=>
                reachable.has(wire.id)&&!removed.has(wire.id)).map(wire=>wire.sourceLine),serializeCircuit([name])].join('\n');
            const projection=project(boundSop,text,{reference:prior.name});
            if(projection?.profile?.name!==prior.profile||!eq(projection.entity,prior.name)) continue;
            candidates.push({status:evidence==='different'||gendered&&prior.competing?'clarify':'bound',prior,projection,evidence,sop:boundSop});
        }
        return candidates.length===1?candidates[0]:null;
    }
    return Object.freeze({
        beginTurn(next) {
            if(order===next)return;
            previous=currentResolved?.turn===next-1?currentResolved:undefined;
            currentResolved=undefined;
            offered=undefined;
            order=next;
        },
        lower(sop,{text,syntax}={}) {
            if(!previous)return null;
            const input={sop,text,syntax:Array.isArray(syntax)?syntax.join('\n'):syntax??'',
                catalogBinding:previous.turn+'_'+previous.id};
            const bound=resolve(input);
            if(!bound)return null;
            offered=Object.freeze(input);
            return {status:'grounded',reference:true,intent:catalogContextIntent,
                requestText:cognitiveRequest(catalogContextIntent,input),
                evidence:{originalSemanticGoal:sop,retainedCatalog:{source:previous.citation.source,id:previous.id,
                    turn:previous.turn,projection:bound.evidence}}};
        },
        resolve(input) {
            if(!offered||Object.keys(offered).some(key=>offered[key]!==input[key]))return null;
            return resolve(input);
        },
        observe({turn,response,selectionEligible}={}) {
            const receipt=response?.observation, row=receipt?.value;
            if(!selectionEligible||order!==turn||response?.status!=='solved'||receipt?.status!=='ok'||
                receipt.epistemic!=='observed'||receipt.complete!==true||
                !response.result?.calls?.some(call=>call.handler===receipt.tool)||
                row?.values?.length!==1||row.citations?.length!==1)return;
            const spec=catalogFactSources[row.catalogProfile];
            const [citation]=row.citations;
            const retained=receipt.input?.catalogBinding?resolve(receipt.input):undefined;
            const grounded=retained?.projection??project(receipt.input?.sop,receipt.input?.text);
            if(!spec||!grounded||grounded.profile.name!==spec.name||grounded.attribute!==row.attribute||
                !eq(grounded.entity,row.entity?.name)&&!eq(grounded.entity,retained?.prior.name)||
                row.entity?.id!==citation.id||citation.source!==spec.source||
                citation.sourceRevision!==spec.revision||typeof citation.url!=='string')return;
            const field={attribute:row.attribute,text:receipt.input.text};
            const previousFields=previous?.profile===spec.name&&previous.id===row.entity.id ? previous.fields : [];
            currentResolved=Object.freeze({turn,id:row.entity.id,name:row.entity.name,profile:spec.name,
                kind:grounded.profile.subject_kind,noun:grounded.profile.reference_noun,citation:Object.freeze({...citation}),
                competing:previous?.kind==='human'&&grounded.profile.subject_kind==='human'&&previous.id!==row.entity.id,
                fields:Object.freeze([...previousFields,field].slice(-4))});
        }
    });
}

/** Use the upstream reading only for role ownership. The referenced record, its
 * freshness and the next provider are resolved by the native goal. */
export function createFocusedCatalogProjection({project,referenceGrammar,request,attributes}) {
    const forms=compileReferenceForms(referenceGrammar);
    return (sop,{text,syntax,turn}={})=>{
        if(!Number.isSafeInteger(turn)||turn<2||typeof text!=='string'||text.length>600||
            !text.trim().endsWith('?'))return null;
        const markers=(text.toLowerCase().match(/\b[a-z]+\b/gu)??[]).filter(word=>forms.has(word));
        if(markers.length!==1)return null;
        const marker=markers[0], grammar=forms.get(marker);
        if(grammar.roles.includes('demonstrative'))return null;
        const checked=checkSemanticGoal(sop);
        if(!checked.ok||checked.wires.length>4)return null;
        const {wires}=parseSop(sop), [root]=wires;
        if(!query(root))return null;
        const indexed=new Map(wires.map(wire=>[wire.id.$ref,wire]));
        if(collect(root,indexed).size!==wires.length)return null;
        const candidates=new Map();
        const syntaxText=Array.isArray(syntax)?syntax.join('\n'):syntax??'';
        for(const role of grammarRoles(marker,grammar,syntaxText)) {
            const attached=indexed.get(root[role]?.$ref);
            let name=typeof root[role]==='string'&&root[role]!=='asked'?root[role]:
                query(attached)&&slots(attached,['name'])?list(attached.name).join(' '):null;
            let reference, bound=sop;
            if(!name&&query(attached)) {
                const subtree=collect(attached,indexed), remaining=wires.slice(1).filter(row=>!subtree.has(row.id.$ref));
                const circuit=emitSemantic([attached,...[...subtree].slice(1).map(id=>indexed.get(id))]);
                reference=readFactualQuery(circuit);
                if(!reference)continue;
                name=reference.entity;
                const members=new Set(remaining.map(row=>row.id.$ref));
                let owner='focused_owner';
                while(indexed.has(owner))owner+='_';
                const ref={$ref:owner};
                const body=[{...root,[role]:ref},...remaining,
                    {id:ref,type:'semantic-goal.query',name:name.split(/\s+/u)}];
                // A shared reference cannot be pruned from another surviving slot.
                if(body.slice(0,-1).some(row=>Object.entries(row).some(([key,value])=>key!=='id'&&list(value).some(term=>
                    term?.$ref&&term.$ref!==owner&&!members.has(term.$ref)))))continue;
                bound=emitSemantic(body);
            }
            if(!name||name.split(/\s+/u).some(word=>forms.has(catalogName(word))))continue;
            const projected=project(bound,text,{reference:name});
            const kind=projected?.profile?.subject_kind;
            if(!projected||!eq(projected.entity,name)||
                (kind==='human'?!grammar.refers.some(kind=>['f','m','any'].includes(kind)):
                    kind!=='nonhuman'||!grammar.refers.includes('thing')))continue;
            const oldFields=reference?attributes.filter(field=>field.profile.$ref===projected.profile.id.$ref&&
                list(field.alias).some(alias=>[reference.attribute,reference.alternativeAttribute].includes(normalizeKey(alias)))):[];
            if(reference&&oldFields.length!==1)continue;
            const previousField=oldFields[0]?.field;
            candidates.set(JSON.stringify([name,projected.profile.name,projected.attribute,previousField]),{projected,previousField});
        }
        if(candidates.size!==1)return null;
        const [{projected:picked,previousField}]=candidates.values();
        return {requestText:request({name:picked.entity,attribute:picked.attribute,profile:picked.profile.name,turn,previousField}),
            evidence:{originalSemanticGoal:sop,catalogFocus:{owner:picked.entity,field:picked.attribute,requiredTurn:turn-1,
                ...(previousField&&{previousField})}}};
    };
}
