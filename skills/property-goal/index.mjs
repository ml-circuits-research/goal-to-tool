import {checkSemanticGoal,queriedTarget} from '../../lib/semantic-goal.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {compileSemanticMatcher} from '../semantic-matcher/index.mjs';
import {normalizeKey} from '../factual/keys.mjs';
import {propertyPatterns} from './patterns.generated.mjs';

const disallowed=new Set(['user','assistant','asked']);
const recordedText=value=>typeof value==='string'&&value.trim()&&value.length<=220;
const limit=8192;
const supportedUses={
    field:'parameter',entity:'parameter',ownerName:'parameter',modifiers:'parameter',
    event:'selector',linked:'selector',eventTense:'selector',
    ownerConcept:'constraint',quantity:'constraint',gender:'constraint',animacy:'constraint',tense:'constraint',
    time:'constraint',location:'constraint',condition:'constraint',polarity:'constraint',inferred:'provenance'
};
const normalizeSurface=value=>value.normalize('NFC').trim().replace(/\s+/gu,' ');

export function compilePropertyVocabulary(text){
    const rows=parseSop(text).wires;
    const maps=rows.filter(row=>row.type==='property-goal.mapping');
    const uses=rows.filter(row=>row.type==='property-goal.capture');
    const grammar=serializeCircuit(rows.filter(row=>!['property-goal.mapping','property-goal.capture'].includes(row.type)));
    const matcher=compileSemanticMatcher(grammar,{namespace:'property-goal'});
    const declaredUses=new Map(uses.map(row=>[row.name,row.use]));
    if(declaredUses.size!==uses.length||declaredUses.size!==matcher.captures.length||
        matcher.captures.some(name=>!Object.hasOwn(supportedUses,name)||declaredUses.get(name)!==supportedUses[name])||
        uses.some(row=>Object.keys(row).some(key=>!['id','type','name','use'].includes(key))))
        throw Error('Unmapped semantic property capture');
    if(!maps.length||maps.some(row=>Object.keys(row).some(key=>
        !['id','type','pattern','operation','requested_role','predicate','tense','field'].includes(key))||
        !matcher.patterns.includes(row.pattern?.$ref)||!['property','event'].includes(row.operation)||
        !['value','time','year','agent','location'].includes(row.requested_role)||row.predicate!==undefined&&!recordedText(row.predicate)||
        (row.operation==='event'?(!recordedText(row.field)||!recordedText(row.predicate)||!['past','present'].includes(row.tense)):
            (row.requested_role!=='value'||row.field!==undefined||row.tense!==undefined))))
        throw Error('Invalid property interpretation vocabulary');
    const active=[...new Set(maps.map(row=>row.pattern.$ref))];
    return function read(sop,{openRole,normalize=normalizeKey}={}){
        if(typeof sop!=='string'||sop.length>limit||openRole!==undefined&&openRole!=='possessor')return null;
        const checked=checkSemanticGoal(sop);
        if(!checked.ok)return null;
        const found=matcher.match(checked,{patterns:active});
        if(found.status!=='matched')return null;
        const get=name=>found.captures[name]?.value;
        const pattern=maps.filter(row=>row.pattern.$ref===found.pattern&&row.predicate===(get('event')??get('linked'))&&
            (row.operation!=='event'||row.tense===get('eventTense')));
        if(pattern.length!==1)return null;
        const [mapping]=pattern;
        const words=get('ownerName')??[];
        const ownerConcept=get('ownerConcept');
        const quantity=get('quantity');
        const rawEntity=[get('entity'),words.length?words.join(' '):ownerConcept].filter(recordedText).map(normalizeSurface);
        // A typed unresolved possessor is usable for a separate reference-binding step only.
        const unresolved=!rawEntity.length&&openRole==='possessor'&&quantity===1&&
            checked.wires[0].slots.some(row=>row.key===openRole&&row.kind==='ref');
        if((openRole&&!unresolved)||(!unresolved&&new Set(rawEntity.map(normalize)).size!==1)||
            rawEntity.some(label=>disallowed.has(label.toLowerCase()))||quantity!==undefined&&quantity!==1)return null;
        const modifiers=get('modifiers')??[];
        const head=mapping.field??get('field');
        if(!recordedText(head))return null;
        const rawField=normalizeSurface([...modifiers,head].join(' '));
        const alternate=modifiers.length===1?normalizeSurface(head+' '+modifiers[0]):rawField;
        if(!recordedText(rawField)||!normalize(rawField))return null;
        const obligations=[];
        const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
        const {slots: rootSlots}=byId.get(checked.root);
        const requestedTarget=mapping.operation==='event'&&rootSlots.map(slot=>queriedTarget(slot,byId))
            .find(target=>target?.kind==='noun');
        for(const slot of rootSlots.filter(slot=>['whole','purpose'].includes(slot.key)))
            obligations.push({role:slot.key,kind:slot.kind,value:slot.value});
        if(mapping.operation==='property'&&mapping.predicate==='use')
            obligations.push({role:'association',value:mapping.predicate});
        if(ownerConcept)obligations.push({role:words.length?'entity-class':'entity-nominal',value:ownerConcept});
        if(get('gender')!==undefined)obligations.push({role:'gender',value:get('gender')});
        if(!unresolved&&get('animacy')!==undefined)obligations.push({role:'animacy',value:get('animacy')});
        const tense=get('tense')??get('eventTense');
        if(mapping.operation!=='event'&&tense!==undefined&&tense!=='present')obligations.push({role:'tense',value:tense});
        for(const role of ['time','location','condition','polarity']){
            const value=get(role);
            if(value!==undefined)obligations.push({role,kind:found.captures[role].kind,value});
        }
        const entity=unresolved?undefined:normalize(rawEntity[0]);
        if(!unresolved&&!entity)return null;
        return {entity,attribute:normalize(rawField),rawEntity:rawEntity[0],rawField,
            ...(normalize(alternate)!==normalize(rawField)&&{alternativeAttribute:normalize(alternate)}),
            requestedRole:mapping.requested_role,operation:mapping.operation,obligations,
            evidence:{pattern:found.pattern,witness:found.witness,originalSemanticGoal:sop,
                predicate:mapping.predicate,tense,modifiers,ownerConcept,quantity,inferred:get('inferred'),
                ...(requestedTarget&&{requestedTarget})}};
    };
}

export const readPropertyGoal=compilePropertyVocabulary(propertyPatterns);

export const readRelatedPropertyScope=reading=>reading?.operation==='property'&&reading.obligations.length>0&&
    reading.obligations.every(row=>['whole','purpose','association'].includes(row.role));

// Legacy callers receive the same entity/attribute projection where the requested property is unqualified.
export function readUnqualifiedProperty(sop,{openRole,normalize=normalizeKey}={}){
    const reading=readPropertyGoal(sop,{openRole,normalize});
    if(!reading||reading.operation!=='property'||reading.obligations.length)return null;
    const {entity,attribute,alternativeAttribute}=reading;
    return {entity,attribute,...(alternativeAttribute&&{alternativeAttribute})};
}
