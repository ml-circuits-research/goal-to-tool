import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop,validateWires} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {readFactualQuery} from '../factual/index.mjs';
import {normalizeKey} from '../factual/keys.mjs';

const list=value=>value===undefined?[]:[value].flat();
const binding=(required,optional={})=>({fields:Object.fromEntries([
    ...Object.entries(required).map(([key,type])=>[key,{type,required:true}]),
    ...Object.entries(optional).map(([key,type])=>[key,{type}])
])});
const schemas={
    'catalog-read.profile':binding({name:'string',world:'string',record:'string',title:'string'}),
    'catalog-read.attribute':binding({profile:'ref',label:'string',field:'string',alias:'term'}),
    'catalog-read.frame':binding({attribute:'ref',predicate:'string',entity:'string',tense:'string'},
        {asked:'string',container:'string',qualifier:'string',value:'string'})
};
const rejectedSurface=/\b(?:not|never|and|or|unless|except|without|my|mine|our|used to|after|before|during|citizenship|nationality|exact date)\b|n['’]t\b/iu;
const words=value=>normalizeKey(value).match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ')??'';
const only=(wire,fields)=>wire&&wire.slots.every(slot=>fields.includes(slot.key));
const marker=token=>/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’. \-]{0,219}$/u.test(token);

export function compileCatalogRead(source) {
    if(typeof source!=='string'||source.length>16384)throw TypeError('Invalid catalog-read rules');
    const {wires}=parseSop(source);
    if(validateWires(wires,schemas).length)throw TypeError('Malformed catalog-read policy');
    const of=(kind)=>wires.filter(wire=>wire.type==='catalog-read.'+kind);
    const profiles=new Map(of('profile').map(row=>[row.id.$ref,row]));
    const attributes=new Map(of('attribute').map(row=>[row.id.$ref,row]));
    const aliases=new Map();
    for(const attribute of attributes.values()) {
        if(!profiles.has(attribute.profile.$ref)||!/^[a-z_]{1,48}$/u.test(attribute.field))
            throw TypeError('Malformed declared catalog field');
        for(const alias of list(attribute.alias)) {
            const key=normalizeKey(alias), values=aliases.get(key)??[];
            values.push(attribute);
            aliases.set(key,values);
        }
    }
    const frames=of('frame');
    for(const frame of frames) if(!attributes.has(frame.attribute.$ref)||(!frame.asked&&!frame.container)||
        !['agent','theme','topic','possessor'].includes(frame.entity)||
        frame.asked&&!['theme','time','location','quantity','topic'].includes(frame.asked)||
        frame.qualifier&&(!['purpose','manner'].includes(frame.qualifier)||typeof frame.value!=='string'))
        throw TypeError('Invalid declared catalog semantic frame');

    return (sop,text)=>{
        if(typeof sop!=='string'||sop.length>8192||typeof text!=='string'||text.length>600||
            !text.trim().endsWith('?')||rejectedSurface.test(text)||/[;!?]\s*\S/u.test(text.trim())||
            !/\b(?:what|which|where|when|whose|how many)\b/iu.test(text))return null;
        const checked=checkSemanticGoal(sop), [root]=checked.wires;
        if(!checked.ok||root?.type!=='semantic-goal.query'||checked.wires.length>4)return null;
        const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
        const candidate=[];
        const stated=words(text);
        const contains=value=>(' '+stated+' ').includes(' '+words(value)+' ');
        const literal=readFactualQuery(sop);
        if(literal&&contains(literal.entity)) {
            const seen=new Set();
            for(const key of [literal.attribute,literal.alternativeAttribute])for(const field of aliases.get(key)??[]) {
                if(seen.has(field.id.$ref)||!contains(key))continue;
                seen.add(field.id.$ref);
                candidate.push({entity:literal.entity,field});
            }
        }
        for(const frame of frames) {
            const used=new Set([root.id]);
            const event=frame.container&&root.attrs.concept===frame.container&&only(root,['concept','property'])?
                byId.get(root.attrs.property?.$ref):frame.container?null:root;
            if(event?.type!=='semantic-goal.query'||event.attrs.concept!==frame.predicate||event.attrs.tense!==frame.tense||
                !only(event,['concept','tense',frame.entity,frame.asked,frame.qualifier]))continue;
            const expected=frame.qualifier?'asked':frame.value??'asked';
            if(frame.asked&&event.attrs[frame.asked]!==expected||
                frame.qualifier&&event.attrs[frame.qualifier]!==frame.value||
                frame.value&&!frame.qualifier&&(!contains(frame.value)||!/\b(?:what|which)\b/iu.test(text)))continue;
            used.add(event.id);
            const bound=event.attrs[frame.entity];
            const node=byId.get(bound?.$ref);
            let entity;
            if(node?.type==='semantic-goal.query'&&only(node,['concept','name'])) {
                const names=list(node.attrs.name);
                entity=names.length?names.join(' '):node.attrs.concept;
                used.add(node.id);
            } else if(typeof bound==='string'&&bound!=='user'&&bound!=='assistant')entity=bound;
            if(!entity||!marker(entity)||!contains(entity)||used.size!==checked.wires.length)continue;
            candidate.push({entity,field:attributes.get(frame.attribute.$ref)});
        }
        const options=new Map(candidate.map(row=>[JSON.stringify([normalizeKey(row.entity),row.field.id.$ref]),row]));
        if(options.size!==1)return null;
        const [{entity,field}]=options.values();
        return {entity,attribute:field.field,label:field.label,profile:profiles.get(field.profile.$ref)};
    };
}

export function createCatalogFactReader({source,open}) {
    const project=compileCatalogRead(source);
    return {
        project,
        lower(sop,{text,syntax}={}) {
            if(!project(sop,text))return null;
            const original=Array.isArray(syntax)?syntax.join('\n'):syntax;
            return cognitiveRequest('answer.source-question',{sop,text,syntax:original??''});
        },
        async read(input,{signal}={}) {
            const requested=project(input?.sop,input?.text);
            if(!requested)return null;
            const {attribute,entity,label,profile}=requested;
            const database=await open(profile.name);
            if(!database)return null;
            const read=await database.lookup({entity,attribute,record:input.catalogChoice},{signal});
            if(!read||read.status==='not-found'||read.status==='unmatched')return null;
            if(read.status==='ambiguous') {
                const choices=read.candidates.map(candidate=>({
                    label:candidate.name+' — '+(candidate.disambiguator||'record')+' ['+candidate.id+']',
                    terms:[candidate.id,candidate.disambiguator].filter(Boolean),
                    plan:{status:'grounded',reference:true,intent:'answer.source-question',
                        requestText:cognitiveRequest('answer.source-question',{...input,catalogChoice:candidate.id}),
                        evidence:{originalSemanticGoal:input.sop,record:candidate.id}}
                }));
                const output={question:'Which record for “'+entity+'” should I use?',choices,
                    citations:read.candidates.map(candidate=>candidate.citation)};
                return result(output,output.question,{status:'invalid',epistemic:'summary'});
            }
            if(read.status==='unreported')return result(read,profile.title+' lists '+read.entity.name+
                ', but its record has no reported '+label+'.',{status:'partial',epistemic:'observed',evidence:read.citations});
            if(read.status!=='ok'||read.values.length!==1)return null;
            return result(read,'Recorded '+label+' of '+read.entity.name+': '+String(read.values[0].value)+
                '. Source: '+profile.title+'.',{epistemic:'observed',evidence:read.citations});
        }
    };
}
