import assert from 'node:assert/strict';
import test from 'node:test';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {buildToolCatalog,cognitiveRequest,cognitiveResult} from '../tools/default/catalog.mjs';
import {field,result} from '../tools/default/reasoning-common.mjs';
import {semanticTool} from '../tools/default/semantic-tool.mjs';

function arithmetic(name,concept,evaluate){
    return semanticTool({name,parameterOnly:true,nativeParameters:true,kind:'pure',family:'math',
        description:'Evaluate the numerical relationship.',inputFields:[],parameters:[field('left','integer'),field('right','integer')],
        outputs:[field('number','integer')],observedFacts:[{concept,parameters:{left:'left',right:'right'},
            outputs:{number:'number'},required:true,fields:{left:'integer',right:'integer',number:'integer'}}],
        async run({left,right}){
            const number=evaluate(left,right);
            return result({number},'The exact result is '+number+'.',{facts:[{concept,left,right,number}]});
        }
    });
}
const legacy=semanticTool({name:'operator.echo',kind:'pure',family:'math',description:'Echo the supplied integer.',
    inputFields:[field('number','integer')],async run(input){return result(input,'The integer was echoed.');}});
const recalculate=arithmetic('operator.combine','integer-sum',(left,right)=>left+right);
const scale=arithmetic('operator.scale','integer-product',(left,right)=>left*right);
const definitions=[legacy,recalculate,scale];
const base=buildToolCatalog(definitions);
const goalSop=`
@left query.role concept="integer-sum" semantic="theme" field="left"
@right query.role concept="integer-sum" semantic="quantity" field="right"
@sum query.binding concept="integer-sum" role="number"
@g goal.intent concept="answer.scaled-result" description="Multiply the observed sum by the given factor."
@p kb.pattern concept="integer-product" left=?theme right=?quantity
@w goal.want intent=$g pattern=$p order=1
`;
const compiled={...base,catalogText:base.catalogText+goalSop};
const input='@g semantic-goal.task concept="answer.scaled-result" quantity=8 agent=assistant theme=$sum\n'+
    '@sum semantic-goal.query concept="integer-sum" quantity=5 theme=7\n';

test('pure parameter-only operations bind separately and preserve the established record API',async()=>{
    const session=createThinkingSession({definitions,compiled});
    const response=await session.submitText(input);
    assert.equal(response.status,'solved',response.cnlText);
    assert.deepEqual(response.result.calls.map(call=>call.args),[{left:7,right:5},{left:12,right:8}]);
    assert.equal(response.result.facts.find(row=>row.concept==='integer-product').number,96);
    assert.deepEqual(cognitiveResult(response.result,scale.name).input,{left:12,right:8});
    const stock=await session.submitText(cognitiveRequest(legacy.name,{number:41}));
    assert.equal(stock.status,'solved');
    assert.deepEqual(stock.result.calls[0].args,{input:{number:41}});
    assert.equal(stock.observation.value.number,41);
    assert.equal(session.registered.catalog.intents.has(scale.name),false);
});

test('parameter-only writes retain the native committed effect envelope',async()=>{
    const state=new Map();
    const put=semanticTool({name:'operator.store-pair',parameterOnly:true,nativeParameters:true,kind:'write',
        family:'fixture',description:'Record the two supplied integers in local test state.',
        inputFields:[],parameters:[field('left','integer'),field('right','integer')],
        observedFacts:[{concept:'recorded-pair',parameters:{left:'left',right:'right'},required:true,
            fields:{left:'integer',right:'integer'}}],
        async run({left,right}){
            state.set(left,right);
            return result({left,right},'The pair was recorded locally.',{facts:[{concept:'recorded-pair',left,right}]});
        }});
    const defs=[put], stock=buildToolCatalog(defs);
    const declarations=`
@g goal.intent concept="task.store-pair" description="Store an exact pair."
@p kb.pattern concept="recorded-pair" left=?theme right=?quantity
@w goal.want intent=$g pattern=$p order=1
`;
    const compiled={...stock,catalogText:stock.catalogText+declarations};
    const session=createThinkingSession({definitions:defs,compiled});
    assert.equal(session.registered.catalog.tools[0].outcomes.get('ok').applied,'yes');
    const input='@g semantic-goal.task concept="task.store-pair" quantity=9 agent=assistant theme=4';
    const response=await session.submitText(input);
    assert.equal(response.status,'solved',response.cnlText);
    assert.equal(state.get(4),9);
    assert.deepEqual(response.result.calls[0].args,{left:4,right:9});
});
