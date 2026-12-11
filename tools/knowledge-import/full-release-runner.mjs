import {appendFileSync,writeFileSync,renameSync,readdirSync,statSync,statfsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {importRdf,yagoComponents} from './builder/tools/knowledge-import/import-rdf.mjs';
import {parseSop,serializeCircuit} from './builder/lib/sop.mjs';
import {checkCircuit,checkSchema,loadSchema} from './checker/lib/schema.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const source=resolve(root,'..');
const components=join(root,'components');
const order=['schema','taxonomy','facts','meta','labels'];
const checker=fileURLToPath(new URL('./checker/lib/schema.mjs',import.meta.url));
const reserve=25*2**30;
const lock=128*2**20;
const hash=value=>createHash('sha256').update(value).digest('hex');
const read=path=>readFile(path,'utf8');
const ref=id=>({$ref:id});
const state={pid:process.pid,startedAt:new Date().toISOString(),status:'starting',completed:[]};
const atomic=(path,text)=>{
    writeFileSync(path+'.pending',text,{flag:'wx'});
    renameSync(path+'.pending',path);
};
function record(event,details={}){
    const fs=statfsSync(root);
    const row={...state,event,at:new Date().toISOString(),availableBytes:fs.bavail*fs.bsize,...details};
    atomic(join(root,'state.json'),JSON.stringify(row,null,2)+'\n');
    appendFileSync(join(root,'progress.jsonl'),JSON.stringify(row)+'\n');
}
function progress(){
    const stage=readdirSync(components).find(name=>name.startsWith('.rdf-import-'));
    const observed={};
    if(stage){
        const directory=join(components,stage,state.component);
        try{
            for(const item of readdirSync(directory)){
                const size=statSync(join(directory,item),{throwIfNoEntry:false})?.size??0;
                if(item.endsWith('.zip')){observed.sopParts=(observed.sopParts??0)+1;observed.sopBytes=(observed.sopBytes??0)+size;}
                else if(item==='knowledge.sqlite')observed.sqliteBytes=size;
                else if(item==='knowledge.sqlite-journal')observed.journalBytes=size;
            }
        }catch(error){if(error.code!=='ENOENT')throw error;}
    }
    record('progress',{observed});
}

const timer=setInterval(progress,30000).unref();
try{
    const intakeText=await read(join(source,'intake.json'));
    const intake=JSON.parse(intakeText);
    const definition=yagoComponents(intake);
    const manifestHashes=[];
    const fingerprint={
        importer:'4162d991bb05a82e399a47122dd0698fab134bf3',
        checker:'20d9087b360e84b860b11b8f441cc8b71b1d22c2',
        releaseSchema:'88c019314cfc371b19981f3e50191e28019d21a5',
        lockSha256:hash(await read(join(root,'builder/package-lock.json'))),
        checkerSha256:hash(await read(checker)),
        coreSchemaSha256:hash(await read(join(root,'checker/schemas/core/schema.sop'))),
        releaseSchemaSha256:hash(await read(join(root,'release-schema.sop'))),
        intakeSha256:hash(intakeText),node:process.version,sqlite:process.versions.sqlite,
        maxCores:2,reserveBytes:reserve,onlineWorkingAllowanceBytes:lock
    };
    atomic(join(root,'build-provenance.json'),JSON.stringify(fingerprint,null,2)+'\n');
    for(const name of order){
        state.component=name;
        state.status='running';
        record('component-start');
        const entry=definition.find(row=>row.name===name);
        const censusText=await read(join(source,'complete-census-v1',name+'.json'));
        const census=JSON.parse(censusText);
        if(census.archiveSha256!==entry.sha256||census.archiveBytes!==entry.bytes||census.entry!==entry.entry||
            census.component!==name||census.oversized||census.relativeIri||census.lexicalNotWellFormed)
            throw Error('Census fingerprint or coverage mismatch for '+name);
        const output=join(components,name);
        const [report]=await importRdf({components:[{...entry,complete:true}],input:source,output,schemaChecker:checker,
            reserve,indexMode:'online',limit:Number.MAX_SAFE_INTEGER});
        const directory='components/'+name+'/'+name;
        const text=await read(join(root,directory,'manifest.sop'));
        const [doc,inventory,...extra]=parseSop(text).wires;
        if(extra.length||doc.component!==name||doc.entry!==entry.entry||doc.digest!==entry.sha256||
            doc.origin!==entry.origin||doc.release!==entry.release||doc.publisher!==entry.publisher||doc.license!==entry.license||
            report.inputBytes!==census.entryBytes||report.quads!==census.quads||inventory.quads!==census.quads||
            report.coverage!=='complete'||inventory.coverage!=='complete'||inventory.digest!==report.digest||
            inventory.occurrence_digest!==report.occurrenceDigest||report.database.quads!==census.quads)
            throw Error('Built component failed exact source conservation for '+name);
        const db=new DatabaseSync(join(root,directory,'knowledge.sqlite'),{readOnly:true});
        try{
            const metadata=Object.fromEntries(db.prepare('SELECT key,value FROM metadata').all().map(row=>[row.key,row.value]));
            if(metadata.coverage!=='complete'||metadata.occurrences!==String(census.quads)||
                metadata.sop_sha256!==report.digest||metadata.rdf_occurrence_sha256!==report.occurrenceDigest||
                JSON.parse(metadata.document).identity!==doc.identity)throw Error('SQLite provenance mismatch for '+name);
        }finally{db.close();}
        const digest=hash(text);
        const checked={...report,sourceSha256:entry.sha256,sourceEntrySha256:census.entrySha256,censusSha256:hash(censusText),
            manifestSha256:digest};
        atomic(join(output,'build-report.json'),JSON.stringify(checked,null,2)+'\n');
        manifestHashes.push({id:ref('part_'+name),type:'rdf-source.component',name,directory,manifest_digest:digest});
        state.completed.push(name);
        record('component-complete',{report:checked});
    }
    const text=serializeCircuit([{id:ref('release'),type:'rdf-source.release',name:'YAGO English Wikipedia release',
        version:'YAGO '+intake.release,coverage:'complete',component:manifestHashes.map(row=>row.id)},...manifestHashes]);
    const schemaText=await read(join(root,'release-schema.sop'));
    if(checkSchema(schemaText).length||checkCircuit(text,loadSchema(schemaText)).length)
        throw Error('Complete rollup failed upstream SOP validation');
    atomic(join(root,'release.sop'),text);
    state.status='complete';
    state.releaseManifestSha256=hash(text);
    delete state.component;
    record('release-complete');
}catch(error){
    state.status='stopped';
    record('stopped',{error:error.stack??String(error)});
    process.exitCode=1;
}finally{clearInterval(timer);}
