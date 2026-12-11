import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop, validateWires} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';

const fields = keys => Object.fromEntries(Object.entries(keys).map(([key,type])=>[key,{type,required:true}]));
const schema = {
    'workspace-read.category': {fields:fields({noun:'term',scope:'term',intent:'string',mode:'string'})},
    'workspace-read.filter': {fields:{...fields({category:'ref',term:'term',status:'string'}),predicate:{type:'term'}}},
    'workspace-read.scope': {fields:fields({noun:'term',relation:'term',owner:'term',recipient:'term'})},
    'workspace-read.view': {fields:{...fields({category:'ref',kind:'string'}),field:{type:'term'}}},
    'workspace-read.descriptor': {fields:fields({category:'ref',concept:'term'})},
};
const list = value => value===undefined ? [] : [value].flat();
const lower = value => typeof value==='string' ? value.toLowerCase() : '';
const only = (wire,keys) => Boolean(wire) && Object.keys(wire).every(key=>['id','type',...keys].includes(key));
const allowed = (set,word) => set.has(lower(word));
const words = text => lower(text).match(/[\p{L}\p{N}]+/gu) ?? [];
const neutral = new Set(['the','a','an','all','this','our','my','current','present']);
const sources = new Set(['workspace','chat','conversation','session']);
const general = new Set(['in','within']);
const safeField=new Set(['id','identity','text','status','turn','requested','value']);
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
    const scopes=new Map();
    for(const spec of wires.filter(wire=>wire.type==='workspace-read.category')) {
        const choices=routing.filter(effect=>effect.type==='routing.effect'&&effect.intent?.$ref===declarations.get(spec.intent))
            .map(effect=>providers.get(effect.tool));
        if(!choices.length||choices.some(tool=>tool?.kind!=='read')||!['records','summary'].includes(spec.mode)) {
            throw TypeError('Workspace intent requires declared read providers: '+spec.intent);
        }
        const category={...spec,scopes:new Set(list(spec.scope)),statuses:new Map(),predicates:new Map(),descriptors:new Set(),
            scopeSpecs:scopes,views:new Map(),providers:choices.map(tool=>tool.name),tool:choices[0].name,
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
        for(const predicate of list(row.predicate)) {
            if(category.predicates.has(predicate))throw TypeError('Duplicate workspace state predicate');
            category.predicates.set(predicate,row.status);
        }
    }
    for(const row of wires.filter(wire=>wire.type==='workspace-read.scope')) {
        for(const noun of list(row.noun)) {
            if(scopes.has(noun)||!sources.has(noun)||list(row.owner).some(role=>role!=='user')||
                list(row.recipient).some(role=>role!=='user')) throw TypeError('Unsupported workspace authority');
            scopes.set(noun,{relations:new Set(list(row.relation)),owners:new Set(list(row.owner)),recipients:new Set(list(row.recipient))});
        }
    }
    for(const row of wires.filter(wire=>wire.type==='workspace-read.descriptor')) {
        const category=byId.get(row.category.$ref);
        if(!category||category.mode!=='records') throw TypeError('Invalid descriptor category');
        for(const concept of list(row.concept))category.descriptors.add(concept);
    }
    for(const row of wires.filter(wire=>wire.type==='workspace-read.view')) {
        const category=byId.get(row.category.$ref), keys=list(row.field);
        if(!category||category.views.has(row.kind)||!['rows','count','status-summary'].includes(row.kind)||
            keys.some(key=>!safeField.has(key))||((row.kind==='rows')!==Boolean(keys.length))||
            (row.kind==='status-summary')!==(category.mode==='summary')) throw TypeError('Invalid workspace result view');
        category.views.set(row.kind,keys);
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
    const fetched=listVerbs.has(verb), summarizing=summaryVerbs.has(verb);
    const existential=verb==='be'&&root.type===queryType;
    const theme=byRef(root.slots.find(slot=>slot.key==='theme')??{});
    const desired=theme&&categories.get(theme.attrs.concept);
    const state=desired?.predicates.get(verb);
    const nominal=verb==='summary'?root:verb==='give'&&theme?.attrs.concept==='summary'?theme:null;
    const summaryScope=nominal&&byRef(nominal.slots.find(slot=>slot.key==='possessor')??{});
    const role=fetched||summarizing||state?'theme':existential?'agent':null;
    const item=summaryScope??(role?byRef(root.slots.find(slot=>slot.key===role)??{}):root);
    const category=categories.get(item?.attrs.concept);
    const summary=summarizing||Boolean(nominal);
    if(!category||summary!==(category.mode==='summary')||(!summary&&item===root&&root.type!==queryType)||
        state&&root.type!==queryType) return null;
    let scope=undefined, count=false, status=state??null;
    used.add(item.id);
    function markScope(noun,owner) {
        if(!category.scopes.has(noun)||scope&&scope.noun!==noun) return false;
        scope={noun,owner:owner??scope?.owner};
        return true;
    }
    function scopeNode(node) {
        const noun=node?.attrs.concept;
        const policy=category.scopeSpecs.get(noun);
        if(!category.scopes.has(noun)||node.type!==queryType||!node.slots.every(field=>field.key==='concept'||
            field.key==='inferred'||field.key==='relation'&&policy?.relations.has(field.value)||
            field.key==='property'&&allowed(neutral,field.value)||
            field.key==='possessor'&&field.kind==='atom'&&(policy?.owners.has(field.value)??field.value==='user'))) return false;
        used.add(node.id);
        return markScope(noun,node.attrs.possessor);
    }
    const isScope=slot=>slot.kind==='ref'?scopeNode(byRef(slot)):slot.kind==='string'&&markScope(slot.value);
    const stateValue=value=>{
        if(!value||status&&status!==value)return false;
        status=value;
        return true;
    };
    function descriptor(node) {
        if(node?.type!==queryType||used.has(node.id)) return false;
        const concept=node.attrs.concept,predicate=category.predicates.get(concept);
        if(!predicate&&!category.descriptors.has(concept)) return false;
        if(!node.slots.every(slot=>slot.key==='concept'||slot.key==='tense'&&slot.value==='present'||
            predicate&&slot.key==='theme'&&byRef(slot)===item||
            ['location','source','whole'].includes(slot.key)&&isScope(slot))) return false;
        used.add(node.id);
        return !predicate||stateValue(predicate);
    }
    function accepts(slot,wire) {
        const {key,value,kind}=slot;
        if(['concept','inferred'].includes(key))return true;
        if(wire===root&&key===role)return byRef(slot)===item;
        if(wire===root&&key==='agent')return kind==='atom'&&value==='assistant';
        if(wire===root&&['beneficiary','recipient'].includes(key))
            return kind==='atom'&&category.scopeSpecs.size>0&&value==='user';
        if(key==='tense')return value==='present';
        if(key==='time')return category.views.size>0&&kind==='string'&&['now','currently'].includes(value);
        if(['location','whole'].includes(key)||key==='source'&&category.scopeSpecs.size)
            return isScope(slot);
        if(wire===item&&key==='quantity'&&kind==='atom'){
            if(value==='asked'){count=true;return category.mode==='records';}
            return ['several','all'].includes(value);
        }
        if(wire===item&&key==='property') {
            if(kind==='ref')return descriptor(byRef(slot));
            if(kind!=='string')return false;
            if(category.scopes.has(value))return markScope(value);
            return category.statuses.has(value)?stateValue(category.statuses.get(value)):recordNeutral.has(value);
        }
        return false;
    }
    if(nominal) {
        if(!category.views.has('status-summary')||!nominal.slots.every(slot=>slot.key==='concept'||
            slot.key==='property'&&slot.value==='status'||slot.key==='possessor'&&byRef(slot)===item)||
            nominal.attrs.property!=='status'||!scopeNode(item))return null;
        used.add(nominal.id);
        if(nominal!==root&&!root.slots.every(slot=>slot.key==='theme'&&byRef(slot)===nominal||accepts(slot,root)))return null;
    } else if(summary&&category.scopeSpecs.has(item.attrs.concept)&&item!==root) {
        if(!scopeNode(item)||!root.slots.every(slot=>accepts(slot,root)))return null;
    } else if(![...new Set([root,item])].every(wire=>wire.slots.every(slot=>accepts(slot,wire))))return null;
    if(used.size!==checked.wires.length)return null;
    if(summary&&item.attrs.concept!=='history'&&!scope)markScope(item.attrs.concept);
    if(!scope)return null;
    const recipients=partsOf(root,['recipient','beneficiary']);
    if(recipients.some(slot=>!((category.scopeSpecs.get(scope.noun)?.recipients)?.has(slot.value))))return null;
    return {category,status,count,scope,recipient:recipients[0]?.value};
}
const partsOf=(wire,roles)=>wire.slots.filter(slot=>roles.includes(slot.key));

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
        const noun=lower(target?.head);
        if(general.has(marker)||meaning.category.scopeSpecs.get(noun)?.relations.has(marker))
            return !meaning.category.scopes.has(noun)||list(target?.dependent).some(word=>!allowed(neutral,word)&&lower(word)!=='my');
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
    const witnessed=syntaxTokens(wires);
    if(remaining.sort().join(' ')!==witnessed.sort().join(' '))return null;
    return {category,status,count:marker==='how many'};
}
function syntaxTokens(wires) {
    return wires.flatMap(wire=>[
        ...list(wire.head),...list(wire.dependent),...list(wire.verb),...list(wire.auxiliary),...list(wire.modifier),...list(wire.marker)
    ].flatMap(words));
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
        if(category.views.size&&(surface.some(word=>['other','another','external','shared','foreign','yesterday',
            'tomorrow','last','previous','and','or','without','except'].includes(word))||
            syntax&&surface.slice().sort().join(' ')!==syntaxTokens(syntax).sort().join(' ')))return null;
        if(!surface.some(word=>category.scopes.has(word)))return null;
        const status=selected.status||corroborated?.status;
        const statedStatuses=new Set(surface.map(word=>category.statuses.get(word)).filter(Boolean));
        if((status&&!statedStatuses.has(status))||[...statedStatuses].some(stated=>stated!==status))return null;
        const count=selected.count||corroborated?.count;
        if(!count&&surface.some((word,index)=>word==='how'&&surface[index+1]==='many'))return null;
        const recovered=!primary||(!primary.status&&status)||(!primary.count&&count);
        const kind=category.mode==='summary'?'status-summary':count?'count':'rows';
        const view=category.views.has(kind)&&{kind,fields:category.views.get(kind),providers:category.providers,status};
        const input={...(status&&{status}),...((category.mode==='summary'||view&&count)&&{limit:1000})};
        return {status:'grounded',intent:category.intent,tool:category.tool,
            requestText:cognitiveRequest(category.intent,input),skill:'workspace-read',
            evidence:{originalSemanticGoal:sop,projection:recovered?'syntax-corroborated':'semantic',
                ...(count&&{requestedView:'count'}),...(view&&{view,scope:selected.scope,recipient:selected.recipient??null}),
                ...(recovered&&{syntax:reading.syntax[0]})}};
    };
}

