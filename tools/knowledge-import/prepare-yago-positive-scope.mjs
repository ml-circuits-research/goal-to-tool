import {link,mkdir,mkdtemp,readFile,rename,rm,writeFile,lstat} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {openPositiveRdfSource} from '../../skills/rdf-source/store.mjs';
import {yagoComponents} from './import-rdf.mjs';
import {contentHash} from './rdf-wires.mjs';

const included=['schema','taxonomy','facts','meta'];
const omitted='labels';
const ref=id=>({$ref:id});

async function requireNewDirectory(path){
    try {await lstat(path);}
    catch(error){if(error.code==='ENOENT')return;throw error;}
    throw Error('Output already exists: '+path);
}

async function prepare({source,build,censusDirectory,output,schemaChecker}){
    await requireNewDirectory(output);
    const intakeText=await readFile(join(source,'intake.json'),'utf8');
    const declarations=new Map(yagoComponents(JSON.parse(intakeText)).map(row=>[row.name,row]));
    const {checkCircuit,loadSchema}=await import(pathToFileURL(schemaChecker).href);
    const schema=loadSchema(await readFile(new URL('../../skills/rdf-source/schema.sop',import.meta.url),'utf8'));
    const stage=await mkdtemp(join(dirname(output),'.'+basename(output)+'-'));
    const inventory={intakeSha256:contentHash(intakeText),included:{},omitted:{}};
    const wires=[];
    try{
        for(const name of [...included,omitted]){
            const declaration=declarations.get(name);
            const censusText=await readFile(join(censusDirectory,name+'.json'),'utf8');
            const census=JSON.parse(censusText);
            if(census.component!==name||census.archive!==declaration.archive||census.entry!==declaration.entry||
                census.archiveSha256!==declaration.sha256||census.archiveBytes!==declaration.bytes||
                !/^[a-f0-9]{64}$/u.test(census.entrySha256)||!Number.isSafeInteger(census.quads)||census.quads<1||
                !Number.isSafeInteger(census.quotedTermOccurrences)||census.quotedTermOccurrences<0||
                Object.values(census.predicates??{}).reduce((sum,count)=>sum+count,0)!==census.quads)
                throw Error('Census does not match the pinned source: '+name);
            const entry={rows:census.quads,archiveSha256:census.archiveSha256,entrySha256:census.entrySha256,
                censusSha256:contentHash(censusText),quotedTermOccurrences:census.quotedTermOccurrences};
            if(name===omitted){
                await writeFile(join(stage,name+'.json'),censusText);
                wires.push({id:ref(name),type:'rdf-source.omission',name,census:name+'.json',census_digest:entry.censusSha256});
                inventory.omitted[name]={...entry,predicates:census.predicates};
                continue;
            }
            const part=join(build,'components',name,name);
            const text=await readFile(join(part,'manifest.sop'),'utf8');
            const [document,counts,...extra]=parseSop(text).wires;
            if(extra.length||document?.type!=='rdf-import.document'||document.component!==name||
                document.archive!==declaration.archive||document.entry!==declaration.entry||
                document.digest!==declaration.sha256||document.release!==declaration.release||
                counts?.type!=='rdf-import.component'||counts.coverage!=='complete'||counts.quads!==census.quads)
                throw Error('Component manifest does not match its complete source census: '+name);
            const manifestSha256=contentHash(text);
            wires.push({id:ref(name),type:'rdf-source.component',name,directory:name,manifest_digest:manifestSha256});
            inventory.included[name]={...entry,manifestSha256,occurrenceSha256:counts.occurrence_digest};
            await mkdir(join(stage,name));
            await writeFile(join(stage,name,'manifest.sop'),text);
            // Keep the derived database on the same filesystem and open it read-only.
            await link(join(part,'knowledge.sqlite'),join(stage,name,'knowledge.sqlite'));
        }
        const version=declarations.get(omitted).release;
        const manifest=serializeCircuit([{id:ref('scope'),type:'rdf-source.release',name:version+' positive evidence',
            version,coverage:'positive-subset',component:included.map(ref),omission:ref(omitted)},...wires]);
        const findings=checkCircuit(manifest,schema);
        if(findings.length)throw Error(JSON.stringify(findings));
        const manifestSha256=contentHash(manifest);
        await writeFile(join(stage,'positive-scope.sop'),manifest);
        // Match the actual serving path including sealed component SQLite metadata.
        const store=openPositiveRdfSource({directory:stage,manifestSha256,requiredComponents:included});
        store.close();
        const report={version,manifestSha256,...inventory};
        await writeFile(join(stage,'inventory.json'),JSON.stringify(report,null,2)+'\n');
        await requireNewDirectory(output);
        await rename(stage,output);
        return report;
    }finally{await rm(stage,{recursive:true,force:true});}
}

const args=process.argv.slice(2);
if(args.length!==5)throw Error('Usage: node prepare-yago-positive-scope.mjs SOURCE_DIR COMPLETED_BUILD_DIR CENSUS_DIR NEW_OUTPUT_DIR SOPLANG_SCHEMA_MODULE');
const [source,build,censusDirectory,output,schemaChecker]=args.map(path=>resolve(path));
console.log(JSON.stringify({directory:output,...await prepare({source,build,censusDirectory,output,schemaChecker})},null,2));
