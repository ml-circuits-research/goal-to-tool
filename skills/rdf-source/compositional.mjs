import {parseSop} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {compileQueryRoles,readCompositionalQuery} from '../compositional-query/index.mjs';
import {relationSet} from '../compositional-query/cardinality.mjs';
import {linkedIdentityRequirement,readExternalRdfIdentity,scopedLinkedIdentity} from './linked-identity.mjs';
import {displayRdfTerm,resolveRdfField} from './property.mjs';

const named='rdf-composition-named-anchor';
const ownerConcept='rdf-composition-owner';
export const composedRdfValues='observed-composed-rdf-values';
const keyPorts={subject:'Record',field:'string',criteria:'Record'};
const iri=value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/iu.test(value)&&value.length<=2048;
const miss=(reason='rdf-composition-unresolved')=>result({reason},'The RDF source did not establish this query binding.',
    {status:'not-found',epistemic:'summary'});
const usable=row=>row.qualifiersComplete&&!row.qualifiers.length;
const evidenceUnion=rows=>[...new Map(rows.map(row=>[row.id,row])).values()];
const ports=shape=>Object.entries(shape).map(([name,type])=>field(name,type));
const params=shape=>Object.fromEntries(Object.keys(shape).map(key=>[key,key]));
const need=(concept,parameters,constants)=>({concept,parameters,constants});

function effect(concept,keys,output,datatype='Record',options={}){
    return {concept,fields:{...keys,[output]:datatype,...(options.manifest&&{manifest:'string'})},
        parameters:params(keys),outputs:{[output]:output},
        ...(options.manifest&&{constants:{manifest:options.manifest}}),
        ...(options.outcomes&&{outcomes:options.outcomes,provide:false})};
}

function tool(name,description,inputs,outputs,requirements,observedFacts,run,kind='read'){
    return semanticTool({name,description,kind,family:'knowledge',nativeParameters:true,parameterOnly:true,
        inputFields:[],continueOnMiss:true,parameters:ports(inputs),outputs:ports(outputs),
        parameterNeeds:requirements,observedFacts,run});
}

function observation(concept,keys,role,value,citations,summary,additional=[]){
    return result({[role]:value},summary,{epistemic:'observed',evidence:citations,
        facts:[{concept,...keys,[role]:value},...additional]});
}

