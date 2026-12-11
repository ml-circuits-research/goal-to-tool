import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {openPositiveRdfSource,openRdfSource} from '../../skills/rdf-source/store.mjs';
import {contentHash} from './rdf-wires.mjs';

const names=['schema','taxonomy','facts','meta','labels'];
const schema='http://www.w3.org/ns/shacl#';
const rdfs='http://www.w3.org/2000/01/rdf-schema#';
const fromProperty='http://yago-knowledge.org/schema#fromProperty';
const [directory,censusDir,directClaimsFile,directClaimsDigest,output,coverage='positive-subset']=process.argv.slice(2);
if(!['complete','positive-subset'].includes(coverage)||!output||!/^[a-f0-9]{64}$/u.test(directClaimsDigest))
    throw Error('Usage: node build-yago-property-hypotheses.mjs SCOPE_DIRECTORY CENSUS_DIRECTORY DIRECT_CLAIMS_JSON SHA256 NEW_OUTPUT [positive-subset|complete]');
const positive=coverage==='positive-subset';
const manifest=contentHash(await readFile(join(directory,positive?'positive-scope.sop':'release.sop')));
const open=positive?openPositiveRdfSource:openRdfSource;
const store=open({directory,manifestSha256:manifest,requiredComponents:positive?names.slice(0,-1):names});
try{
    const directText=await readFile(directClaimsFile,'utf8');
    if(contentHash(directText)!==directClaimsDigest)throw Error('Wikidata directClaim digest mismatch');
    const claims=new Map();
    for(const [index,row] of JSON.parse(directText).results.bindings.entries()){
        const property=row.property?.value,claim=row.directClaim?.value;
        if(row.property?.type!=='uri'||row.directClaim?.type!=='uri'||
            !/^http:\/\/www\.wikidata\.org\/entity\/P[1-9][0-9]*$/u.test(property)||
            !/^http:\/\/www\.wikidata\.org\/prop\/direct\/P[1-9][0-9]*$/u.test(claim))
            throw Error('Invalid archived Wikidata directClaim row');
        const list=claims.get(claim)??[];
        list.push({property:property.split('/').at(-1),propertyIri:property,claim,
            citation:{id:directClaimsDigest+':'+(index+1),url:'https://query.wikidata.org/sparql',
                source:'Archived Wikidata directClaim export',sourceRevision:directClaimsDigest,ordinal:index+1}});
        claims.set(claim,list);
    }
    const docs=new Map(store.componentDocuments().map(row=>[row.component,row]));
    const inventory=new Map();
    function entry(predicate){
        if(!inventory.has(predicate))inventory.set(predicate,{predicate,declared:false,forward:false,reverse:false,
            assertedComponents:[],annotationOnly:true,labelled:false,described:false,quoted:false});
        return inventory.get(predicate);
    }
    const censuses={};
    for(const name of names){
        const bytes=await readFile(join(censusDir,name+'.json'));
        const census=JSON.parse(bytes);
        const authorized=positive&&name==='labels'?contentHash(bytes)===contentHash(await readFile(join(directory,'labels.json'))):
            docs.get(name)?.digest===census.archiveSha256&&docs.get(name)?.entry===census.entry;
        if(!authorized||census.component!==name||Object.values(census.predicates).reduce((a,b)=>a+b,0)!==census.quads)
            throw Error('Predicate census does not match the source scope: '+name);
        censuses[name]=contentHash(bytes);
        for(const predicate of Object.keys(census.embeddedPredicates??{}))entry(predicate).quoted=true;
        for(const predicate of Object.keys(census.predicates)){
            const row=entry(predicate);
            if(name!=='meta'){
                row.assertedComponents.push(name);
                row.annotationOnly=false;
            }
        }
    }
    const paths=store.schemaStatements(schema+'path',['schema']);
    const datatypes=new Set(store.schemaStatements(schema+'datatype',['schema']).map(row=>row.subject));
    const labels=new Set(store.schemaStatements(rdfs+'label',['schema']).map(row=>row.subject));
    const descriptions=new Set(store.schemaStatements(rdfs+'comment',['schema']).map(row=>row.subject));
    const byShape=new Map();
    for(const path of paths){
        if(path.object[0]!=='iri')continue;
        const row=entry(path.object[1]);
        row.declared=true;
        row.labelled||=labels.has(path.subject)||labels.has(row.predicate);
        row.described||=descriptions.has(path.subject)||descriptions.has(row.predicate);
        row.forward=true;
        row.reverse||=!datatypes.has(path.subject);
        const list=byShape.get(path.subject)??[];
        list.push(path);
        byShape.set(path.subject,list);
    }
    const mappings=[],unjoinedMappings=[];
    for(const origin of store.schemaStatements(fromProperty,['schema'])){
        for(const path of byShape.get(origin.subject)??[]){
            const predicate=path.object[1],claim=origin.object[0]==='iri'?origin.object[1]:null;
            const matched=claims.get(claim)??[];
            if(!matched.length)unjoinedMappings.push({predicate,origin:origin.object,shape:origin.subject,
                evidence:[origin.citation,path.citation]});
            for(const source of matched){
                const {citation,...property}=source;
                mappings.push({...property,predicate,shape:origin.subject,evidence:[origin.citation,path.citation,citation]});
            }
        }
    }
    const joined=new Set(mappings.map(row=>row.predicate));
    for(const row of inventory.values())row.crosswalk=joined.has(row.predicate)?'joined':'unjoined';
    const order=(a,b)=>a.predicate.localeCompare(b.predicate,'en');
    const pack={version:1,manifest,directClaimsSha256:directClaimsDigest,censuses,inventory:[...inventory.values()].sort(order),
        mappings:mappings.sort(order),unjoinedMappings:unjoinedMappings.sort(order)};
    const text=JSON.stringify(pack)+'\n';
    await writeFile(resolve(output),text,{flag:'wx'});
    console.log(JSON.stringify({manifest,sha256:contentHash(text),predicateCount:inventory.size,
        mappedPredicates:new Set(mappings.map(row=>row.predicate)).size,mappingOccurrences:mappings.length,
        unjoinedOccurrences:unjoinedMappings.length}));
}finally{store.close();}
