import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop, validateWires} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';

const fields = keys => Object.fromEntries(Object.entries(keys).map(([key,type])=>[key,{type,required:true}]));
const schema = {
    'workspace-read.category': {fields:fields({noun:'term',scope:'term',intent:'string',mode:'string'})},
    'workspace-read.filter': {fields:fields({category:'ref',term:'term',status:'string'})},
};
const list = value => value===undefined ? [] : [value].flat();
const lower = value => typeof value==='string' ? value.toLowerCase() : '';
const only = (wire,keys) => Boolean(wire) && Object.keys(wire).every(key=>['id','type',...keys].includes(key));
const allowed = (set,word) => set.has(lower(word));
const words = text => lower(text).match(/[\p{L}\p{N}]+/gu) ?? [];
const neutral = new Set(['the','a','an','all','this','our','current','present']);
const sources = new Set(['workspace','chat','conversation','session']);
const general = new Set(['in','within']);
const listVerbs = new Set(['list','show','display','enumerate','retrieve','find']);
const summaryVerbs = new Set(['summarize','recap']);
const summaryNouns = new Set(['summary','recap']);
const be = new Set(['be','am','is','are']);
const wh = new Set(['which','what','how many']);
const recordNeutral = new Set(['recorded','stored','current']);
const queryType = 'semantic-goal.query', taskType = 'semantic-goal.task';

function configurations(source,routingText,definitions){
    if (typeof source!=='string'||source.length>16_384||typeof routingText!=='string'||routingText.length>65_536) {
        throw TypeError('Expected bounded workspace read declarations');
    }
    const {wires}=parseSop(source);
    if(validateWires(wires,schema).length) throw TypeError('Invalid workspace read declarations');
    const routing=parseSop(routingText).wires;
    const declarations=new Map(routing.filter(wire=>wire.type==='routing.intent').map(wire=>[wire.name,wire.id.$ref]));
    const providers=new Map(definitions.map(tool=>[tool.name,tool]));
    const byId=new Map();
    const categories=new Map();
    for(const spec of wires.filter(wire=>wire.type==='workspace-read.category')) {
        const choices=routing.filter(effect=>effect.type==='routing.effect'&&effect.intent?.$ref===declarations.get(spec.intent))
            .map(effect=>providers.get(effect.tool));
        if(!choices.length||choices.some(tool=>tool?.kind!=='read')||!['records','summary'].includes(spec.mode)) {
            throw TypeError('Workspace intent requires declared read providers: '+spec.intent);
        }
        const category={...spec,scopes:new Set(list(spec.scope)),statuses:new Map(),tool:choices[0].name,
            acceptsStatus:choices.every(tool=>tool.inputFields.some(field=>field.name==='status'&&field.datatype==='string'))};
        byId.set(spec.id.$ref,category);
        for(const noun of list(spec.noun)){
            if(categories.has(noun)) throw TypeError('Duplicate workspace record category: '+noun);
            categories.set(noun,category);
        }
    }
    for(const row of wires.filter(wire=>wire.type==='workspace-read.filter')){
        const category=byId.get(row.category.$ref);
        if(!category?.acceptsStatus) throw TypeError('Invalid native workspace status contract');
        for(const term of list(row.term)){
            if(category.statuses.has(term)) throw TypeError('Duplicate workspace status alias: '+term);
            category.statuses.set(term,row.status);
        }
    }
    return categories;
}

