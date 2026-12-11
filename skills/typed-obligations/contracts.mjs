import {serializeCircuit} from '../../lib/sop.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';

export const obligationIdentifier=value=>typeof value==='string'&&Boolean(value.trim())&&value.length<=2048;

const strings=keys=>Object.fromEntries(keys.split(' ').map(key=>[key,'string']));
export const identity=strings('source revision label');
export const scope=strings('source revision anchor relation orientation');
export const constraints=strings('classKey dateField comparison bound');
export const request={...identity,relation:'string',orientation:'string',...constraints,order:'string'};
export const collection={...scope,items:'QOEntities'};
export const qualified={...collection,...constraints,qualified:'QOEntities',pending:'QOEntities',dates:'QODates'};
export const recorded={...collection,...constraints,order:'string'};
const stateKeys={
    'qo-identity':['source','revision','label','anchor'],
    'qo-enumerated-set':Object.keys(scope),
    'qo-scope':Object.keys(scope),
    'qo-source-capability':['source','revision','snapshot'],
    'qo-relation-capability':['source','revision','profile','relation','orientation'],
    'qo-class-capability':['source','revision','profile','classKey'],
    'qo-date-capability':['source','revision','profile','dateField']
};
export const schemas={
    'qo-identity':{...identity,anchor:'string'},
    'qo-identity-ambiguity':{...identity,candidates:'QOEntities',truncated:'boolean'},
    'qo-enumerated-set':{...collection,enumerationComplete:'boolean'},
    'qo-scope':{...scope,scopeVerified:'boolean'},
    'qo-class-evidence':{...collection,classKey:'string',decisions:'QOClassDecisions'},
    'qo-date-evidence':{...collection,dateField:'string',dates:'QODates'},
    'qo-class-set':{...collection,classKey:'string',classMembers:'QOEntities',classUnknown:'QOEntities'},
    'qo-temporal-set':{...collection,dateField:'string',comparison:'string',bound:'string',
        timeMembers:'QOEntities',timeUnknown:'QOEntities',dates:'QODates'},
    'qo-qualified-set':qualified,
    'qo-recorded-extremum':{...recorded,winners:'QOEntities',bestDate:'string',unknown:'QOEntities',decidable:'boolean'},
    'qo-verified-extremum':{...request,anchor:'string',winners:'QOEntities',bestDate:'string',empty:'boolean'},
    'qo-obstruction':{...scope,stage:'string',reason:'string',detail:'string',
        classKey:'string?',dateField:'string?',comparison:'string?',bound:'string?',order:'string?'},
    'qo-source-capability':{source:'string',revision:'string',snapshot:'string'},
    'qo-relation-capability':strings('source revision profile relation orientation'),
    'qo-class-capability':strings('source revision profile classKey'),
    'qo-date-capability':strings('source revision profile dateField')
};
export const select=(record,fields)=>Object.fromEntries(Object.keys(fields).filter(key=>record[key]!==undefined).map(key=>[key,record[key]]));
const ports=keys=>Object.fromEntries(keys.map(key=>[key,key]));
export const need=(concept,keys,constants)=>({concept,parameters:ports(keys),...(constants&&{constants})});
export const effect=(concept,{parameters,outputs,constants,outcomes,provide,required=true}={})=>({
    concept,fields:schemas[concept],
    ...(stateKeys[concept]&&{mode:'state',keys:stateKeys[concept],
        ...(!concept.endsWith('-capability')&&{memory:'session'})}),...(parameters&&{parameters:ports(parameters)}),...(outputs&&{outputs:ports(outputs)}),
    ...(constants&&{constants}),...(outcomes&&{outcomes}),...(provide!==undefined&&{provide}),required
});
export function obligationTool({name,kind,description,inputs,outputs=[],needs=[],effects,run,cost=1,catalogFacts}){
    return semanticTool({name,kind,family:'typed-obligations',description,cost,catalogFacts,
        parameterOnly:true,nativeParameters:true,continueOnMiss:kind==='read',inputFields:[],
        parameters:Object.entries(inputs).map(([key,type])=>field(key,type)),
        outputs:Array.isArray(outputs)?outputs.map(key=>field(key,Object.values(schemas).find(schema=>schema[key])?.[key].replace(/\?$/u,''))):
            Object.entries(outputs).map(([key,type])=>field(key,type)),
        parameterNeeds:needs,observedFacts:effects,run});
}
export const fact=(concept,input,output={})=>({concept,...select({...input,...output},schemas[concept])});
export function observation(concept,input,output,epistemic='entailed',evidence=[]){
    return result(output,'The scoped obligation produced an observation.',{epistemic,evidence,facts:[fact(concept,input,output)]});
}
export const obstructionEffect=effect('qo-obstruction',{outcomes:['partial'],provide:false});
export function partial(input,stage,reason,detail,observed=[]){
    const value={stage,reason,detail};
    return result(value,detail,{status:'partial',epistemic:'summary',
        facts:[...observed,fact('qo-obstruction',input,value)]});
}

export function declareMissingObligationFacts(definitions){
    const installed=new Set(definitions.flatMap(def=>def.observedFacts?.map(effect=>effect.concept)??[]));
    const wires=[];
    const ref=$ref=>({$ref});
    for(const [concept,fields] of Object.entries(schemas)){
        if(installed.has(concept))continue;
        const id=ref('absent_'+concept);
        const keys=stateKeys[concept]??[];
        wires.push({id,type:'fact.spec',concept,mode:keys.length?'state':'receipt'});
        for(const [role,type] of Object.entries(fields))
            wires.push({id:ref(id.$ref+'_'+role),type:'fact.slot',fact:id,role,
                datatype:type.replace(/\?$/u,''),required:!type.endsWith('?')});
        keys.forEach((role,order)=>wires.push({id:ref(id.$ref+'_key_'+role),type:'fact.key',fact:id,role,order:order+1}));
    }
    return serializeCircuit(wires);
}
