import {parseSop} from '../../lib/sop.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {linkedIdentityRequirement,scopedLinkedIdentity} from './linked-identity.mjs';

const xsd='http://www.w3.org/2001/XMLSchema#';
const predicates={
    [xsd+'gYear']:/^(\d{4,6})$/u,
    [xsd+'gYearMonth']:/^(\d{4,6})-(\d{2})$/u,
    [xsd+'date']:/^(\d{4,6})-(\d{2})-(\d{2})$/u,
    [xsd+'dateTime']:/^(\d{4,6})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?$/u
};

export function projectRecordedCivilYear(term){
    if(term[0]!=='literal'||term[3]||typeof term[1]!=='string'||term[1].length>100)return null;
    const [,lexical,datatype]=term;
    const timezone=/Z$|([+-])(\d{2}):(\d{2})$/u.exec(lexical);
    if(timezone?.[1]&&(Number(timezone[2])>14||Number(timezone[3])>59||timezone[2]==='14'&&timezone[3]!=='00'))return null;
    const raw=timezone?lexical.slice(0,timezone.index):lexical;
    const match=predicates[datatype]?.exec(raw);
    if(!match)return null;
    const [year,month,day,hour,minute,second]=match.slice(1).map(Number);
    if(year<1||month!==undefined&&(month<1||month>12)||hour!==undefined&&(hour>23||minute>59||second>59))return null;
    if(day!==undefined){
        const leap=year%4===0&&(year%100!==0||year%400===0);
        if(day<1||day>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1])return null;
    }
    return {low:String(year),high:String(year+1),upperOpen:true,precision:'reported-year'};
}
const array=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const iri=value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/iu.test(value);
const text=value=>typeof value==='string'&&value.length<=220&&Boolean(value.trim());
const profileKeys=new Set(['id','type','name','dimension','basis','unit','predicate','subject_type','entity_class','projection','language','datatype','neutral','neutral_type']);
const miss=(reason,details={})=>result({reason,...details},'The RDF source did not establish a comparable recorded civil year.',
    {status:'not-found',epistemic:'summary'});

/** Build tools advertised by this source's declared measurement projection. */
export function createRdfMeasurementTools(profileText,{linkedManifest}={}){
    if(linkedManifest!==undefined&&!/^[a-f0-9]{64}$/u.test(linkedManifest))throw Error('Invalid linked RDF measurement scope');
    const {wires}=parseSop(profileText);
    if(!wires.length)throw Error('Missing RDF measurement profile');
    return wires.map(rule=>{
        const {name,dimension,basis,unit,predicate,subject_type,projection,entity_class}=rule;
        const languages=array(rule.language), allowedDatatypes=array(rule.datatype), acceptedQualifiers=array(rule.neutral);
        const acceptedTypeQualifiers=array(rule.neutral_type);
        if(rule.type!=='rdf-source.measurement'||Object.keys(rule).some(key=>!profileKeys.has(key))||
            projection!=='civil-year'||unit!=='year'||![name,dimension,basis,unit].every(text)||!iri(predicate)||!iri(subject_type)||entity_class!==undefined&&!text(entity_class)||
            !languages.length||languages.length>8||languages.some(value=>typeof value!=='string'||value.length>40||value!==value.toLowerCase())||
            !allowedDatatypes.length||!allowedDatatypes.every(value=>Object.hasOwn(predicates,value))||
            ![acceptedQualifiers,acceptedTypeQualifiers].every(list=>list.length<=32&&list.every(iri)))
            throw Error('Invalid RDF measurement provider declaration');
        const concept='source-measurement';
        const fields={selector:'string',dimension:'string',operand:'Record'};
        return semanticTool({
            name,kind:'read',family:'knowledge',description:'Read a recorded civil year from an attributed RDF literal.',
            nativeParameters:true,parameterOnly:true,inputFields:[],continueOnMiss:true,
            parameters:[field('selector','string'),...(linkedManifest?[field('linkedSubject','Record')]:[])],
            ...(linkedManifest&&{parameterNeeds:[linkedIdentityRequirement('selector',linkedManifest)]}),
            outputs:[field('operand','Record')],
            observedFacts:[{concept,fields,required:true,constants:{dimension},
                parameters:{selector:'selector'},outputs:{operand:'operand'}}],
            run({selector,linkedSubject},{rdfSource,openRdfSource,signal}){
                let source;
                try{source=rdfSource??openRdfSource?.();}catch{return miss('source-unavailable');}
                const entity=linkedManifest?exactOperandIdentity(source,linkedSubject,selector,subject_type,acceptedTypeQualifiers,signal):
                    source?.resolveIdentity(selector,{languages,requiredClass:subject_type,neutralTypeQualifiers:acceptedTypeQualifiers,signal});
                if(entity?.status!=='ok')return miss(entity?.status??'source-unavailable',
                    entity?.status==='ambiguous'?{candidates:entity.candidates,truncated:entity.truncated}:
                    entity?.status==='unverified-type'?{identity:entity.identity,typeEvidence:entity.typeEvidence}:{});
                const found=source.readPredicate(entity.identity,predicate,{signal});
                if(found.status!=='ok'||!found.complete)return miss(found.status);
                const distinct=new Map(found.rows.map(row=>[JSON.stringify(row.object.slice(0,4)),row.object]));
                if(distinct.size!==1)return miss('ambiguous-source-values',{values:found.rows});
                const [term]=distinct.values();
                const interval=allowedDatatypes.includes(term[2])&&projectRecordedCivilYear(term);
                if(!interval)return miss('unsupported-date-literal',{values:found.rows});
                if(found.rows.some(row=>!row.qualifiersComplete||row.qualifiers.some(edge=>!acceptedQualifiers.includes(edge.predicate))))
                    return miss('unresolved-claim-qualifiers',{values:found.rows});
                const [first]=found.rows;
                const citation={...first.citation,recordId:entity.identity.iri,sourceField:predicate,
                    literal:{lexical:term[1],datatype:term[2],language:term[3]}};
                const operand={dimension,basis,unit,selector,record:{id:entity.identity.iri,name:selector},
                    reported:interval.low+' CE',revision:entity.identity.manifestSha256,citation,interval,
                    ...(entity_class&&{classification:{name:entity_class,recordId:entity.identity.iri,
                        revision:entity.identity.manifestSha256,source:citation.source,type:subject_type,evidence:entity.typeCitations}}),
                    sourceRecord:{identity:entity.identity,typeCitations:entity.typeCitations,typeEvidence:entity.typeEvidence,assertions:found.rows}};
                return result({operand},selector+' has recorded civil year '+operand.reported+' for '+basis+'.',
                    {epistemic:'observed',evidence:[citation],facts:[{concept,selector,dimension,operand}]});
            }
        });
    });
}

function exactOperandIdentity(source,identity,selector,type,neutralTypeQualifiers,signal){
    if(!source||!scopedLinkedIdentity(identity,selector,source))return {status:'unverified-identity'};
    const proof=source.proveType(identity,type,{neutralTypeQualifiers,signal});
    if(!proof.path)return {status:'unverified-type',identity,typeEvidence:proof};
    return {status:'ok',identity,typeCitations:proof.path.map(row=>row.citation),typeEvidence:proof};
}
