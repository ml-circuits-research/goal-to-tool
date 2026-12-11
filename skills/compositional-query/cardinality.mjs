import {stableKey} from '../../lib/terms.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';

export const relationSet='recorded-relation-set';
export const classDecisions='observed-collection-class-decisions';
export const scopeProof='verified-collection-scope';
export const recordedCount='recorded-relation-cardinality';
export const recordedClassCount='recorded-class-cardinality';
export const closedCount='verified-relation-cardinality';
export const closedClassCount='verified-class-cardinality';

const base={subject:'Record',field:'string',criteria:'Record'};
const related={...base,classSelector:'string'};
const inputs=fields=>Object.entries(fields).map(([role,type])=>field(role,type));
const bindings=fields=>Object.fromEntries(Object.keys(fields).map(role=>[role,role]));
const describes=(concept,keys,output)=>({concept,fields:{...keys,[output]:'Record'},provide:false});
const need=(concept,keys,output)=>({concept,parameters:{...bindings(keys),[output]:output}});
const portTool=definition=>semanticTool({family:'knowledge',kind:'pure',inputFields:[],
    parameterOnly:true,nativeParameters:true,continueOnMiss:true,...definition});
const miss=()=>result({},'The observations do not establish this collection count.',{status:'not-found',epistemic:'summary'});

function hasCitation(row){
    return typeof row?.id==='string'&&typeof row?.url==='string'&&row.url.startsWith('https://');
}
const citations=rows=>[...new Map(rows.map(row=>[row.id,row])).values()];
const keyOf=value=>stableKey({type:value.type,key:value.key});
function checkedCollection(collection){
    if(!collection||typeof collection.source!=='string'||!collection.source||
        typeof collection.revision!=='string'||!collection.revision||typeof collection.complete!=='boolean'||
        !Array.isArray(collection.values)||collection.values.length>64||
        !Array.isArray(collection.evidence)||!collection.evidence.length||!collection.evidence.every(hasCitation))return null;
    const cited=new Set(collection.evidence.map(row=>row.id));
    const values=new Map();
    for(const value of collection.values){
        if(!['entity','literal','number','date'].includes(value?.type)||typeof value.key!=='string'||!value.key||
            !Array.isArray(value.evidence)||!value.evidence.length||
            value.evidence.some(id=>typeof id!=='string'||!cited.has(id)))return null;
        const key=keyOf(value);
        if(values.has(key))return null;
        values.set(key,value);
    }
    return values;
}

function calculate(collection,decisions,classSelector){
    const values=checkedCollection(collection);
    if(!values)return null;
    if(!classSelector)return {count:values.size,complete:collection.complete,evidence:collection.evidence};
    if(decisions?.classSelector!==classSelector||decisions?.source!==collection.source||
        decisions?.revision!==collection.revision||!Array.isArray(decisions?.rows)||
        decisions.rows.length!==values.size)return null;
    let count=0, complete=collection.complete;
    const seen=new Set(), evidence=[...collection.evidence];
    for(const decision of decisions.rows){
        if(!decision||!values.has(decision.key)||seen.has(decision.key)||
            !['member','excluded','unknown'].includes(decision.status)||!Array.isArray(decision.evidence)||
            decision.evidence.some(row=>!hasCitation(row))||
            decision.status!=='unknown'&&!decision.evidence.length)return null;
        seen.add(decision.key);
        if(decision.status==='member')count++;
        if(decision.status==='unknown')complete=false;
        evidence.push(...decision.evidence);
    }
    return {count,complete,evidence:citations(evidence)};
}

function prepareCount(filtered){
    const keys=filtered?related:base;
    const effect=filtered?recordedClassCount:recordedCount;
    const keyParams=bindings(keys);
    return portTool({
        name:filtered?'reason.count-recorded-class-members':'reason.count-recorded-relation-members',
        description:'Count distinct recorded members and preserve unknown enumeration or membership.',
        parameters:inputs({...keys,collection:'Record',...(filtered&&{decisions:'Record'})}),
        outputs:inputs({answer:'Record',count:'integer'}),
        parameterNeeds:[need(relationSet,base,'collection'),...(filtered?[need(classDecisions,related,'decisions')]:[])],
        observedFacts:[{concept:effect,fields:{...keys,answer:'Record',count:'integer'},required:true,
            parameters:keyParams,outputs:{answer:'answer',count:'count'}},describes(relationSet,base,'collection'),
            ...(filtered?[describes(classDecisions,related,'decisions')]:[])],
        run(args){
            const {collection,decisions,classSelector}=args;
            const computed=calculate(collection,decisions,classSelector);
            if(!computed)return miss();
            const {count,complete,evidence}=computed;
            const selected=classSelector?' members with recorded class “'+classSelector+'”':' distinct related records';
            const summary='For the recorded “'+args.field+'” relation, '+collection.source+' records '+(complete?'':'at least ')+count+selected+'.';
            const answer={count,complete,source:collection.source,revision:collection.revision,citations:evidence};
            const params=Object.fromEntries(Object.keys(keys).map(role=>[role,args[role]]));
            return result({answer,count},summary,{evidence,facts:[{concept:effect,...params,answer,count}]});
        },
    });
}

function verifyCount(filtered){
    const keys=filtered?related:base;
    const effect=filtered?closedClassCount:closedCount;
    return portTool({
        name:filtered?'reason.close-scoped-class-cardinality':'reason.close-scoped-relation-cardinality',
        description:'Discharge a count only with independent proof of the original requested scope.',
        parameters:inputs({...keys,collection:'Record',answer:'Record',scope:'Record',...(filtered&&{decisions:'Record'})}),
        outputs:inputs({count:'integer',verified:'Record'}),
        parameterNeeds:[need(relationSet,base,'collection'),need(scopeProof,base,'scope'),
            need(filtered?recordedClassCount:recordedCount,keys,'answer'),
            ...(filtered?[need(classDecisions,related,'decisions')]:[])],
        observedFacts:[{concept:effect,fields:{...keys,count:'integer',verified:'Record'},required:true,
            parameters:bindings(keys),outputs:{count:'count',verified:'verified'}},describes(scopeProof,base,'scope')],
        run(args){
            const {collection,scope,answer,decisions,classSelector}=args;
            const checked=calculate(collection,decisions,classSelector);
            if(!checked?.complete||!answer?.complete||answer.count!==checked.count||
                answer.source!==collection.source||answer.revision!==collection.revision||
                stableKey(answer.citations)!==stableKey(checked.evidence)||
                scope?.coverage!=='requested-scope'||scope.source!==collection.source||scope.revision!==collection.revision||
                scope.collection!==stableKey(collection)||!Array.isArray(scope.evidence)||!scope.evidence.length||
                !scope.evidence.every(hasCitation))return miss();
            const count=answer.count;
            const evidence=citations([...answer.citations,...scope.evidence]);
            const verified={...answer,citations:evidence};
            const params=Object.fromEntries(Object.keys(keys).map(role=>[role,args[role]]));
            return result({count,verified},'The verified count is '+count+'.',{evidence,
                facts:[{concept:effect,...params,count,verified}]});
        },
    });
}

export const cardinalityTools=[prepareCount(false),prepareCount(true),verifyCount(false),verifyCount(true)];
export const cardinalityValueKey=keyOf;
