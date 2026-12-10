import {parseSop} from '../../lib/sop.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {release} from './release.mjs';

export const schemaVocabularyTool='schema-vocabulary.read';
export const schemaVocabularyIntent='answer.schema-vocabulary';
const source=value=>typeof value==='string'&&value.toLowerCase()==='schema.org';
const identifier=value=>typeof value==='string'&&/^(?:[a-z][a-z0-9.-]*:)?[a-z0-9_.-]{1,160}$/iu.test(value);
const only=(wire,fields)=>wire.slots.every(slot=>fields.includes(slot.key));
const readText=/^.*\b(?:not|never|without|except|unless|if|or)\b|n['’]t\b/iu;

export function groundSchemaVocabulary(sop,{text,syntax}={}) {
    if(typeof sop!=='string'||sop.length>2048||typeof text!=='string'||readText.test(text)||
        !Array.isArray(syntax)||syntax.length!==1) return null;
    const checked=checkSemanticGoal(sop);
    const [root,item]=checked.wires;
    if(!checked.ok||root?.type!=='semantic-goal.query'||checked.wires.length>2) return null;
    let shapes;
    try {shapes=parseSop(syntax[0]).wires;} catch {return null;}
    const clauses=shapes.filter(wire=>wire.type==='syntax.clause');
    if(clauses.length!==1||clauses[0].negation||shapes.some(wire=>!['syntax.nominal','syntax.clause','syntax.relation'].includes(wire.type))) return null;
    let term, operation='lookup';
    if(!item&&only(root,['name','location'])&&source(root.attrs.location)&&clauses[0].form==='interrogative')
        term=root.attrs.name;
    else if(!item&&only(root,['concept','tense','agent','theme','topic'])&&root.attrs.concept==='say'&&
        root.attrs.tense==='present'&&source(root.attrs.agent)&&root.attrs.theme==='asked'&&clauses[0].form==='interrogative')
        term=root.attrs.topic;
    else if(item?.type==='semantic-goal.query'&&only(root,['concept','agent','theme','location'])&&root.attrs.concept==='list'&&
        root.attrs.agent==='assistant'&&root.attrs.theme?.$ref===item.id&&source(root.attrs.location)&&
        clauses[0].form==='imperative'&&only(item,['concept','quantity','possessor'])&&item.attrs.quantity==='several'&&
        ['property','ancestor'].includes(item.attrs.concept)) {
        term=item.attrs.possessor;
        operation=item.attrs.concept==='property'?'properties':'ancestors';
    }
    if(!identifier(term)) return null;
    const lexical=value=>String(value).normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}_.:-]+/gu)??[];
    const entries=value=>value===undefined?[]:[value].flat();
    const captured=shapes.flatMap(wire=>['head','dependent','marker','verb','auxiliary']
        .flatMap(key=>entries(wire[key]).flatMap(lexical)));
    if(captured.sort().join(' ')!==lexical(text.replace(/[?.!]$/u,'')).sort().join(' ')||
        !captured.includes(term.toLowerCase())||!captured.includes('schema.org')) return null;
    return {status:'grounded',skill:'schema-vocabulary',reference:true,intent:schemaVocabularyIntent,
        requestText:cognitiveRequest(schemaVocabularyIntent,{term,operation}),evidence:{originalSemanticGoal:sop}};
}

export const schemaVocabularyTools=Object.freeze([{
    name:schemaVocabularyTool,kind:'read',family:'schema-vocabulary',
    description:'Read Schema.org definitions, declared ancestors, matching property domains or exact vocabulary literals.',
    semantics:'Reports statements recorded in one identified Schema.org release. Domain and range includes are published guidance.',
    limits:'Offline, exact identifiers and indexed aliases, bounds up to 128 graph visits and result rows.',
    inputFields:[field('term','string',false),field('operation','string',false),field('inherited','boolean',false),
        field('predicate','string',false),field('lexical','string',false),field('maxItems','integer',false),field('maxVisited','integer',false)],
    sample:{input:{term:'SoftwareApplication'}},
    async run(input,context) {
        if(typeof context?.schemaVocabulary?.read!=='function') return result({},'Schema.org vocabulary is unavailable.',
            {status:'invalid',epistemic:'summary'});
        const read=await context.schemaVocabulary.read({...input,signal:context.signal});
        if(!['ok','partial'].includes(read.status)) return result(read,read.reason==='source-unavailable'
            ?'The pinned Schema.org vocabulary could not be opened.':'I could not find a compatible Schema.org '+release.version+' record.',
            {status:read.status,epistemic:'summary'});
        const term=read.term;
        const summaries={
            lookup:term?.comment?term.label+' — '+term.comment:term?.iri+' is declared in Schema.org '+release.version+'.',
            ancestors:read.rows.length?read.rows.map(row=>row.label??row.iri).join(', '):'No ancestor is declared in this release.',
            properties:read.rows.length?read.rows.map(row=>row.label??row.iri).join(', '):'No property declares this term as a domain.',
            literal:read.rows.length?read.rows.map(row=>row.lexical).join(' · '):'No matching literal is declared.',
            'literal-matches':read.rows.length?read.rows.map(row=>row.citation.id).join(', '):'No matching literal is declared.'
        };
        const citations=[term,...read.rows].filter(row=>row?.citation).map(row=>[row.citation.id,row.citation]);
        const evidence=[...new Map(citations).values()];
        const summary=read.reason==='ambiguous-label'?'More than one Schema.org record matches: '+read.rows.map(row=>row.id).join(', '):
            summaries[input.operation??'lookup'];
        return result({...read,citations:evidence},summary,{status:read.status,epistemic:'observed',evidence});
    }
}]);
