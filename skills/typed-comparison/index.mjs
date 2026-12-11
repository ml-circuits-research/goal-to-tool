import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {isRef,matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {createValueWriter,decodeValueReference,emitSemantic} from '../../lib/values.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {compileSelections,isPatternDeclaration} from './selection.mjs';
import {answerFactualQuery} from '../factual/index.mjs';

const intent='answer.typed-comparison';
const measurement='source-measurement';
const comparison='source-comparison';
const selectionIntent='answer.typed-selection';
const extremum='source-extremum';
const scopedIntent='answer.typed-scoped-selection';
const scopedExtremum='source-scoped-extremum';
const ref=id=>({$ref:id});
const isText=value=>typeof value==='string'&&value.trim()&&value.length<=220;
const routeFields={selector:'string',dimension:'string',operand:'Record'};
const comparisonFields={left:'string',right:'string',dimension:'string',direction:'string'};
const miss=(reason,summary='The requested measurement could not be established from this source.')=>
    result({reason},summary,{status:'not-found',epistemic:'summary'});
const defs=fields=>Object.entries(fields).map(([key,type])=>field(key,type));
const portTool=def=>semanticTool({...def,nativeParameters:true,parameterOnly:true,inputFields:[],
    family:'knowledge',continueOnMiss:true});

function vocabulary(text){
    const {wires}=parseSop(text);
    const dimensions=new Map(wires.filter(row=>row.type==='comparison.dimension').map(row=>[row.id.$ref,row]));
    const lookup=row=>{
        const dimension=dimensions.get(row.dimension?.$ref);
        if(!dimension)throw Error('Comparison metadata must refer to a declared dimension');
        return {...row,dimension};
    };
    const frames=wires.filter(row=>row.type==='comparison.frame').map(lookup);
    const selections=wires.filter(row=>row.type==='comparison.selection').map(lookup);
    const patterns=wires.filter(isPatternDeclaration);
    const sources=wires.filter(row=>row.type==='comparison.source').map(lookup);
    const classes=wires.filter(row=>row.type==='comparison.classification');
    const units=wires.filter(row=>row.type==='comparison.unit').map(lookup);
    if(!frames.length||!sources.length||!units.length||dimensions.size+frames.length+sources.length+units.length+selections.length+patterns.length+classes.length!==wires.length)
        throw Error('Incomplete comparison vocabulary');
    const byName=new Map([...dimensions.values()].map(row=>[row.name,row]));
    if(byName.size!==dimensions.size||[...dimensions.values()].some(row=>
        row.same_snapshot!==undefined&&row.same_snapshot!=='required')||frames.some(row=>!['direct','nominal'].includes(row.form)||
        !['greater','less'].includes(row.direction))||sources.some(row=>
        !['factual','catalog'].includes(row.store)||!['count','decimal','year'].includes(row.format)||
        row.store==='catalog'&&!isText(row.profile)||row.store==='factual'&&!isText(row.identity_prefix)||
        row.entity_class!==undefined&&!isText(row.entity_class))||classes.some(row=>
        ![row.entity_class,row.record_type,row.world].every(isText))||units.some(row=>!decimal(row.factor)||decimal(row.factor)[0]<=0n))
        throw Error('Invalid comparison vocabulary');
    return {frames,select:compileSelections(selections,patterns),sources,classes,units,dimensions:byName};
}

const slot=(wire,key)=>wire.slots.filter(row=>row.key===key);
function project(checked,policy){
    const [root]=checked.wires;
    if(!checked.ok||root?.type!=='semantic-goal.query'||root.attrs.polarity!=='asked'||root.attrs.tense!=='present')return null;
    const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
    function match(frame){
        const used=new Set([root.id]);
        const accepted=(wire,roles)=>wire.slots.every(s=>roles.includes(s.key));
        const subject=operand=>{
            if(operand?.kind==='string')return isText(operand.value)?operand.value:null;
            if(operand?.kind!=='ref')return null;
            const wire=byId.get(operand.value.$ref);
            if(wire?.type!=='semantic-goal.query'||!wire.slots.length||!accepted(wire,['name']))return null;
            used.add(wire.id);
            const name=wire.slots.map(part=>part.value).join(' ');
            return isText(name)?name:null;
        };
        const base=['concept','tense','polarity'];
        if(root.attrs.concept!==frame.predicate)return null;
        let left,right;
        if(frame.form==='nominal'){
            const themes=slot(root,'theme'), agents=slot(root,'agent');
            if(!accepted(root,[...base,'agent','theme'])||themes.length!==1||agents.length!==1||themes[0].kind!=='ref')return null;
            const nominal=byId.get(themes[0].value.$ref);
            if(nominal?.type!=='semantic-goal.query'||!accepted(nominal,['concept','more','standard'])||
                nominal.attrs.concept!==frame.term||slot(nominal,'more').length!==1||
                nominal.attrs.more!==frame.degree||slot(nominal,'standard').length!==1)return null;
            used.add(nominal.id);
            left=subject(agents[0]);
            right=subject(slot(nominal,'standard')[0]);
        }else if(frame.form==='direct'){
            if(!accepted(root,[...base,'more','theme','standard',frame.marker])||slot(root,'standard').length!==1||
                slot(root,'more').length!==1||root.attrs.more!==frame.degree)return null;
            const markers=frame.marker?slot(root,frame.marker).filter(row=>row.kind==='string'&&row.value===frame.term):[];
            if(frame.marker&&(markers.length!==1||frame.marker!=='theme'&&slot(root,frame.marker).length!==1))return null;
            const owners=slot(root,'theme').filter(row=>!markers.includes(row));
            if(owners.length!==1)return null;
            left=subject(owners[0]);
            right=subject(slot(root,'standard')[0]);
        }
        if(!left||!right||used.size!==checked.wires.length)return null;
        return {left,right,dimension:frame.dimension.name,direction:frame.direction};
    }
    const matches=policy.frames.map(match).filter(Boolean);
    return matches.length===1?matches[0]:null;
}

const decimal=value=>{
    if(typeof value!=='number'&&typeof value!=='string')return null;
    if(typeof value==='number'&&(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER))return null;
    const match=/^(-?)(\d{1,18})(?:\.(\d{1,12}))?$/u.exec(String(value));
    if(!match)return null;
    const fraction=match[3]??'';
    return [BigInt(match[1]+match[2]+fraction),10n**BigInt(fraction.length)];
};
const measure=(row,config)=>{
    if(config.format==='year'){
        const match=typeof row==='string'&&/^([1-9]\d{0,5}) (BCE|CE)$/u.exec(row);
        if(!match)return null;
        const year=Number(match[1]);
        const start=match[2]==='BCE'?1-year:year;
        return {low:String(start),high:String(start+1),upperOpen:true,precision:'reported-year'};
    }
    if(!decimal(row)||config.format==='count'&&(!/^\d+$/u.test(String(row))||Number(row)>Number.MAX_SAFE_INTEGER))
        return null;
    return {low:String(row),high:String(row),upperOpen:false,precision:'reported-value'};
};
const citVerified=citation=>isText(citation?.id)&&typeof citation.url==='string'&&
    citation.url.startsWith('https://')&&typeof citation.source==='string';
function sourceReceipt(selector,config,record,row,citation,classification){
    const interval=measure(row,config);
    const revision=citation?.sourceRevision??citation?.packageDigest;
    if(!interval||!citVerified(citation)||!isText(revision)||!isText(record?.id)||!isText(record?.name))
        return miss('invalid-measurement');
    const provenance={...citation,recordId:record.id,sourceField:config.field};
    const operand={dimension:config.dimension.name,basis:config.dimension.basis,unit:config.unit,
        selector,record,reported:row,revision,citation:provenance,interval,
        ...(classification&&{classification:{...classification,recordId:record.id,revision,source:provenance.source}})};
    return result({operand},record.name+' has a recorded '+config.dimension.label+' of '+row+(config.format==='year'?'':' '+config.unit)+'.',
        {epistemic:'observed',evidence:[provenance],facts:[{concept:measurement,selector,dimension:config.dimension.name,operand}]});
}

function readers(policy){
    return policy.sources.map(config=>portTool({
        name:'knowledge.read-measurement-'+config.id.$ref.replaceAll('_','-'),kind:'read',
        description:'Read a typed measurement from a uniquely resolved source record.',
        parameters:defs({selector:'string'}),outputs:defs({operand:'Record'}),
        observedFacts:[{concept:measurement,fields:routeFields,required:true,constants:{dimension:config.dimension.name},
            parameters:{selector:'selector'},outputs:{operand:'operand'}}],
        async run({selector},context){
            if(!isText(selector))return miss('unsupported-source-measurement');
            if(config.store==='factual'){
                const sop=emitSemantic([{id:ref('ask'),type:'semantic-goal.query',concept:config.field,possessor:ref('name')},
                    {id:ref('name'),type:'semantic-goal.query',name:selector.trim().split(/\s+/u)}]);
                if(!checkSemanticGoal(sop).ok)return miss('unsupported-entity-selector');
                const answer=await answerFactualQuery(sop,{store:context.factualStore,signal:context.signal,includeIdentity:true});
                if(answer.status!=='ok'||answer.complete!==true||answer.epistemic!=='observed'||answer.value.values.length!==1||
                    !answer.value.identity?.startsWith(config.identity_prefix)||answer.value.attribute!==config.field)
                    return miss(answer.status==='ok'?'incompatible-record':answer.status);
                const [{value,id,source,unit,observedAt}]=answer.value.values;
                if(unit!==undefined&&unit!==config.unit||unit===undefined&&config.format==='decimal')return miss('incompatible-unit');
                const provenance=await context.factualStore.describeSource?.(source);
                return sourceReceipt(selector,config,{id:answer.value.identity,name:answer.value.entity},value,
                    {...provenance,id,source,title:source,observedAt});
            }
            const db=await context.openMeasurementCatalog?.(config.profile);
            const read=await db?.lookup({entity:selector,attribute:config.field},{signal:context.signal});
            if(read?.status!=='ok'||read?.attribute!==config.field||read.values.length!==1||
                read.values[0].id!==read.entity?.id)return miss(read?.status??'unavailable');
            const [{value,...citation}]=read.values;
            const scope=read.entityScope;
            const established=policy.classes.find(row=>row.entity_class===config.entity_class&&
                row.record_type===read.entity.type&&row.world===read.entity.world);
            const classification=established&&scope?.type===read.entity.type&&scope.world===read.entity.world&&
                scope.sourceRevision===citation.sourceRevision&&scope.citation?.source===citation.source&&
                /^[a-f0-9]{64}$/u.test(scope.inventory??'')&&citVerified(scope.citation)?
                {name:established.entity_class,type:scope.type,world:scope.world,inventory:scope.inventory,evidence:[scope.citation,citation]}:undefined;
            return sourceReceipt(selector,config,read.entity,value,citation,classification);
        }
    }));
}

const order=(left,right)=>{
    const a=left[0]*right[1],b=right[0]*left[1];
    return a<b?-1:a>b?1:0;
};
const scale=(value,factor)=>[value[0]*factor[0],value[1]*factor[1]];
function interval(operand,{selector,dimension,policy}){
    const unit=policy.units.find(row=>row.name===operand?.unit&&row.dimension===dimension);
    const factor=unit&&decimal(unit.factor), low=decimal(operand?.interval?.low), high=decimal(operand?.interval?.high);
    if(operand?.selector!==selector||operand.dimension!==dimension.name||operand.basis!==dimension.basis||
        !factor||factor[0]<=0n||!low||!high||order(low,high)>0||!citVerified(operand.citation)||
        !isText(operand.revision)||!isText(operand.record?.id)||!isText(operand.record?.name)||
        !['reported-year','reported-value'].includes(operand.interval.precision)||
        typeof operand.interval.upperOpen!=='boolean'||operand.interval.upperOpen&&order(low,high)===0)return null;
    return {low:scale(low,factor),high:scale(high,factor),open:operand.interval.upperOpen};
}
const describe=(row,dimension)=>row.record.name+' — '+row.reported+
    (dimension.unit==='year'?'':' '+row.unit)+' ('+(row.citation.title??row.citation.source)+')';

const provesClass=(operand,scope)=>operand?.classification?.name===scope&&
    operand.classification.recordId===operand.record?.id&&operand.classification.revision===operand.revision&&
    operand.classification.source===operand.citation?.source&&Array.isArray(operand.classification.evidence)&&
    operand.classification.evidence.length>0&&operand.classification.evidence.every(citVerified);

function comparator(policy,select=false,scoped=false){
    const output=scoped?scopedExtremum:select?extremum:comparison;
    const fields=scoped?{...comparisonFields,entityClass:'string'}:comparisonFields;
    return portTool({
        name:scoped?'reason.select-scoped-extremum':select?'reason.select-source-extremum':'reason.compare-source-measurements',kind:'pure',
        description:select?'Select the strictly extreme of two compatible source measurements.':
            'Compare two source measurements with compatible units, reference basis and precision.',
        parameters:defs({...fields,first:'Record',second:'Record'}),outputs:defs({answer:'Record'}),
        parameterNeeds:[{concept:measurement,parameters:{selector:'left',dimension:'dimension',operand:'first'}},
            {concept:measurement,parameters:{selector:'right',dimension:'dimension',operand:'second'}}],
        observedFacts:[{concept:output,fields:{...fields,answer:'Record'},required:true,
            parameters:Object.fromEntries(Object.keys(fields).map(key=>[key,key])),outputs:{answer:'answer'}}],
        run({first,second,...query}){
            const dimension=policy.dimensions.get(query.dimension);
            const a=dimension&&interval(first,{selector:query.left,dimension,policy});
            const b=dimension&&interval(second,{selector:query.right,dimension,policy});
            const unsolved=(reason,summary)=>result({reason},
                summary,{status:'partial',epistemic:'summary'});
            if(scoped&&![first,second].every(operand=>provesClass(operand,query.entityClass))){
                return unsolved('unestablished-entity-class','The source measurements do not establish the requested class for both alternatives.');
            }
            if(!a||!b||!['greater','less'].includes(query.direction)||
                dimension.same_snapshot==='required'&&(first.revision!==second.revision||first.citation.source!==second.citation.source))
                return unsolved('incomparable-measurements','The source measurements do not have a common comparison basis.');
            const lt=order(a.high,b.low),gt=order(b.high,a.low);
            const smaller=lt<0||lt===0&&a.open, larger=gt<0||gt===0&&b.open;
            const sameRecord=first.record.id===second.record.id&&first.revision===second.revision&&
                first.citation.source===second.citation.source&&first.citation.sourceField===second.citation.sourceField&&
                stableKey(first.reported)===stableKey(second.reported)&&stableKey(first.interval)===stableKey(second.interval);
            const equal=sameRecord||!a.open&&!b.open&&order(a.low,a.high)===0&&order(b.low,b.high)===0&&order(a.low,b.low)===0;
            if(!smaller&&!larger&&!equal)return unsolved('overlapping-precision','The reported precision cannot determine the order.');
            if(select&&equal)return unsolved('equal-measurements','Both alternatives have the same established measurement.');
            const holds=query.direction==='greater'?larger:smaller;
            const answer={...(select?{winner:(holds?first:second).selector}:{holds}),
                order:smaller?'less':larger?'greater':'equal',first,second};
            const citations=[first.citation,second.citation];
            const lead=select?(holds?first:second).record.name+'. ':holds?'Yes. ':'No. ';
            const summary=lead+'Recorded '+dimension.label+'. '+describe(first,dimension)+' and '+describe(second,dimension)+'.';
            return result({answer},summary,{epistemic:'entailed',evidence:citations,
                facts:[{concept:output,...query,answer}]});
        }
    });
}

function request(query,target){
    const writer=createValueWriter('comparison');
    return emitSemantic([{id:ref('task'),type:'semantic-goal.task',concept:target,agent:'assistant',
        topic:writer.lower('topic',query.left),standard:writer.lower('standard',query.right),
        property:writer.lower('property',query.dimension),manner:writer.lower('manner',query.direction),
        ...(query.entityClass&&{condition:writer.lower('condition',query.entityClass)}),
        given:ref('partial_frontier')},...writer.wires,
        {id:ref('partial_frontier'),type:'semantic-goal.preference',concept:'planning',property:'partial-frontier',theme:'required'}]);
}

export function createTypedComparisonStrategy({catalogText,dimensionText}){
    const policy=vocabulary(dimensionText);
    function present(response,{catalog}={}){
        if(!['solved','blocked','budget'].includes(response.status))return null;
        let wires;
        try{wires=parseSop(response.effectiveRequestText??'').wires;}catch{return null;}
        const [root]=wires;
        if(![intent,selectionIntent,scopedIntent].includes(root?.concept)||root.type!=='semantic-goal.task')return null;
        const scoped=root.concept===scopedIntent;
        const select=root.concept!==intent;
        const output=scoped?scopedExtremum:select?extremum:comparison;
        const run=response.result;
        if(!catalog||!run?.history||!run?.calls||!run?.observations)return null;
        const wanted=run.assessments.at(-1)?.objective.trace.find(row=>
            row.kind==='want'&&row.concept===output&&row.parent===root.id.$ref);
        if(!wanted?.pattern)return null;
        const {left,right,dimension,direction,entityClass}=wanted.pattern;
        const spec=policy.dimensions.get(dimension);
        const byId=new Map(wires.map(row=>[row.id.$ref,row]));
        const sameField=(role,value)=>{
            if(!isText(value))return false;
            if(!isRef(root[role]))return value===root[role];
            try{
                const supplied=decodeValueReference(root[role],byId);
                return supplied.handled&&value===supplied.value;
            }catch{return false;}
        };
        if(!spec||!Object.entries({topic:left,standard:right,property:dimension,manner:direction,...(scoped&&{condition:entityClass})})
            .every(([role,value])=>sameField(role,value)))return null;
        const terminal=wanted.state==='supported'&&wanted.support?.length===1&&
            run.history.find(row=>row.active&&row.id===wanted.support[0]&&matchRecord(wanted.pattern,row.fact,new Map()));
        const accepted=new Set(parseSop(run.traceText).wires.filter(row=>row.type==='agent.event'&&row.kind==='observed')
            .map(row=>row.operation));
        const observed=[];
        for(const receipt of run.observations.filter(row=>accepted.has(row.operation))){
            const calls=run.calls.filter(call=>call.operation===receipt.operation&&call.tool===receipt.tool);
            const kind=catalog.tools.find(tool=>tool.name===receipt.tool)?.kind;
            if(calls.length!==1||!['read','pure'].includes(kind))continue;
            try{
                const facts=parseObservation(receipt.text,{tool:receipt.tool,operation:receipt.operation,catalog}).facts;
                const receipts=facts.filter(row=>row.concept==='cognition-result'&&row.tool===receipt.tool);
                const [record]=receipts;
                if(receipts.length!==1||record.status!=='ok'||record.complete!==true||record.usable!==true||
                    stableKey(unboxData(record.input))!==stableKey(calls[0].args))continue;
                observed.push({receipt,record,facts,kind});
            }catch{continue;}
        }
        const initial=new Set(run.changes?.[0]?.added??[]);
        const usable=new Map();
        for(const selector of [left,right]){
            const candidates=run.history.filter(row=>row.active&&row.fact.concept===measurement&&
                row.fact.selector===selector&&row.fact.dimension===dimension&&row.fact.polarity==='positive');
            const options=new Map(candidates.map(row=>[stableKey(row.fact.operand),unboxData(row.fact.operand)]));
            if(options.size!==1)continue;
            const [operand]=options.values();
            if(!interval(operand,{selector,dimension:spec,policy}))continue;
            const fresh=candidates.some(row=>observed.some(({receipt,record,facts,kind})=>kind==='read'&&
                record.epistemic==='observed'&&row.source===receipt.tool&&unboxData(record.input).selector===selector&&
                facts.some(fact=>stableKey(fact)===stableKey(row.fact))&&
                stableKey(unboxData(record.value)?.operand)===stableKey(operand)&&
                stableKey(unboxData(record.evidence))===stableKey([operand.citation])));
            const given=!fresh&&candidates.find(row=>initial.has(row.id)&&
                !catalog.tools.some(tool=>tool.name===row.source));
            if(fresh||given)usable.set(selector,{operand,...(given&&{supplied:{id:given.id,source:given.source,selector,
                dimension,record:operand.record,reported:operand.reported,unit:operand.unit}})});
        }
        const found=[...usable.values()];
        const supplied=found.flatMap(row=>row.supplied?[row.supplied]:[]);
        const display=row=>row.supplied
            ?row.operand.record.name+' — '+row.operand.reported+(spec.unit==='year'?'':' '+row.operand.unit)+' (supplied value)'
            :describe(row.operand,spec);
        const citations=[...new Map(found.filter(row=>!row.supplied).map(({operand})=>
            [stableKey(operand.citation),operand.citation])).values()];
        if(terminal&&response.status==='solved'){
            const answer=unboxData(terminal.fact.answer);
            if(!answer||![left,right].every((selector,index)=>usable.has(selector)&&
                stableKey(usable.get(selector).operand)===stableKey(index?answer.second:answer.first)))return null;
            if(scoped&&![answer.first,answer.second].every(operand=>provesClass(operand,entityClass)))return null;
            if(select&&(!['less','greater'].includes(answer.order)||
                answer.winner!==(answer.order===direction?left:right)))return null;
            const result=observed.find(({receipt,record,facts,kind})=>{
                const args=unboxData(record.input);
                return kind==='pure'&&receipt.tool===terminal.source&&record.epistemic==='entailed'&&
                    args.left===left&&args.right===right&&args.dimension===dimension&&args.direction===direction&&
                    (!scoped||args.entityClass===entityClass)&&
                    stableKey(args.first)===stableKey(answer.first)&&stableKey(args.second)===stableKey(answer.second)&&
                    stableKey(unboxData(record.value)?.answer)===stableKey(answer)&&
                    stableKey(unboxData(record.evidence))===stableKey([answer.first.citation,answer.second.citation])&&
                    facts.some(fact=>stableKey(fact)===stableKey(terminal.fact));
            })?.record;
            if(!result)return null;
            const summary=supplied.length?'Using the supplied measurement, '+
                (select?usable.get(answer.winner).operand.record.name+'. ':answer.holds?'yes. ':'no. ')+
                found.map(display).join(' and ')+'.':result.summary;
            return {observation:{...result,summary,value:{answer,citations}},...(supplied.length&&{supplied})};
        }
        if(response.status==='solved'||!usable.size)return null;
        const missing=[...new Set([left,right])].filter(selector=>!usable.has(selector));
        const missingClass=scoped&&found.filter(row=>!provesClass(row.operand,entityClass));
        const unresolved=missing.length?' I could not establish the same measurement for '+missing.join(' and ')+'.':
            missingClass?.length?' The sources did not establish the requested class '+entityClass+' for '+
                missingClass.map(row=>row.operand.record.name).join(' and ')+'.':
            (select?' The sources did not establish a unique extreme at the recorded precision.':
                ' The source precision or comparison basis did not establish the order.');
        return {presentation:(supplied.length?'Available ':'Recorded ')+spec.label+'. '+found.map(display).join('. ')+'.'+unresolved,
            citations,openGoal:true,...(supplied.length&&{supplied})};
    }
    return {catalogText,tools:[...readers(policy),comparator(policy),comparator(policy,true),comparator(policy,true,true)],present,project(sop){
        if(typeof sop!=='string'||sop.length>8192)return null;
        const checked=checkSemanticGoal(sop);
        if(!checked.ok)return null;
        const select=policy.select(checked);
        const compare=project(checked,policy);
        if(select&&compare)return null;
        const query=select??compare;
        if(!query)return null;
        const target=select?.entityClass?scopedIntent:select?selectionIntent:intent;
        const requestText=request(query,target);
        if(!checkSemanticGoal(requestText).ok)return null;
        const {selectionProof,...measurementGoal}=query;
        return {status:'grounded',reference:true,intent:target,requestText,
            evidence:{originalSemanticGoal:sop,measurementGoal,...(selectionProof&&{semanticPattern:selectionProof})}};
    }};
}
