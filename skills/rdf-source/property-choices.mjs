import {stableKey} from '../../lib/terms.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';

export const bindings={subject:'rdfSubject',property:'rdfPredicate'};
const optionsConcept='observed-input-ambiguity';
const candidateConcept='rdf-property-candidates';
const maxOptions=4;
const shortLabel=(value,limit)=>value.replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,limit);
const candidatesFields={input:'Record',binding:'string',identity:'Record',candidates:'Records',unresolved:'Records?',truncated:'boolean'};
const ambiguityFields={input:'Record',binding:'string',label:'string',options:'Records'};
export const choiceEffects=[
    {concept:candidateConcept,inputRole:'input',provide:false,outcomes:['not-found'],fields:candidatesFields},
    ...Object.values(bindings).map(binding=>({concept:optionsConcept,inputRole:'input',provide:false,outcomes:['not-found'],
        constants:{binding},fields:ambiguityFields}))
];

function choiceSet(role,requested,store,candidates){
    const identity={release:store.release,manifestSha256:store.manifestSha256,requested,role};
    const options=candidates.slice(0,maxOptions).map(candidate=>{
        const value={...identity,iri:candidate.iri};
        const id='rdf-'+contentHash(stableKey(value)).slice(0,20);
        const owner=shortLabel(candidate.label??requested,48);
        const label=owner+' ('+shortLabel(candidate.iri,61)+') ['+id+']';
        return {id,label,value};
    });
    return {identity,options};
}

export function validateRdfChoice(selection,role,requested,store,candidates){
    const {options}=choiceSet(role,requested,store,candidates);
    return options.find(option=>stableKey(option.value)===stableKey(selection))?.value.iri;
}

export function reportRdfChoices({input,requested,role,store,candidates=[],truncated=false,unresolved=[]}){
    const binding=bindings[role];
    const {identity,options}=choiceSet(role,requested,store,candidates);
    const evidenceLimit=8;
    const retained=candidates.slice(0,evidenceLimit);
    const unclassified=unresolved.slice(0,evidenceLimit);
    const incomplete=truncated||retained.length<candidates.length||unclassified.length<unresolved.length;
    const limited=incomplete||retained.length>maxOptions;
    const label=role+' for “'+shortLabel(requested,64)+'”'+(limited?' among these source matches':'');
    const facts=[{concept:candidateConcept,input,binding,identity,candidates:retained,unresolved:unclassified,truncated:incomplete}];
    if(options.length>1)facts.push({concept:optionsConcept,input,binding,label,options});
    const question=options.length>1?'Which '+label+' should I use?':undefined;
    const citations=candidates.slice(0,maxOptions).flatMap(candidate=>candidate.citations);
    const summary=role==='subject'?'The RDF source identifies more than one possible subject.':
        'The RDF source did not identify a unique property.';
    return result({reason:'rdf-'+role+'-ambiguous',identity,candidates:retained,unresolved:unclassified,truncated:incomplete,
        ...(question&&{question}),citations},summary,{status:'not-found',epistemic:'summary',evidence:citations,facts});
}
