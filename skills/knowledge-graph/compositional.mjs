import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {compileQueryRoles,readCompositionalQuery} from '../compositional-query/index.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {cardinalityValueKey,classDecisions,relationSet} from '../compositional-query/cardinality.mjs';
import {graphNumber} from './format.mjs';

const identityInput={criteria:'Record'};
const relationInput={criteria:'Record',subject:'Record',field:'string'};
const candidate='composed-identity-candidates';
const identity='composed-query-identity';
const relation='composed-relation-identity';
const relationCandidates='composed-relation-candidates';
const verified='verified-composed-property';
const miss=()=>result({},'The graph did not establish this query binding.',{status:'not-found',epistemic:'summary'});
const key=(hashes,id)=>({source:'wikidata5m',graph:hashes.graph,aliases:hashes.aliases,id});
const hasIdentity=(subject,hashes)=>subject?.source==='wikidata5m'&&subject.graph===hashes.graph&&
    subject.aliases===hashes.aliases&&graphNumber(subject.id,'Q')!==null;
const conceptConstraint=criteria=>criteria.pending.length===1&&criteria.pending[0].role==='concept'&&
    criteria.pending[0].kind==='string'?criteria.pending[0].value:null;
const proper=(criteria,node)=>node&&criteria.selector===node.selector;
const emitter=(concept,args,output,value,citations,context={})=>result({[output]:value},context.summary??'Read from the graph snapshot.',{
    epistemic:context.epistemic??'observed',evidence:citations,facts:[{concept,...args,[output]:value}],
});
function capability(name,concept,inputs,parameters,output,handler,parameterNeeds=[]) {
    return semanticTool({name,description:'Read scoped evidence from the source graph.',kind:'read',family:'knowledge',
        parameterOnly:true,nativeParameters:true,continueOnMiss:true,inputFields:[],
        parameterNeeds,parameters:Object.entries(inputs).map(([role,type])=>field(role,type)),outputs:[field(output,'Record')],
        observedFacts:[{concept,required:true,parameters,outputs:{[output]:output},
            fields:{...Object.fromEntries(Object.keys(parameters).map(role=>[role,inputs[role]])),[output]:'Record'}}],run:handler});
}