function compileFrames(text,roles){
    const frames=new Map();
    for(const row of parseSop(text).wires){
        const role=roles.frames.get(row.relation);
        const allowed=['id','type','relation','predicate','anchor_role','answer_role','direction','provenance'];
        if(row.type!=='rdf-source.composition-frame'||!role||Object.keys(row).length!==allowed.length||
            Object.keys(row).some(key=>!allowed.includes(key))||frames.has(row.relation)||
            role.anchorRole!==row.anchor_role||role.answerRole!==row.answer_role||!iri(row.predicate)||
            !['forward','reverse'].includes(row.direction)||!/^https:\/\//u.test(row.provenance))
            throw Error('Invalid RDF relation-frame declaration');
        frames.set(row.relation,row);
    }
    return frames;
}

export function checkRdfCompositionNode(criteria,roles){
    if(typeof criteria?.originalSemanticGoal!=='string')return null;
    const ir=readCompositionalQuery(criteria.originalSemanticGoal,{roles});
    const node=ir?.nodes.find(row=>row.id===criteria.node);
    if(!node)return null;
    const checked={originalSemanticGoal:ir.originalSemanticGoal,node:node.id,
        ...(criteria.label===undefined?{pending:node.pending,...(node.selector&&{selector:node.selector}),
            ...(node.criterion&&{criterion:node.criterion})}:{label:node.anchor?.label,pending:[]})};
    return stableKey(checked)===stableKey(criteria)?node:null;
}

function rowCitations(rows,extra=[]){
    return evidenceUnion([...rows.flatMap(row=>[row.citation,...row.qualifiers.map(qualifier=>qualifier.citation)]),...extra]);
}

function terms(rows){
    const distinct=new Map();
    for(const row of rows){
        const key=stableKey(row.term), existing=distinct.get(key);
        if(existing)existing.evidence.push(row.citation.id);
        else distinct.set(key,{type:row.term[0]==='iri'?'entity':'literal',key,
            label:displayRdfTerm(row.term)??key,term:row.term,evidence:[row.citation.id]});
    }
    return [...distinct.values()];
}

export function createRdfCompositionalTools({rolesText,framesText='',profile,bridge,manifest,open}){
    const roles=compileQueryRoles(rolesText);
    const getSource=()=>{try{return open();}catch{return null;}};
    const frames=compileFrames(framesText,roles);
    const prefix=profile.name+'.composition';
    const binds=(iri,citations)=>({id:iri,iri,release:profile.version,manifestSha256:manifest,citations});
    const scoped=subject=>subject?.manifestSha256===manifest&&subject.release===profile.version&&subject.id===subject.iri&&
        iri(subject.iri)&&Array.isArray(subject.citations)&&subject.citations.length>0;
    function literalName(criteria){
        const node=checkRdfCompositionNode(criteria,roles);
        if(!node)return undefined;
        return criteria.label??(node.operation==='identity'&&!node.pending.length?node.selector:undefined);
    }
    const tools=[
        tool(prefix+'.read-anchor','Bind the exact proper name from the original compositional query node.',
            {criteria:'Record'},{name:'string'},[],[effect(named,{criteria:'Record'},'name','string')],
            ({criteria})=>{
                const name=literalName(criteria);
                return name?observation(named,{criteria},'name',name,[],'The original query identifies this named anchor.'):miss();
            },'pure'),
        tool(prefix+'.bind-anchor','Bind an independently linked named identity to the original query node.',
            {criteria:'Record',name:'string',linkedSubject:'Record'},{identity:'Record'},
            [need(named,{criteria:'criteria',name:'name'}),linkedIdentityRequirement('name',manifest)],
            [effect('composed-query-identity',{criteria:'Record'},'identity')],
            ({criteria,name,linkedSubject})=>{
                const store=getSource();
                if(!store||name!==literalName(criteria)||!scopedLinkedIdentity(linkedSubject,name,store))return miss();
                const identity=binds(linkedSubject.iri,linkedSubject.citations);
                return observation('composed-query-identity',{criteria},'identity',identity,identity.citations,
                    'The source records the exact linked identity for the requested anchor.');
            }),
        tool(prefix+'.scope-owner','Resolve a previously bound identity in the RDF evidence scope.',
            {subject:'Record'},{owner:'Record'},[],[effect(ownerConcept,{subject:'Record'},'owner','Record',{manifest})],
            ({subject},{signal})=>{
                const store=getSource();
                if(!store)return miss('rdf-source-unavailable');
                const link=scoped(subject)?{iri:subject.iri,citations:subject.citations}:
                    readExternalRdfIdentity(store,bridge,subject,{signal});
                if(!link.iri)return miss(link.reason);
                const owner=binds(link.iri,link.citations);
                return observation(ownerConcept,{subject,manifest},'owner',owner,owner.citations,
                    'The subject is linked to this RDF source scope.');
            }),
    ];
    const requirement=need(ownerConcept,{subject:'subject',owner:'owner'},{manifest});
    for(const [concept,output,suffix] of [
        ['composed-relation-identity','identity','bind-relation'],
        ['verified-composed-property','answer','read-property'],
        ...(frames.size?[[relationSet,'collection','read-set']]:[])
    ]){
        tools.push(tool(prefix+'.'+suffix,'Read a checked compositional property from a source-bound RDF identity.',
            {...keyPorts,owner:'Record'},{[output]:'Record',values:'Record'},[requirement],
            [effect(concept,keyPorts,output),effect(composedRdfValues,keyPorts,'values','Record',{outcomes:['ok','not-found']})],
            ({owner,...keys},{signal})=>{
                const {criteria,field}=keys;
                const node=checkRdfCompositionNode(criteria,roles);
                const isSet=concept===relationSet;
                if(!node||node.selector!==field||!scoped(owner)||node.operation!==(isSet?'cardinality':'property'))return miss();
                const store=getSource();
                if(!store)return miss('rdf-source-unavailable');
                let predicate,language,direction='forward',fieldEvidence=[];
                if(isSet){
                    const frame=frames.get(field);
                    if(!frame)return miss('rdf-relation-frame-unavailable');
                    const {anchorRole,answerRole}=node.criterion;
                    if(anchorRole===frame.anchor_role&&answerRole===frame.answer_role)direction=frame.direction;
                    else if(anchorRole===frame.answer_role&&answerRole===frame.anchor_role)
                        direction=frame.direction==='forward'?'reverse':'forward';
                    else return miss();
                    predicate=frame.predicate;
                    fieldEvidence=[{id:frame.id.$ref+':'+predicate,url:frame.provenance}];
                }else{
                    const relation=resolveRdfField(store,field,profile,signal);
                    if(relation.status!=='ok')return miss('rdf-field-'+relation.status);
                    ({predicate,language}=relation);
                    fieldEvidence=relation.evidence;
                }
                const read=direction==='forward'?store.readPredicate(owner,predicate,{limit:32,signal}):
                    store.readIncoming(owner.iri,predicate,{limit:32,signal});
                const rows=(read.rows??[]).map(row=>({...row,term:direction==='forward'?row.object:row.subject}))
                    .filter(row=>language===undefined||row.term[0]==='literal'&&row.term[3]===language);
                if(!rows.length)return miss('rdf-scoped-source-miss');
                const citations=rowCitations(rows,[...owner.citations,...fieldEvidence]);
                const values={owner,predicate,direction,rows,citations,complete:read.complete,scope:store.scopeEvidence,criteria};
                const observed={concept:composedRdfValues,...keys,values};
                const unresolved=()=>result({values},'The RDF source records related values. The requested binding remains open.',
                    {status:'not-found',epistemic:'summary',evidence:citations,facts:[observed]});
                const pending=node.pending.length||node.criterion?.frameSlots.some(slot=>slot.state==='pending')||
                    node.criterion?.count?.slots.some(slot=>slot.state==='pending');
                if(isSet){
                    if(pending)return unresolved();
                    const eligible=rows.filter(row=>usable(row)&&['iri','literal'].includes(row.term[0]));
                    const recorded=terms(eligible);
                    if(!recorded.length)return unresolved();
                    const collection={source:store.release,revision:manifest,predicate,direction,
                        complete:read.complete&&rows.length===eligible.length,values:recorded,evidence:citations};
                    return observation(concept,keys,output,collection,citations,'The RDF source records these scoped relation members.',[observed]);
                }
                if(pending||!read.complete||!rows.every(usable))return unresolved();
                const exact=terms(rows);
                if(output==='identity'){
                    if(exact.length!==1||exact[0].type!=='entity')return unresolved();
                    return observation(concept,keys,output,binds(exact[0].term[1],citations),citations,
                        'The RDF source establishes one related identity.',[observed]);
                }
                if(exact.some(row=>row.term[0]==='blank'||row.term[0]==='quoted'))return unresolved();
                const answer={values:exact,citations};
                const summary=store.release+' records “'+field+'” as '+new Intl.ListFormat('en').format(exact.map(row=>row.label))+'.';
                return observation(concept,keys,output,answer,citations,summary,[observed]);
            }));
    }
    return tools;
}
