import {readFileSync} from 'node:fs';
import {buildToolCatalog,registerToolDefinitions} from '../../tools/default/catalog.mjs';
import {collectionTools} from '../../tools/default/reasoning-collections.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {serializeCircuit} from '../../lib/sop.mjs';

export const ref=$ref=>({$ref});
const types=readFileSync(new URL('../typed-obligations/types.sop',import.meta.url),'utf8');
export const setType='QOEntities';
export const numberType='integer';
export const comparisonType='string';

export const signatures=Object.freeze([
    {effect:'lf-relation',cost:1,inputs:{agent:'string',topic:'string'},output:setType},
    {effect:'lf-class',cost:1,inputs:{theme:'string'},output:setType},
    {effect:'lf-threshold',cost:1,inputs:{instrument:'string',minimum:'integer'},output:setType},
    {effect:'lf-intersect',cost:1,inputs:{left:setType,right:setType},output:setType},
    {effect:'lf-canonicalize',cost:1,inputs:{items:setType},output:setType},
    {effect:'lf-count',cost:1,inputs:{canonical:setType},output:numberType},
    {effect:'lf-compare',cost:1,inputs:{left:numberType,right:numberType},output:comparisonType}
]);
export const internal=key=>['left','right','items','canonical'].includes(key);
export const alternativeConcept=type=>'lf-alternative-'+type.toLowerCase();
export const openConcept=type=>'lf-unexpanded-'+type.toLowerCase();
export const inputConcept=(name,type)=>'lf-input-'+name+'-'+type.toLowerCase();
const scope={source:'string',revision:'string',job:'string'};

export function worldFor(seed,variant){
    const source='archive-'+seed,revision='edition-'+variant;
    const entities=Array.from({length:12},(_,i)=>'entry-'+seed+'-'+i);
    const anchors=['dock-'+seed,'ridge-'+seed];
    const relations=['stores-'+seed,'tracks-'+seed];
    const classes=['metal-'+seed,'ceramic-'+seed];
    const metrics=['height-'+seed,'width-'+seed];
    // Every group has witnesses for all four combinations of class and threshold.
    // The variants then move witnesses across the threshold or remove an edge set.
    const rows=entities.map((id,i)=>({
        id,links:anchors.flatMap((anchor,j)=>relations.filter((_,k)=>(i+j*2+k*3)%6<5)
            .map(relation=>[anchor,relation])),
        classKey:classes[i%2],
        metrics:{[metrics[0]]:(i*7+seed)%17,[metrics[1]]:(i*3+seed+4)%17}
    }));
    if(variant===1) rows[seed%12].metrics[metrics[0]]=24;
    if(variant===2) rows[seed%12].classKey=classes[1-seed%2];
    if(variant===3) for(const row of rows)row.links=row.links.filter(([anchor])=>anchor!==anchors[0]);
    if(variant===4) for(const row of rows){row.classKey=classes[0]; row.metrics[metrics[1]]=0;}
    return {source,revision,rows,anchors,relations,classes,metrics,seed};
}

export function compare(left,right){
    return left===right?'equal':left>right?'left':'right';
}
function compute(effect,args,world){
    switch(effect){
    case 'lf-relation': return world.rows.filter(row=>row.links.some(([a,r])=>a===args.agent&&r===args.topic)).map(row=>row.id);
    case 'lf-class': return world.rows.filter(row=>row.classKey===args.theme).map(row=>row.id);
    case 'lf-threshold': return world.rows.filter(row=>row.metrics[args.instrument]>=args.minimum).map(row=>row.id);
    case 'lf-intersect': return collectionTools[0].run({left:args.left,right:args.right}).value.intersection.sort();
    case 'lf-canonicalize': return collectionTools[0].run({left:args.items,right:[]}).value.union.sort();
    case 'lf-count': return args.canonical.length;
    case 'lf-compare': return compare(args.left,args.right);
    default: throw Error('Unknown atomic effect');
    }
}

export function makeTools(world){
    return signatures.map(({effect,cost,inputs,output},index)=>{
        const scalarInputs=Object.fromEntries(Object.entries(inputs).filter(([role])=>!internal(role)));
        const fixed={...scope,...scalarInputs};
        const params=Object.fromEntries(Object.keys(fixed).map(key=>[key,key]));
        const base={source:'source',revision:'revision',job:'job'};
        return semanticTool({name:'fixture.'+world.seed+'.'+(signatures.length-index),
            kind:Object.keys(scalarInputs).length?'read':'pure',family:'learned-obligations',
            description:'Produce '+effect+' within an explicitly bound archive snapshot.',cost,
            parameterOnly:true,nativeParameters:true,inputFields:[],
            parameters:Object.entries({...scope,...inputs}).map(([key,type])=>field(key,type)),
            outputs:[field('observedValue',output)],
            parameterNeeds:Object.entries(inputs).filter(([key])=>internal(key)).map(([key,type])=>({
                concept:inputConcept(key,type),parameters:{...base,value:key}
            })),
            observedFacts:[{concept:effect,fields:{...fixed,value:output},parameters:params,outputs:{value:'observedValue'}}],
            run(args){
                if(args.source!==world.source||args.revision!==world.revision||
                    args.agent!==undefined&&!world.anchors.includes(args.agent)||
                    args.topic!==undefined&&!world.relations.includes(args.topic)||
                    args.theme!==undefined&&!world.classes.includes(args.theme)||
                    args.instrument!==undefined&&!world.metrics.includes(args.instrument)){
                    return result({},'No observation for this scope.',{status:'not-found',epistemic:'observed'});
                }
                if(args.canonical&&args.canonical.some((item,index)=>index>0&&item<=args.canonical[index-1]))
                    return result({},'The input has no canonical set order.',{status:'not-found',epistemic:'observed'});
                const value=compute(effect,args,world);
                const fact={concept:effect,value,...Object.fromEntries(Object.keys(fixed).map(key=>[key,args[key]]))};
                return result({value},'Observed scoped output.',{facts:[fact]});
            }
        });
    });
}

function declarations(){
    const wires=[];
    const schemas=Object.fromEntries(signatures.flatMap(({inputs})=>Object.entries(inputs).filter(([key])=>internal(key))
        .map(([key,type])=>[inputConcept(key,type),type])));
    for(const type of [numberType,setType,comparisonType]){
        schemas[alternativeConcept(type)]=type;
        schemas[openConcept(type)]=type;
    }
    for(const [index,[concept,value]] of Object.entries(schemas).entries()){
        const id=ref('argument_'+index);
        wires.push({id,type:'fact.spec',concept,mode:'derived'});
        for(const [role,datatype] of Object.entries({...scope,value}))
            wires.push({id:ref(id.$ref+'_'+role),type:'fact.slot',fact:id,role,datatype,required:true});
    }
    return serializeCircuit(wires);
}

export function compileFixtureTools(definitions){
    const compiled=buildToolCatalog(definitions);
    return {...compiled,catalogText:compiled.catalogText+types+declarations()};
}

export function install(world){
    const definitions=makeTools(world);
    if(world.seed%2)definitions.reverse();
    const compiled=compileFixtureTools(definitions),fixed=compiled.catalogText;
    return {fixed,extend(extra=''){
        return registerToolDefinitions(definitions,{compiled:{...compiled,catalogText:fixed+extra}});
    }};
}