export function createGraphCompositionalStrategy({rolesText,sourceText,contractText}){
    const roles=compileQueryRoles(rolesText);
    // Source metadata owns the classification relation. The provider does not choose one.
    const declarations=parseSop(sourceText).wires;
    const source=declarations.find(row=>row.type==='graph-composition.source');
    if(!source||Object.keys(source).length!==3||graphNumber(source.classification,'P')===null)
        throw Error('Expected a graph classification relation declaration');
    const classification=source.classification;
    const frames=new Map();
    for(const row of declarations.filter(row=>row!==source)){
        const expected=roles.frames.get(row.predicate);
        if(row.type!=='graph-composition.frame'||Object.keys(row).length!==8||!expected||
            expected.anchorRole!==row.anchor_role||expected.answerRole!==row.answer_role||
            !['forward','reverse'].includes(row.direction)||graphNumber(row.property,'P')===null||
            row.provenance!=='https://www.wikidata.org/wiki/Property:'+row.property||frames.has(row.predicate))
            throw Error('Invalid graph frame declaration');
        frames.set(row.predicate,row);
    }
    const verifyCriteria=criteria=>{
        if(typeof criteria?.originalSemanticGoal!=='string')return null;
        const ir=readCompositionalQuery(criteria.originalSemanticGoal,{roles});
        const node=ir?.nodes.find(row=>row.id===criteria.node);
        if(!node)return null;
        if(criteria.label!==undefined)return node.anchor?.label===criteria.label&&criteria.pending?.length===0?node:null;
        if(!proper(criteria,node)||stableKey(criteria.pending)!==stableKey(node.pending)||
            stableKey(criteria.criterion??null)!==stableKey(node.criterion??null))return null;
        return node;
    };
    const sourceEvidence=(read,subject,hashes,direction='forward')=>{
        const [anchor,target]=direction==='reverse'?['object','subject']:['subject','object'];
        if(!['ok','partial'].includes(read.status)||read.direction!==direction||read.entity?.id!==subject.id||graphNumber(read.relation?.id,'P')===null||
            !read.citations?.length||read.citations.some(row=>row.sourceRevision!==hashes.graph||row[anchor]!==subject.id||
                row.predicate!==read.relation.id||typeof row.url!=='string'||!row.url.startsWith('https://')||
                typeof row.id!=='string'||!Number.isSafeInteger(row.row)||row.row<1)||
            read.values.some(value=>!read.citations.some(row=>row[target]===value.id)))return null;
        return read.citations;
    };
    const tools=[
        capability('graph.collect-query-identities',candidate,identityInput,{criteria:'criteria'},'candidates',
            async ({criteria},{graphStore,signal})=>{
                const node=verifyCriteria(criteria), label=criteria?.label??(node?.operation==='identity'?node.selector:null);
                if(!node||!label)return miss();
                const hits=await graphStore.inspectEntityAliases(label,{signal});
                const hashes=graphStore.snapshot.hashes;
                if(hits.status!=='ok'||!hits.candidates.length||hits.candidates.some(row=>
                    graphNumber(row.record.id,'Q')===null||row.evidence?.entity!==row.record.id||
                    ![hashes.aliases,hashes.graph].includes(row.evidence.sourceRevision)))return miss();
                const value={rows:hits.candidates.map(row=>({identity:key(hashes,row.record.id),label:row.evidence.alias??label})),
                    truncated:hits.truncated};
                return emitter(candidate,{criteria},'candidates',value,hits.candidates.map(row=>row.evidence),
                    {epistemic:'candidate'});
            }),
        capability('graph.establish-query-identity',identity,{...identityInput,candidates:'Record'},{criteria:'criteria'},'identity',
            async ({criteria,candidates},{graphStore,signal})=>{
                if(!verifyCriteria(criteria)||candidates.truncated||candidates.rows?.length!==1)return miss();
                const label=criteria.label??criteria.selector;
                const found=await graphStore.resolveEntity(label,{signal});
                const hashes=graphStore.snapshot.hashes;
                const subject=candidates.rows[0].identity;
                if(found.status!=='ok'||found.record.id!==subject?.id||!hasIdentity(subject,hashes))return miss();
                const citations=[found.evidence];
                if(criteria.pending.length){
                    const required=conceptConstraint(criteria);
                    if(!required)return miss();
                    const type=await graphStore.resolveEntity(required,{signal});
                    const checked=await graphStore.lookup({entity:subject.id,attribute:classification},{signal});
                    const evidence=sourceEvidence(checked,subject,hashes);
                    if(type.status!=='ok'||checked.status!=='ok'||!evidence||
                        !checked.values.some(value=>value.id===type.record.id))return miss();
                    citations.push(type.evidence,...evidence.filter(row=>row.object===type.record.id));
                }
                return emitter(identity,{criteria},'identity',subject,citations);
            }),
        capability('graph.collect-composed-relations',relationCandidates,relationInput,
            {subject:'subject',field:'field',criteria:'criteria'},'candidates',
            async (args,{graphStore,signal})=>{
                const {subject,field,criteria}=args;
                const node=verifyCriteria(criteria),hashes=graphStore.snapshot.hashes;
                if(node?.operation!=='property'||node.selector!==field||!hasIdentity(subject,hashes))return miss();
                const read=await graphStore.lookup({entity:subject.id,attribute:field},{signal});
                const citations=sourceEvidence(read,subject,hashes);
                if(!citations)return miss();
                const rows=read.values.map(row=>({identity:key(hashes,row.id),label:row.aliases[0]??row.id}));
                return emitter(relationCandidates,args,'candidates',{rows,truncated:!read.complete,citations},citations,
                    {epistemic:'candidate'});
            }),
        ...[relation,verified].map((concept,index)=>capability(index?'graph.read-composed-property':'graph.bind-composed-relation',
            concept,{...relationInput,candidates:'Record'},{subject:'subject',field:'field',criteria:'criteria'},index?'answer':'identity',
            async ({candidates,...args},{graphStore,signal})=>{
                const {subject,field,criteria}=args;
                const node=verifyCriteria(criteria),hashes=graphStore.snapshot.hashes;
                if(node?.operation!=='property'||node.selector!==field||node.pending.length||
                    !hasIdentity(subject,hashes)||candidates.truncated||!candidates.rows?.length||
                    !index&&candidates.rows.length!==1)return miss();
                const read=await graphStore.lookup({entity:subject.id,attribute:field},{signal});
                const citations=sourceEvidence(read,subject,hashes);
                if(read.status!=='ok'||!read.complete||!citations||
                    stableKey(candidates.rows.map(row=>row.identity))!==stableKey(read.values.map(row=>key(hashes,row.id))))return miss();
                if(!index)return emitter(concept,args,'identity',key(hashes,read.values[0].id),citations);
                const values=read.values.map(row=>({identity:key(hashes,row.id),label:row.aliases[0]??row.id}));
                const summary='The graph records “'+field+'” as '+new Intl.ListFormat('en').format(values.map(row=>row.label))+'.';
                return emitter(concept,args,'answer',{values,citations},citations,{summary});
            })),
    ];
    const describedCandidates='composed-described-candidates';
    const describedChecked='composed-described-checked';
    function verifyDescription({criteria,subject,field},hashes){
        const node=verifyCriteria(criteria),frame=frames.get(field);
        if(!['described','cardinality'].includes(node?.operation)||node.selector!==field||!frame||!hasIdentity(subject,hashes))return null;
        const {anchorRole,answerRole}=node.criterion;
        if(anchorRole===frame.anchor_role&&answerRole===frame.answer_role)return {node,frame};
        if(anchorRole===frame.answer_role&&answerRole===frame.anchor_role)return {node,frame:{
            ...frame,direction:frame.direction==='forward'?'reverse':'forward'}};
        return null;
    }
    async function matching({subject},frame,graphStore,signal){
        const {direction,property}=frame;
        const read=await graphStore.lookup({entity:subject.id,attribute:property,direction,limit:8},{signal});
        const hashes=graphStore.snapshot.hashes;
        const citations=sourceEvidence(read,subject,hashes,direction);
        if(!citations||read.relation.id!==property)return null;
        const rows=read.values.map(row=>({identity:key(hashes,row.id),label:row.aliases[0]??row.id}));
        return {rows,truncated:!read.complete,citations};
    }
    async function checkClass(candidates,className,graphStore,signal){
        if(!className)return candidates;
        const {rows,citations,truncated}=candidates;
        const type=await graphStore.resolveEntity(className,{signal});
        const hashes=graphStore.snapshot.hashes;
        const values=await Promise.all(rows.map(async row=>{
            if(type.status!=='ok')return {row:{...row,classVerified:false},evidence:[]};
            const observed=await graphStore.lookup({entity:row.identity.id,attribute:classification},{signal});
            const proof=sourceEvidence(observed,row.identity,hashes)?.filter(item=>item.object===type.record.id)??[];
            return {row:{...row,classVerified:proof.length>0},evidence:proof};
        }));
        const proof=values.flatMap(item=>item.evidence);
        return {rows:values.map(item=>item.row),truncated,citations:[...citations,...proof,...(proof.length?[type.evidence]:[])]};
    }
    const scopeParams={subject:'subject',field:'field',criteria:'criteria'};
    tools.push(
        capability('graph.read-recorded-relation-set',relationSet,relationInput,scopeParams,'collection',
            async (args,{graphStore,signal})=>{
                const hashes=graphStore.snapshot.hashes;
                const verified=verifyDescription(args,hashes);
                if(verified?.node.operation!=='cardinality')return miss();
                const {direction,property}=verified.frame;
                const read=await graphStore.lookup({entity:args.subject.id,attribute:property,direction,limit:64},{signal});
                const evidence=sourceEvidence(read,args.subject,hashes,direction);
                if(!evidence||read.relation.id!==property)return miss();
                const target=direction==='forward'?'object':'subject';
                const values=read.values.map(row=>({type:'entity',key:row.id,label:row.aliases[0]??row.id,
                    evidence:evidence.filter(citation=>citation[target]===row.id).map(citation=>citation.id)}));
                const collection={source:'Wikidata5M',revision:hashes.graph,predicate:property,direction,
                    complete:read.complete,values,evidence};
                return emitter(relationSet,args,'collection',collection,evidence);
            }),
        capability('graph.check-recorded-collection-class',classDecisions,
            {...relationInput,classSelector:'string',collection:'Record'},
            {...scopeParams,classSelector:'classSelector'},'decisions',
            async ({collection,...args},{graphStore,signal})=>{
                const hashes=graphStore.snapshot.hashes;
                const verified=verifyDescription(args,hashes);
                if(verified?.node.operation!=='cardinality'||verified.node.criterion.count.className!==args.classSelector||
                    collection?.source!=='Wikidata5M'||collection.revision!==hashes.graph||
                    collection.predicate!==verified.frame.property||collection.direction!==verified.frame.direction||
                    !Array.isArray(collection.values)||collection.values.length>64||collection.values.some(row=>
                        row.type!=='entity'||!hasIdentity(key(hashes,row.key),hashes)))return miss();
                const resolved=await graphStore.resolveEntity(args.classSelector,{signal});
                if(resolved.status!=='ok')return miss();
                const rows=[];
                for(const row of collection.values){
                    signal?.throwIfAborted();
                    const read=await graphStore.lookup({entity:row.key,attribute:classification},{signal});
                    const path=sourceEvidence(read,key(hashes,row.key),hashes)?.filter(citation=>
                        citation.predicate===classification&&citation.object===resolved.record.id)??[];
                    rows.push({key:cardinalityValueKey(row),status:path.length?'member':'unknown',
                        evidence:path.length?[resolved.evidence,...path]:[]});
                }
                const evidence=[...new Map(rows.flatMap(row=>row.evidence).map(row=>[row.id,row])).values()];
                const decisions={source:collection.source,revision:collection.revision,classSelector:args.classSelector,rows};
                return emitter(classDecisions,args,'decisions',decisions,evidence);
            },[{concept:relationSet,parameters:{...scopeParams,collection:'collection'}}]),
    );
    tools.push(
        capability('graph.collect-described-candidates',describedCandidates,relationInput,scopeParams,'candidates',
            async (args,{graphStore,signal})=>{
                const verified=verifyDescription(args,graphStore.snapshot.hashes);
                const evidence=verified?.node.operation==='described'&&await matching(args,verified.frame,graphStore,signal);
                return evidence?emitter(describedCandidates,args,'candidates',evidence,evidence.citations,
                    {epistemic:'candidate'}):miss();
            }),
        capability('graph.check-described-candidates',describedChecked,{...relationInput,candidates:'Record'},scopeParams,'checked',
            async ({candidates,...args},{graphStore,signal})=>{
                const hashes=graphStore.snapshot.hashes;
                const verified=verifyDescription(args,hashes);
                const reread=verified?.node.operation==='described'&&await matching(args,verified.frame,graphStore,signal);
                if(!reread||stableKey(reread)!==stableKey(candidates))return miss();
                const checked=await checkClass(reread,verified.node.criterion.className,graphStore,signal);
                return emitter(describedChecked,args,'checked',checked,checked.citations);
            }),
    );
    for(const [concept,output,name] of [
        ['composed-described-identity','identity','graph.bind-described-result'],
        ['verified-described-entity','answer','graph.report-described-result'],
    ]){
        tools.push(capability(name,concept,{...relationInput,checked:'Record'},scopeParams,output,
            async ({checked,...args},{graphStore,signal})=>{
                const hashes=graphStore.snapshot.hashes;
                const verified=verifyDescription(args,hashes);
                if(verified?.node.operation!=='described'||verified.node.pending.length||
                    verified.node.criterion.frameSlots.some(slot=>slot.state==='pending')||
                    checked.truncated||!checked.rows?.length||checked.rows.some(row=>verified.node.criterion.className&&!row.classVerified||!hasIdentity(row.identity,hashes))||
                    output==='identity'&&checked.rows.length!==1)return miss();
                const sourceRead=await matching(args,verified.frame,graphStore,signal);
                if(!sourceRead||stableKey(await checkClass(sourceRead,verified.node.criterion.className,graphStore,signal))
                    !==stableKey(checked))return miss();
                const summary='The source records '+new Intl.ListFormat('en').format(checked.rows.map(row=>row.label))+
                    (verified.node.criterion.className?' for the requested relation and class.':' for the requested relation.');
                return emitter(concept,args,output,output==='identity'?checked.rows[0].identity:
                    {values:checked.rows,citations:checked.citations},checked.citations,{summary});
            }));
    }
    return {tools,catalogText:contractText};
}