function semanticMeaning(checked,categories){
    const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const root=byId.get(checked.root);
    if(![queryType,taskType].includes(root.type))return null;
    const used=new Set([root.id]);
    const byRef=slot=>byId.get(slot.value?.$ref);
    const verb=root.attrs.concept;
    const summary=summaryVerbs.has(verb);
    const fetched=listVerbs.has(verb);
    const existential=verb==='be'&&root.type===queryType;
    const role=summary||fetched?'theme':existential?'agent':null;
    const item=role?byRef(root.slots.find(slot=>slot.key===role)??{}):root;
    let scope=false, count=false, status=null;
    if(!item)return null;
    const category=categories.get(item.attrs.concept);
    if(!category||summary!==(category.mode==='summary')||(item===root&&root.type!==queryType))return null;
    used.add(item.id);
    function isScope(slot){
        const node=byRef(slot);
        if(!node)return category.scopes.has(slot.value);
        if(!category.scopes.has(node.attrs.concept)||!node.slots.every(field=>field.key==='concept'||
            field.key==='inferred'||field.key==='property'&&allowed(neutral,field.value)||
            field.key==='possessor'&&field.kind==='atom'&&field.value==='user'))return false;
        used.add(node.id);
        return true;
    }
    function accepts(slot,wire){
        const {key,value,kind}=slot;
        if(['concept','inferred'].includes(key))return true;
        if(wire===root&&key===role)return byRef(slot)===item;
        if(wire===root&&key==='agent')return kind==='atom'&&value==='assistant';
        if(key==='tense')return value==='present';
        if(key==='location'||key==='whole'||category.mode==='summary'&&key==='possessor'&&kind==='ref'){
            if(!isScope(slot))return false;
            scope=true;
            return true;
        }
        if(wire===item&&key==='possessor'&&category.mode==='summary'&&kind==='atom'&&value==='user')return true;
        if(wire===item&&key==='quantity'&&kind==='atom'){
            if(value==='asked'){count=true;return category.mode==='records';}
            return ['several','all'].includes(value);
        }
        if(wire===item&&key==='property'&&kind==='string'){
            if(category.scopes.has(value)){scope=true;return true;}
            const mapped=category.statuses.get(value);
            if(mapped&&(!status||mapped===status)){status=mapped;return true;}
            return recordNeutral.has(value);
        }
        return false;
    }
    if(![...new Set([root,item])].every(wire=>wire.slots.every(slot=>accepts(slot,wire)))||used.size!==checked.wires.length) return null;
    if(category.mode==='summary'&&item.attrs.concept!=='history')scope=true;
    return scope ? {category,status,count} : null;
}

function readSyntax(syntax) {
    if (!Array.isArray(syntax) || syntax.length !== 1 || typeof syntax[0] !== 'string' ||
        syntax[0].length > 8192) return null;
    try { return parseSop(syntax[0]).wires; } catch { return null; }
}

// A primary reading may leave out a source restriction. Treat an explicit foreign
// relation, negation, or independent clause as a veto, even before repair.
function syntaxVeto(wires, meaning) {
    if (!wires) return false;
    const clauses=wires.filter(wire=>wire.type==='syntax.clause');
    if (clauses.length!==1 || clauses[0].negation) return true;
    const byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
    return wires.some(wire=>{
        if(wire.type!=='syntax.relation')return false;
        const target=byId.get(wire.to?.$ref);
        const marker=lower(wire.marker);
        if(general.has(marker))return !meaning.category.scopes.has(lower(target?.head));
        return !(marker==='of'&&meaning.category.mode==='summary'&&
            (meaning.category.scopes.has(lower(target?.head))||lower(target?.head)==='history'));
    });
}

function syntaxMeaning(wires,categories,text){
    if(!wires)return null;
    const byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
    const get=ref=>byId.get(ref?.$ref);
    const clause=wires.find(wire=>wire.type==='syntax.clause');
    if(!only(clause,['form','verb','auxiliary','subject','complement','modifier']))return null;
    const imperative=clause.form==='imperative', interrogative=clause.form==='interrogative';
    const modifiers=list(clause.modifier).map(lower).filter(word=>word!=='please');
    if((!imperative&&!interrogative)||(!interrogative&&modifiers.length))return null;
    const verb=lower(clause.verb);
    const aux=lower(clause.auxiliary);
    const complements=list(clause.complement).map(get);
    const normal=imperative&&(listVerbs.has(verb)||summaryVerbs.has(verb))&&complements.length===1;
    const give=imperative&&verb==='give'&&complements.length===2&&lower(complements[0]?.head)==='me'&&
        only(complements[0],['head'])&&summaryNouns.has(lower(complements[1]?.head));
    const used=new Set([clause]);
    const relations=wires.filter(wire=>wire.type==='syntax.relation');
    const edges=(node,markers)=>relations.filter(wire=>only(wire,['marker','from','to'])&&
        get(wire.from)===node&&markers.has(lower(wire.marker)));
    let item=interrogative?get(clause.subject):normal?complements[0]:give?complements[1]:null;
    if(!only(item,['head','dependent'])||item.type!=='syntax.nominal')return null;
    used.add(item);
    if(give){
        if(!list(item.dependent).every(word=>allowed(neutral,word)))return null;
        used.add(complements[0]);
        const links=edges(item,new Set(['of']));
        if(links.length!==1)return null;
        used.add(links[0]);
        item=get(links[0].to);
        if(!only(item,['head','dependent'])||item.type!=='syntax.nominal')return null;
        used.add(item);
    }
    const category=categories.get(lower(item.head));
    if(!category||((give||summaryVerbs.has(verb))!==(category.mode==='summary')))return null;
    const determinants=list(item.dependent).flatMap(words);
    const marker=determinants.slice(0,2).join(' ')==='how many'?'how many':determinants[0];
    if(interrogative&&(!wh.has(marker)||complements.length>0||!be.has(aux||verb)))return null;
    const qualifiers=interrogative?determinants.slice(marker==='how many'?2:1):determinants;
    let status=null, scope=category.mode==='summary'&&category.scopes.has(lower(item.head));
    const containsStatus=term=>category.statuses.get(term);
    if(modifiers.length>1||modifiers.some(term=>!containsStatus(term)))return null;
    qualifiers.push(...modifiers);
    if(interrogative&&aux&&!be.has(verb))qualifiers.push(verb);
    for(const qualifier of qualifiers){
        if(category.scopes.has(qualifier))scope=true;
        else if(containsStatus(qualifier)&&(!status||status===containsStatus(qualifier)))status=containsStatus(qualifier);
        else if(!neutral.has(qualifier)&&!(qualifier==='only'&&qualifiers.some(containsStatus))&&!recordNeutral.has(qualifier))return null;
    }
    for(const node of [item,clause]){
        for(const relation of edges(node,category.mode==='summary'?new Set([...general,'of']):general)){
            const endpoint=get(relation.to);
            if(!only(endpoint,['head','dependent'])||endpoint.type!=='syntax.nominal'||!category.scopes.has(lower(endpoint.head))||
                !list(endpoint.dependent).every(word=>allowed(neutral,word)))return null;
            used.add(relation);
            used.add(endpoint);
            scope=true;
        }
    }
    if(!scope||used.size!==wires.length)return null;
    // Require lexical coverage too. A complete-looking syntax circuit may omit a scope restriction.
    const remaining=words(text);
    const witnessed=wires.flatMap(wire=>[
        ...list(wire.head),...list(wire.dependent),...list(wire.verb),...list(wire.auxiliary),...list(wire.modifier),...list(wire.marker)
    ].flatMap(words));
    if(remaining.sort().join(' ')!==witnessed.sort().join(' '))return null;
    return {category,status,count:marker==='how many'};
}

