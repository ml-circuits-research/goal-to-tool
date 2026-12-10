import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {evidenceTools,searchTool,extractTool} from '../evidence-qa/index.mjs';
import {publicQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {checkPassageRelation} from '../evidence-qa/relation-verification.mjs';

const intent='answer.remembered-article';
const lookup='knowledge.retrieve-remembered-article';
const extract='knowledge.extract-remembered-article';
export const verifyRememberedArticle='knowledge.verify-remembered-article';
const overview='knowledge.lookup-topic-overview';
const called=new Set([overview,verifyRememberedArticle]);
const wh=/^(?:who|whom|what|when|where|which|how)\b/iu;
const allowed=new Set(['concept','tense','aspect','polarity','agent','theme','time','location','recipient','possessor','property','source','destination']);
const norm=value=>String(value??'').normalize('NFC').toLowerCase().trim();
const words=text=>norm(text).match(/[\p{L}\p{M}\p{N}]+/gu)??[];
const fieldsAre=(row,keys)=>Object.keys(row).every(key=>['id','type',...keys].includes(key));
const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const invalid=(message,status='invalid')=>result({},message,{status,epistemic:'summary'});
const article=(value)=>value && typeof value.id==='string' && value.id.length<=256 &&
    typeof value.title==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ’'(),.-]{0,110}$/u.test(value.title) &&
    typeof value.url==='string' && value.url.startsWith('https://') &&
    typeof value.source==='string' && value.sourceType!=='user' &&
    typeof value.text==='string' && value.text.length>0 && value.text.length<=12000 &&
    Number.isInteger(value.start) && Number.isInteger(value.end) &&
    value.start>=0 && value.end>value.start && value.end<=value.text.length;

function project(sop,text,syntax,source) {
    if (typeof text!=='string' || !wh.test(text.trim()) || !text.trim().endsWith('?') ||
        typeof sop!=='string' || typeof syntax!=='string' || syntax.length>6000 ||
        /[;:\n.!?]\s*\S|["“”]|\b(?:not|never|without|except|if|unless|or|and|currently|today)\b/iu.test(text)) return null;
    const references=[...text.matchAll(/\bits?\b/giu)];
    if (references.length!==1) return null;
    const possessive=norm(references[0][0])==='its';
    const checked=checkSemanticGoal(sop);
    const [head,referent]=checked.wires;
    const name=source.title.replace(/\s+\([^()]+\)$/u,'');
    if (!checked.ok || checked.wires.length>2 || head.type!=='semantic-goal.query' ||
        typeof head.attrs.concept!=='string' ||
        head.slots.some(slot=>!allowed.has(slot.key)) ||
        new Set(head.slots.map(slot=>slot.key)).size!==head.slots.length) return null;
    const agrees=label=>[source.title,name].some(candidate=>norm(label)===norm(candidate));
    const resolved=referent && referent.slots.length && referent.slots.every(slot=>slot.key==='name'&&slot.kind==='string') &&
        agrees(referent.slots.map(slot=>slot.value).join(' '));
    if (referent && (referent.type!=='semantic-goal.query' || !resolved && (referent.slots.length!==2 ||
        referent.attrs.animacy!=='nonhuman' || referent.attrs.quantity!==1))) return null;
    const roles=possessive?['possessor']:['theme','agent'];
    const binding=head.slots.filter(slot=>roles.includes(slot.key) && (referent ?
        slot.kind==='ref'&&slot.value.$ref===referent.id :
        slot.kind==='string' && agrees(slot.value)));
    if (binding.length!==1) return null;
    const asked=head.slots.filter(slot=>slot.kind==='atom' && slot.value==='asked' && slot.key!=='polarity');
    if (!possessive && asked.length!==1 || possessive && asked.length>1 ||
        head.slots.some(slot=>!['concept','tense','aspect','polarity','property',binding[0].key,...asked.map(row=>row.key)].includes(slot.key)))
        return null;
    const {wires}=parseSop(syntax);
    const clauses=wires.filter(wire=>wire.type==='syntax.clause' && wire.form==='interrogative');
    if (clauses.length!==1 || wires.some(wire=>!['syntax.clause','syntax.nominal'].includes(wire.type))) return null;
    const [clause]=clauses, nominals=wires.filter(wire=>wire.type==='syntax.nominal');
    if (!fieldsAre(clause,['form','verb','auxiliary','subject','complement','modifier']) ||
        nominals.some(row=>!fieldsAre(row,['head','dependent']))) return null;
    const questionWord=norm(wh.exec(text.trim())[0]);
    const questionRole={who:'agent',whom:'agent',where:'location',when:'time'}[questionWord];
    if (questionRole && asked[0]?.key!==questionRole) return null;
    const candidates=nominals.filter(row=>possessive ? list(row.dependent).length===1 && norm(row.dependent)==='its'
        : norm(row.head)==='it' && row.dependent===undefined);
    if (candidates.length!==1 || clause.negation!==undefined || clause.coordination!==undefined ||
        ![clause.subject,clause.complement].flatMap(list).some(ref=>ref?.$ref===candidates[0].id.$ref)) return null;
    const others=nominals.filter(row=>row!==candidates[0]);
    if (others.some(row=>norm(row.head)!==questionWord || row.dependent!==undefined) ||
        others.length+(list(clause.modifier).length===1&&norm(clause.modifier)===questionWord?1:0)!==1 ||
        list(clause.modifier).some(word=>norm(word)!==questionWord)) return null;
    if (binding[0].key==='agent' && clause.subject?.$ref!==candidates[0].id.$ref) return null;
    const used=wires.flatMap(row=>Object.entries(row).flatMap(([key,value])=>
        key==='type'||key==='form'?[]:list(value).flatMap(item=>typeof item==='string'?words(item):[])));
    if (JSON.stringify(used.sort())!==JSON.stringify(words(text).sort())) return null;
    const pronoun=references[0];
    const rewritten=text.slice(0,pronoun.index)+name+(possessive?"'s":'')+text.slice(pronoun.index+pronoun[0].length);
    const bound=referent ? head.sourceLine+'\n'+serializeCircuit([{id:{$ref:referent.id},type:referent.type,name:name.split(/\s+/u)}]) : sop;
    const input={text:rewritten,sop:bound,syntax};
    return publicQuestion(input)?input:null;
}

export function createRememberedArticle() {
    let retained, current, turn=0;
    const state={
        beginTurn(order) {
            turn=order;
            current=retained?.turn===order-1?retained.source:undefined;
            retained=undefined;
        },
        observe({response,turn:observedTurn,selectionEligible}={}) {
            const observed=response?.observation;
            const citations=observed?.value?.citations;
            if (!selectionEligible || observedTurn!==turn || response?.status!=='solved' ||
                observed?.status!=='ok' || observed.epistemic!=='observed' || !observed.complete || !called.has(observed.tool) ||
                citations?.length!==1 || !article(citations[0]) ||
                !response.result?.calls?.some(call=>call.handler===observed.tool) ||
                observed.tool===overview && observed.value.title!==citations[0].title) return;
            const {start,end,...source}=citations[0];
            retained={turn,source:Object.freeze({...source})};
        },
        resolve(id) {return current?.id===id?current:undefined;},
        ground(sop,{text,syntax}={}) {
            if (!current || !Array.isArray(syntax) || syntax.length!==1) return null;
            let bound;
            try {bound=project(sop,text,syntax[0],current);} catch {return null;}
            if (!bound) return null;
            return {status:'grounded',reference:true,intent,requestText:cognitiveRequest(intent,{
                articleId:current.id,sop,text,syntax:syntax[0]
            }),evidence:{originalSemanticGoal:sop,retainedArticle:{id:current.id,title:current.title,url:current.url},bound}};
        }
    };
    return Object.freeze(state);
}

export const rememberedArticleTools=[searchTool,extractTool,verifyTool].map((tool,index)=>{
    const base=evidenceTools.find(row=>row.name===tool);
    return {...base,name:[lookup,extract,verifyRememberedArticle][index],
        inputFields:[...base.inputFields.filter(row=>!['sourceId','originalGoals'].includes(row.name)),field('articleId','string')],
        dependencies:index===0?[]:index===1?[{tool:lookup,as:'retrieval'}]:
            [{tool:lookup,as:'retrieval'},{tool:extract,as:'proposal'}],
        async run(input,context) {
            const source=context.rememberedArticle?.resolve(input.articleId);
            let bound;
            try {bound=source&&project(input.sop,input.text,input.syntax,source);} catch { /* Unusable syntax */ }
            if (!bound) return invalid('There is no confirmed article for this question.');
            if (index>0 && (context.evidence?.retrieval?.passages?.length!==1 ||
                context.evidence.retrieval.passages[0].id!==source.id ||
                context.evidence.retrieval.passages[0].text!==source.text))
                return invalid('The retrieved article does not match the confirmed source.');
            if (index===2) {
                const proposal=context.evidence?.proposal;
                if (!proposal || proposal.passageId!==source.id ||
                    checkPassageRelation(bound,source,proposal,{requireOwner:true}).status!=='supported')
                    return invalid('The confirmed article did not verify the requested fact.','not-found');
            }
            return base.run(bound,{...context,passageSearch:async()=>({
                async search(){return {passages:[source],complete:true};}
            })});
        }
    };
});
