import assert from 'node:assert/strict';
import test from 'node:test';
import {access,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {zipSync} from 'fflate';
import {serializeCircuit} from '../../lib/sop.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {projectNamedProperty,readCatalogGoalResult} from '../catalog-read/native-focus.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';
import {importRdf} from '../../tools/knowledge-import/import-rdf.mjs';
import {createRdfPropertySource} from './property.mjs';
import {buildRdfFieldCapabilities} from './build-field-capabilities.mjs';

const defaultChecker=fileURLToPath(new URL('../../../soplang-nlu/lib/schema.mjs',import.meta.url));
const checker=process.env.SOP_GRAPH_UPSTREAM_SCHEMA??defaultChecker;
const available=await access(checker).then(()=>true,()=>false);
const ref=id=>({$ref:id});
const goal=(await readFile(new URL('../catalog-read/native-goals.sop',import.meta.url),'utf8'))
    .split('\n').filter(line=>line.startsWith('@source_focus_named_')&&!line.startsWith('@source_focus_named_summary')).join('\n')+'\n';
const profiles=[
    {name:'a',fields:['color','texture']},
    {name:'b',fields:['width','height']},
    {name:'c',fields:['mass','depth']}
];
const stems=['Arden','Birch','Cairn','Dover','Elder','Flint','Glade','Harbor','Islet','Juniper',
    'Kestrel','Larch','Meadow','North','Orchid','Pebble','Quartz','Reed','Slate','Thorn'];

async function fixture(dir,{name,fields}){
    const input=join(dir,name+'-input');
    await mkdir(input);
    const heads='@prefix e: <urn:panel:'+name+':> .\n'+
        '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n'+
        '@prefix sh: <http://www.w3.org/ns/shacl#> .\n'+
        '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n';
    const schema=heads+fields.map((field,index)=>
        `e:shape${index} rdfs:label "${field}"@en; sh:path e:${field}; sh:datatype xsd:decimal .`).join('\n');
    const records=heads+stems.map((stem,index)=>
        `e:item${index} rdfs:label "${stem}"@en; e:${fields[0]} "${index+1}.0040"^^xsd:decimal`+
        (index%2===0?`; e:${fields[1]} "${index+1}.0090"^^xsd:decimal`:'')+' .').join('\n');
    const files=[];
    for(const [component,text] of Object.entries({schema,records})){
        const archive=component+'.zip', entry=component+'.ttl';
        const bytes=zipSync({[entry]:Buffer.from(text)});
        await writeFile(join(input,archive),bytes);
        files.push({name:component,archive,entry,bytes:bytes.length,sha256:contentHash(bytes),release:'Panel '+name,
            origin:'https://example.test/'+name+'/'+archive,publisher:'Independent fixture',license:'CC0-1.0',complete:true});
    }
    const directory=join(dir,name);
    await importRdf({components:files,input,output:directory,schemaChecker:checker,reserve:0,indexMode:'online'});
    const entries=await Promise.all(files.map(async file=>({id:ref(file.name),type:'rdf-source.component',name:file.name,
        directory:file.name,manifest_digest:contentHash(await readFile(join(directory,file.name,'manifest.sop')))})));
    const manifest=serializeCircuit([{id:ref('release'),type:'rdf-source.release',name:'Applicability panel '+name,
        version:'Panel '+name,coverage:'complete',component:entries.map(row=>row.id)},...entries]);
    await writeFile(join(directory,'release.sop'),manifest);
    const profile='@profile rdf-source.property name="panel.read-'+name+'" version="Panel '+name+'"'+
        ' component="schema" component="records" ontology="schema" language="en"'+
        ' path="http://www.w3.org/ns/shacl#path" property_type="http://www.w3.org/1999/02/22-rdf-syntax-ns#Property"\n';
    const descriptor={directory,manifestSha256:contentHash(manifest)};
    const index=buildRdfFieldCapabilities(profile,descriptor);
    assert.equal(index.fields,fields.length);
    assert.equal(index.entries,fields.length);
    assert.match(index.text,/XMLSchema#decimal/u);
    return {profile,descriptor,index};
}

function request(field,name){
    return projectNamedProperty('@q semantic-goal.query concept="'+field+'" possessor="'+name+'"\n',
        {text:'What is the '+field+' of '+name+'?'}).requestText;
}

test('closed source metadata reduces calls across a frozen source-defined panel without changing verdicts',
    {skip:!available},async t=>{
        const dir=await mkdtemp(join(tmpdir(),'rdf-applicability-'));
        t.after(()=>rm(dir,{recursive:true,force:true}));
        const installations=[];
        for(const profile of profiles)installations.push(await fixture(dir,profile));
        const official=await import(pathToFileURL(resolve(checker)).href);
        const schema=await readFile(new URL('schema.sop',import.meta.url),'utf8');
        assert.deepEqual(official.checkSchema(schema),[]);
        const wireSchema=official.loadSchema(schema);
        for(const installation of installations)assert.deepEqual(official.checkCircuit(installation.index.text,wireSchema),[]);
        const build=(closed,broken=false)=>{
            const sources=installations.map(({profile,descriptor,index},position)=>createRdfPropertySource(profile,descriptor,
                position<2&&closed?(broken&&position===0?{...index,sha256:'0'.repeat(64)}:index):undefined));
            t.after(()=>sources.forEach(read=>read.close()));
            const definitions=sources.flatMap(source=>source.tools);
            const compiled=buildToolCatalog(definitions);
            return createThinkingSession({definitions,compiled:{...compiled,catalogText:compiled.catalogText+goal}});
        };
        const baseline=build(false), guarded=build(true);
        const panel=[
            ...profiles.flatMap(({name,fields})=>fields.flatMap((field,position)=>stems.map((stem,index)=>
                ({stem,field,arm:name,value:position===0||index%2===0?`${index+1}.${position===0?'0040':'0090'}`:undefined})))),
            ...['length','radius','diameter','capacity','density','resistance'].flatMap(field=>stems.map(stem=>({stem,field,arm:'outside'})))
        ];
        const subtotal={};
        for(const {stem,field,value,arm} of panel){
            const asked=request(field,stem);
            const group=subtotal[arm]??={cases:0,solves:0,baselineCalls:0,guardedCalls:0};
            group.cases++;
            for(const [i,session] of [baseline,guarded].entries()){
                const response=await session.submitText(asked);
                const ready=readCatalogGoalResult(response);
                assert.equal(response.status,value?'solved':'blocked',`${arm}/${field}/${stem}`);
                assert.equal(ready?.value.values[0].term[1],value);
                if(value){
                    assert.equal(ready.value.citations[0].sourceField,`urn:panel:${arm}:${field}`);
                    if(i)group.solves++;
                }
                group[i?'guardedCalls':'baselineCalls']+=response.result.calls.length;
                if(i){
                    const tools=response.result.calls.map(row=>row.tool);
                    assert.ok(tools.every(name=>name==='panel.read-c'||name===`panel.read-${arm}`));
                    assert.ok(tools.includes(arm==='outside'?'panel.read-c':`panel.read-${arm}`));
                }
            }
        }
        const broken=await build(true,true).submitText(request('color','Arden'));
        assert.equal(broken.status,'blocked');
        assert.ok(broken.result.diagnosis.issues.some(issue=>issue.kind==='adapter_unavailable'&&
            issue.detail.includes('sidecar')));
        assert.ok(!broken.result.calls.some(call=>call.tool==='panel.read-a'));
        const revised=await fixture(dir,{name:'revision',fields:['radius','depth']});
        const source=createRdfPropertySource(revised.profile,revised.descriptor,revised.index);
        t.after(()=>source.close());
        const compiled=buildToolCatalog(source.tools);
        const revisedSession=createThinkingSession({definitions:source.tools,compiled:{...compiled,catalogText:compiled.catalogText+goal}});
        const revisedAnswer=await revisedSession.submitText(request('radius','Arden'));
        assert.equal(revisedAnswer.status,'solved');
        assert.equal(readCatalogGoalResult(revisedAnswer).value.values[0].term[1],'1.0040');
        assert.deepEqual(revisedAnswer.result.calls.map(row=>row.tool),['panel.read-revision']);
        t.diagnostic(JSON.stringify(subtotal));
    });