export function createWorkspaceReadProjector({source,routingText,definitions}){
    const categories=configurations(source,routingText,definitions);
    return (reading,{text,mode='tolerant'}={})=>{
        if(typeof text!=='string'||!text.trim()||text.length>512||reading?.error||!Array.isArray(reading?.unread)||
            reading.unread.length!==0||reading.goals?.length!==1) return null;
        const sop=reading.goals[0]?.sop;
        if(typeof sop!=='string'||sop.length>8192)return null;
        const checked=checkSemanticGoal(sop);
        if(!checked.ok||![queryType,taskType].includes(checked.wires[0]?.type)||
            checked.wires.some(wire=>wire.slots.some(slot=>
                ['depends','given','condition','concession','exception','either','modality'].includes(slot.key)||
                slot.key==='polarity'&&slot.value==='negative'))) return null;
        const primary=semanticMeaning(checked,categories);
        const syntax=mode==='strict'?null:readSyntax(reading.syntax);
        if(primary&&syntaxVeto(syntax,primary))return null;
        const corroborated=syntaxMeaning(syntax,categories,text);
        if(primary&&corroborated&&(primary.category!==corroborated.category||
            primary.status&&primary.status!==corroborated.status||primary.count&&!corroborated.count))return null;
        const selected=primary??corroborated;
        if(!selected)return null;
        // The original circuit must independently identify the requested category.
        if(!primary){
            const root=checked.wires.find(wire=>wire.id===checked.root);
            const verb=root.attrs.concept;
            const readAction=listVerbs.has(verb)||summaryVerbs.has(verb)||
                verb==='give'&&selected.category.mode==='summary';
            if(root.type===taskType&&!readAction)return null;
            if(!checked.wires.some(wire=>categories.get(wire.attrs.concept)===selected.category))return null;
        }
        const {category}=selected;
        const surface=words(text);
        if(!surface.some(word=>category.scopes.has(word)))return null;
        const status=selected.status||corroborated?.status;
        const statedStatuses=new Set(surface.map(word=>category.statuses.get(word)).filter(Boolean));
        if((status&&!statedStatuses.has(status))||[...statedStatuses].some(stated=>stated!==status))return null;
        const count=selected.count||corroborated?.count;
        if(!count&&surface.some((word,index)=>word==='how'&&surface[index+1]==='many'))return null;
        const recovered=!primary||(!primary.status&&status)||(!primary.count&&count);
        const input={...(status&&{status}),...(category.mode==='summary'&&{limit:1000})};
        return {status:'grounded',intent:category.intent,tool:category.tool,
            requestText:cognitiveRequest(category.intent,input),skill:'workspace-read',
            evidence:{originalSemanticGoal:sop,projection:recovered?'syntax-corroborated':'semantic',
                ...(count&&{requestedView:'count'}),...(recovered&&{syntax:reading.syntax[0]})}};
    };
}