export function describeWorkspaceView(plan,response) {
    const view=plan.evidence?.view;
    if(plan.skill!=='workspace-read'||!view)return undefined;
    const receipt=response.observation;
    if(response.status!=='solved'||receipt?.status==='partial')return undefined;
    const fail='I could not verify the requested workspace view.';
    if(!view.providers.includes(receipt?.tool)||
        receipt.status!=='ok'||receipt.complete!==true||receipt.usable!==true) return fail;
    const result=receipt.value;
    if(!result||typeof result!=='object'||Array.isArray(result))return undefined;
    const accepted=['observed','entailed'].includes(receipt.epistemic)||
        view.kind==='status-summary'&&receipt.epistemic==='summary';
    if(!accepted)return fail;
    if(view.kind==='status-summary') {
        const {turns,statusCounts}=result;
        const counts=Object.entries(statusCounts??{});
        if(!Number.isSafeInteger(turns)||turns<0||
            counts.some(([status,count])=>!/^[-a-z_]+$/u.test(status)||!Number.isSafeInteger(count)||count<0)||
            counts.reduce((n,[,count])=>n+count,0)!==turns) return fail;
        return 'Execution status summary: '+turns+(turns===1?' turn':' turns')+
            (counts.length?' · '+counts.map(([status,count])=>count+' '+status.replaceAll('_',' ')).join(' · '):'')+'.';
    }
    const {rows,total,offset,nextOffset}=result;
    if(!Number.isSafeInteger(total)||total<0||!Array.isArray(rows)||rows.length!==total||offset!==0||nextOffset!==-1||
        (receipt.input?.status??null)!==(view.status??null)||
        view.status&&rows.some(row=>row.status!==view.status)) return fail;
    const header=total+(total===1?' matching record.':' matching records.');
    if(view.kind==='count') return header;
    const rendered=rows.map(row=>view.fields.map(key=>{
        const value=row[key];
        if(key==='value')return value!==undefined?JSON.stringify(value):null;
        if(key==='turn')return Number.isSafeInteger(value)?'Turn '+value:null;
        return typeof value==='string'?value:null;
    }));
    if(rendered.some(row=>row.includes(null)))return fail;
    return [header,...rendered.map(row=>row.join(' · '))].join('\n');
}
