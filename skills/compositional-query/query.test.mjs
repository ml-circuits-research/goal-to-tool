import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {compileQueryRoles,lowerCompositionalQuery,readCompositionalQuery} from './index.mjs';

const load=name=>readFile(new URL(name,import.meta.url),'utf8');
const roles=compileQueryRoles(await load('roles.sop'));
const native=await load('native-goals.sop');
const ref=id=>({$ref:id});
const q=(id,fields)=>({id:ref(id),type:'semantic-goal.query',...fields});
const read=rows=>readCompositionalQuery(emitSemantic(rows),{roles});
const scoped={criteria:'criteria'};
const chain={criteria:'criteria',subject:'subject',field:'field'};
const types={criteria:'Record',subject:'Record',field:'string',identity:'Record',answer:'string',candidates:'Record'};

function tool(name,concept,params,output,run){
    return semanticTool({name,kind:'read',family:'knowledge',description:'Read the source evidence.',
        parameterOnly:true,nativeParameters:true,continueOnMiss:true,inputFields:[],
        parameters:Object.keys(params).map(key=>field(key,types[key])),outputs:[field(output,types[output])],
        observedFacts:[{concept,required:true,parameters:params,outputs:{[output]:output},
            fields:Object.fromEntries([...Object.keys(params),output].map(key=>[key,types[key]]))}],
        async run(args,context){
            const value=run(args,context);
            return value===undefined?result({},'No established record.',{status:'not-found'}):
                result({[output]:value},'Observed in the source.',{facts:[{concept,...args,[output]:value}]});
        }});
}

function createSession(suffix,records){
    const definitions=[
        tool('archive.find'+suffix,'composed-identity-candidates',scoped,'candidates',
            ({criteria})=>({records:records.names.filter(row=>row.label===criteria.selector)})),
        tool('archive.checked'+suffix,'composed-query-identity',{...scoped,candidates:'candidates'},'identity',
            ({criteria,candidates})=>{
                const required=criteria.pending.find(row=>row.role==='concept')?.value;
                if(criteria.pending.some(row=>row.role!=='concept'))return;
                const matches=candidates.records.filter(row=>!required||records.classes[row.id]===required);
                if(matches.length===1&&candidates.records.every(row=>records.classes[row.id]))
                    return {source:records.source,id:matches[0].id};
            }),
        tool('archive.related'+suffix,'composed-relation-identity',chain,'identity',
            ({subject,field,criteria})=>!criteria.pending.length&&records.relations[subject.id]?.[field]||undefined),
        tool('archive.property'+suffix,'verified-composed-property',chain,'answer',
            ({subject,field,criteria})=>!criteria.pending.length&&records.values[subject.id]?.[field]||undefined),
    ];
    const generated=buildToolCatalog(definitions);
    const verifier='$tool_archive_checked'+suffix;
    const catalogText=generated.catalogText+native+`
@needs-candidates kb.pattern concept="composed-identity-candidates" criteria=?criteria candidates=?candidates
@require tool.need tool=${verifier} order=1 pattern=$needs-candidates
`;
    return createThinkingSession({definitions,compiled:{...generated,catalogText}});
}

test('IR preserves roles, lexical kinds, graph identity and unresolved criteria',()=>{
    const ir=read([q('root',{concept:'material',possessor:ref('intermediate'),whole:ref('seed')}),
        q('intermediate',{concept:'inventor',possessor:ref('seed'),time:1902}),q('seed',{concept:'machine',name:['Rook']})]);
    assert.ok(ir);
    assert.deepEqual(ir.nodes.map(node=>node.operation),['property','property','identity']);
    assert.deepEqual(ir.nodes[0].pending.map(slot=>[slot.role,slot.kind,slot.value]),[['whole','ref',ref('seed')]]);
    assert.deepEqual(ir.nodes[1].pending.map(slot=>slot.role),['time']);
    assert.deepEqual(ir.nodes[2].pending.map(slot=>slot.role),['concept']);
    const request=lowerCompositionalQuery(ir);
    assert.ok(request);
    assert.equal((request.match(/semantic-goal.query concept="composed-query-identity"/gu)??[]).length,1);
    const unresolved=read([q('root',{concept:'material',possessor:ref('seed')}),q('seed',{animacy:'human',quantity:1})]);
    assert.equal(unresolved.nodes[1].operation,'unresolved');
    assert.ok(lowerCompositionalQuery(unresolved));
});

test('actual native candidate evidence and independent filter bind a changed intermediate without named ordering',async()=>{
    const ir=read([q('root',{concept:'material',possessor:ref('intermediate')}),
        q('intermediate',{concept:'component',possessor:ref('seed')}),q('seed',{concept:'device',name:['Rook']})]);
    const requestText=lowerCompositionalQuery(ir);
    for(const [suffix,id,material]of [['a','one','bronze'],['b','two','cedar']]){
        const records={source:'sample-release',names:[{label:'Rook',id:'unit'},{label:'Rook',id:'other'}],
            classes:{unit:'device',other:'figurine'},
            relations:{unit:{component:{source:'sample-release',id}}},values:{[id]:{material}}};
        const reply=await createSession(suffix,records).submit({requestText});
        assert.equal(reply.status,'solved',reply.cnlText);
        assert.equal(reply.result.facts.find(row=>row.concept==='verified-composed-property').answer,material);
        delete records.classes.other;
        const pending=await createSession(suffix,records).submit({requestText});
        assert.equal(pending.status,'blocked');
        assert.ok(pending.result.facts.some(row=>row.concept==='composed-identity-candidates'));
        assert.ok(!pending.result.facts.some(row=>row.concept==='verified-composed-property'));
    }
});
