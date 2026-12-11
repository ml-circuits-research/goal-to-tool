import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {makeSemanticToolObservation,parseObservation} from '../../lib/observations.mjs';
import {stableKey,unboxData} from '../../lib/terms.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {lowerNestedRelation,nestedCandidate,nestedEvidence,presentNestedRelation,readNestedRelation} from './nested-investigation.mjs';
import {nestedPropertyProbe,nestedRelationProbe} from './nested-provider.mjs';

const source='@q semantic-goal.query concept="material" possessor=$vessel\n'+
    '@vessel semantic-goal.query concept="vessel" property=$event identity=asked\n'+
    '@event semantic-goal.info concept="restore" agent=$person theme=$vessel time=1798\n'+
    '@person semantic-goal.query name="Iven" name="Marr"';
const link=id=>({id,url:'https://example.test/collection/'+id});
const anchor={id:'anchor',revision:'catalog-1'};
const candidateIdentity={id:'lead',revision:'catalog-1'};
const load=path=>readFileSync(new URL(path,import.meta.url),'utf8');

async function fixture(){
    const definitions=[
        semanticTool({name:'ledger.read-anchor',description:'Read an independently established anchor.',kind:'read',family:'knowledge',
            nativeParameters:true,parameterOnly:true,inputFields:[],parameters:[field('criteria','Record')],outputs:[field('identity','Record')],
            observedFacts:[{concept:'composed-query-identity',fields:{criteria:'Record',identity:'Record'},
                parameters:{criteria:'criteria'},outputs:{identity:'identity'}}],
            run({criteria}){
                return result({identity:anchor},'The archive establishes the anchor.',{epistemic:'observed',evidence:[link('anchor')],
                    facts:[{concept:'composed-query-identity',criteria,identity:anchor}]});
            }}),
        nestedRelationProbe({name:'ledger.read-candidate',findCandidate:()=>({
            anchor,identity:candidateIdentity,label:'Anchor Vessel',citations:[link('lead')]
        })}),
        nestedPropertyProbe({name:'ledger.read-material',findProperty:()=>({
            identity:candidateIdentity,field:'material',values:[{label:'copper',term:['literal','copper']}],citations:[link('material')]
        })}),
    ];
    const compiled=buildToolCatalog(definitions);
    const catalogText=[compiled.catalogText,load('identity-goals.sop'),load('nested-identity.sop'),load('nested-investigation.sop'),
        load('native-goals.sop').split('\n').slice(4).join('\n'),
        '@terminal fact.spec concept="verified-composed-property" mode="receipt"',
        '@terminal_s fact.slot fact=$terminal role="subject" datatype="Record" required=true',
        '@terminal_f fact.slot fact=$terminal role="field" datatype="string" required=true',
        '@terminal_c fact.slot fact=$terminal role="criteria" datatype="Record" required=true',
        '@terminal_a fact.slot fact=$terminal role="answer" datatype="Record" required=true'].join('\n');
    const session=createThinkingSession({definitions,compiled:{...compiled,catalogText}});
    const response=await session.submitText(lowerNestedRelation(readNestedRelation(source)));
    return {response,catalog:session.registered.catalog};
}

function forge(response,catalog,concept,output,change){
    const run=response.result;
    const index=run.observations.findIndex(row=>parseObservation(row.text,{operation:row.operation,tool:row.tool,catalog})
        .facts.some(fact=>fact.concept===concept));
    const row=run.observations[index];
    const {outcome,facts}=parseObservation(row.text,{operation:row.operation,tool:row.tool,catalog});
    const fact=facts.find(fact=>fact.concept===concept);
    const forged=change(structuredClone(unboxData(fact[output])));
    const normalized=Object.fromEntries(Object.entries(fact).map(([key,value])=>[key,unboxData(value)]));
    const replacement={...normalized,[output]:forged};
    const altered=facts.map(item=>item===fact?replacement:item.concept==='cognition-result'?
        {...item,value:{...unboxData(item.value),[output]:forged}}:item);
    row.text=makeSemanticToolObservation({operation:row.operation,tool:row.tool,outcome,facts:altered,catalog});
    // Keep the active history in agreement with the new well-formed circuit. The
    // presenter must still reject it because its correlation to another receipt is broken.
    const rechecked=parseObservation(row.text,{operation:row.operation,tool:row.tool,catalog});
    const checked=rechecked.facts.find(item=>item.concept===concept);
    for(const record of run.history.filter(item=>stableKey(item.fact)===stableKey(fact)))record.fact=checked;
}

test('nested presentation requires the effective root and all matching active accepted receipts',async()=>{
    const {response,catalog}=await fixture();
    assert.equal(response.status,'blocked');
    const preview=presentNestedRelation(response,{catalog});
    assert.match(preview?.presentation,/If Anchor Vessel.*copper/u);
    assert.deepEqual(preview.citations.map(row=>row.id),['lead','material']);
    for(const [label,change] of [
        ['changed root',r=>{r.effectiveRequestText=lowerNestedRelation(readNestedRelation(source.replace('@q ','@updated ')));}],
        ['changed continuation field',r=>{r.effectiveRequestText=lowerNestedRelation(readNestedRelation(source.replace('"material"','"texture"')));}],
        ['changed original anchor',r=>{r.effectiveRequestText=lowerNestedRelation(readNestedRelation(source.replace('"Iven"','"Alda"')));}],
        ['changed executive subject',r=>{r.result.assessments.at(-1).objective.goal.subject={id:'other'};}],
        ['different inner status',r=>{r.result.status='budget';}],
        ['missing accepted terminal receipt',r=>{r.result.observations.pop();}],
        ['missing accepted lead receipt',r=>{r.result.observations.splice(1,1);}],
        ['inactive terminal fact',r=>{r.result.history.find(row=>row.fact.concept===nestedEvidence).active=false;}],
        ['inactive lead fact',r=>{r.result.history.find(row=>row.fact.concept===nestedCandidate).active=false;}],
        ['inactive anchor fact',r=>{r.result.history.find(row=>row.fact.concept==='composed-query-identity').active=false;}],
        ['malformed receipt',r=>{r.result.observations.at(-1).text='broken';}],
        ['forged lead identity',r=>forge(r,catalog,nestedCandidate,'candidate',value=>({...value,identity:{id:'other'}}))],
        ['forged terminal identity',r=>forge(r,catalog,nestedEvidence,'answer',value=>({...value,identity:{id:'other'}}))],
        ['forged terminal field',r=>forge(r,catalog,nestedEvidence,'answer',value=>({...value,field:'texture'}))],
    ]){
        const variant=structuredClone(response);
        change(variant);
        assert.equal(presentNestedRelation(variant,{catalog}),null,label);
    }
});
