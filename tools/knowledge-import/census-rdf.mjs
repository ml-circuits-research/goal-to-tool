import {createReadStream} from 'node:fs';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Transform} from 'node:stream';
import {performance} from 'node:perf_hooks';
const [toolkit,input,output]=process.argv.slice(2).map(name=>resolve(name));
const anchor=pathToFileURL(toolkit+'/');
const {DataFactory,StreamParser}=createRequire(new URL('package.json',anchor))('n3');
const {openZip,zipEntries,entryStream}=await import(new URL('tools/knowledge-import/zip.mjs',anchor));
const {createShard,documentWire,rdfTerm,contentHash}=await import(new URL('tools/knowledge-import/rdf-wires.mjs',anchor));
const {yagoComponents}=await import(new URL('tools/knowledge-import/import-rdf.mjs',anchor));
const {serializeCircuit}=await import(new URL('lib/sop.mjs',anchor));
const hash=()=>createHash('sha256');
const bytes=Buffer.byteLength;
const quoted=/["\\\u0000-\u001f]/gu;
function charge(text) {
    // JSON uses at most six bytes for the exceptional characters matched here.
    const raw=bytes(text);
    let escapes=0;
    if(quoted.test(text)){
        quoted.lastIndex=0;
        for(const item of text.matchAll(quoted))escapes+=5;
    }
    quoted.lastIndex=0;
    return [raw,raw+escapes];
}
function incr(histogram,key) {
    if(!histogram.has(key)&&(histogram.size>=65536||bytes(key)>64*1024))
        throw Error('Census histogram reached its checked memory bound');
    histogram.set(key,(histogram.get(key)??0)+1);
}
const sorted=map=>Object.fromEntries([...map.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0));
const intake=JSON.parse(await readFile(join(input,'intake.json'),'utf8'));
await mkdir(output,{recursive:true});
for(const component of yagoComponents(intake)){
    const start=performance.now();
    const archive=join(input,component.archive);
    const rawHash=hash();
    let rawBytes=0;
    for await(const chunk of createReadStream(archive)){rawHash.update(chunk);rawBytes+=chunk.length;}
    if(rawBytes!==component.bytes||rawHash.digest('hex')!==component.sha256)throw Error('Bad pinned archive '+component.archive);
    const zip=await openZip(archive);
    let data;
    try{
        if(zip.entryCount!==1)throw Error('Expected one pinned archive member');
        for await(const entry of zipEntries(zip)){
            if(entry.fileName!==component.entry)throw Error('Unexpected archive member');
            const source={identity:contentHash(JSON.stringify([component.name,component.origin,component.release,
                component.sha256,entry.fileName,null])),component:component.name,archive:component.archive,
                entry:entry.fileName,digest:component.sha256,origin:component.origin,release:component.release,
                publisher:component.publisher,license:component.license};
            // The document wire and source comment plus generous fixed room
            // for the occurrence row. Each term's contribution is charged below.
            const frameBytes=bytes(serializeCircuit([documentWire(source)]))+512;
            let ordinal=0,decoded=0,anonymous=0,quotedSubjects=0,quotedObjects=0,quotedOccurrences=0,termDepth=0;
            let maxIri=0,maxLiteral=0,maxEscapedLiteral=0,maxWireBytes=0,maxWireOrdinal=0,maxWires=0,maxWiresOrdinal=0;
            let lexicalNotWellFormed=0,relativeIri=0,oversized=0,envelopeChecks=0;
            let peakRss=process.memoryUsage.rss();
            const originalLanguages=new WeakMap();
            const types=new Map(),languages=new Map(),predicates=new Map(),embeddedPredicates=new Map(),termKinds=new Map();
            const sourceHash=hash();
            const meter=new Transform({transform(chunk,encoding,done){sourceHash.update(chunk);decoded+=chunk.length;done(null,chunk);}});
            const parser=new StreamParser({format:'turtlestar',blankNodePrefix:'explicit_',
                factory:{...DataFactory,blankNode:id=>DataFactory.blankNode(id??'anon'+(++anonymous)),
                    literal(value,datatype){
                        const term=DataFactory.literal(value,datatype);
                        if(typeof datatype==='string'&&datatype!==term.language)originalLanguages.set(term,datatype);
                        return term;
                    }}});
            const stream=await entryStream(zip,entry);
            function absolute(value){return /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value);}
            let upper,wires;
            function walk(term,depth){
                upper+=160;wires++;
                if(depth>termDepth)termDepth=depth;
                incr(termKinds,term.termType);
                switch(term.termType){
                    case 'NamedNode':{
                        const [raw,encoded]=charge(term.value);
                        upper+=encoded;maxIri=Math.max(raw,maxIri);
                        if(!absolute(term.value))relativeIri++;
                        break;
                    }
                    case 'BlankNode':upper+=charge(term.value)[1];break;
                    case 'Literal':{
                        const [raw,encoded]=charge(term.value);
                        const [iriRaw,iriEncoded]=charge(term.datatype.value);
                        upper+=encoded+iriEncoded+160+bytes(term.language)+bytes(originalLanguages.get(term)??'');
                        wires++;
                        if(!absolute(term.datatype.value))relativeIri++;
                        maxIri=Math.max(iriRaw,maxIri);
                        maxLiteral=Math.max(raw,maxLiteral);
                        // Exact JSON escape size at each candidate maximum.
                        if(encoded>maxEscapedLiteral)maxEscapedLiteral=Math.max(maxEscapedLiteral,bytes(JSON.stringify(term.value))-2);
                        if(!term.value.isWellFormed())lexicalNotWellFormed++;
                        incr(types,term.datatype.value);
                        if(term.language)incr(languages,term.language);
                        break;
                    }
                    case 'Quad':
                        if(term.graph.termType!=='DefaultGraph')throw Error('Quoted term unexpectedly has a graph');
                        quotedOccurrences++;
                        incr(embeddedPredicates,term.predicate.value);
                        walk(term.subject,depth+1);walk(term.predicate,depth+1);walk(term.object,depth+1);
                        break;
                    default: throw Error('Unexpected RDF term '+term.termType);
                }
            }
            const propagate=error=>parser.destroy(error);
            stream.on('error',propagate);meter.on('error',propagate);
            try{
                for await(const triple of stream.pipe(meter).pipe(parser)){
                    if(triple.graph.termType!=='DefaultGraph')throw Error('Unexpected graph');
                    ordinal++;
                    incr(predicates,triple.predicate.value);
                    quotedSubjects+=Number(triple.subject.termType==='Quad');
                    quotedObjects+=Number(triple.object.termType==='Quad');
                    upper=frameBytes;wires=2;
                    walk(triple.subject,0);walk(triple.predicate,0);walk(triple.object,0);
                    if(upper>maxWireBytes||wires>maxWires||upper>300000||wires>2000){
                        const check=createShard(source,{maxBytes:Number.MAX_SAFE_INTEGER,maxWires:Number.MAX_SAFE_INTEGER});
                        check.add(ordinal,[triple.subject,triple.predicate,triple.object].map(term=>rdfTerm(term,originalLanguages)));
                        const actual=check.drain();
                        if(actual.bytes>maxWireBytes){maxWireBytes=actual.bytes;maxWireOrdinal=ordinal;}
                        if(actual.wires>maxWires){maxWires=actual.wires;maxWiresOrdinal=ordinal;}
                        if(actual.bytes>300000||actual.wires>2000)oversized++;
                        envelopeChecks++;
                    }
                    if(ordinal%5_000_000===0){
                        peakRss=Math.max(peakRss,process.memoryUsage.rss());
                        console.error(component.name+' '+ordinal+' parsed, decoded '+decoded+' bytes');
                    }
                }
            }finally{stream.destroy();meter.destroy();parser.destroy();}
            if(decoded!==entry.uncompressedSize)throw Error('Decoded member length changed');
            data={component:component.name,archive:component.archive,archiveBytes:rawBytes,archiveSha256:component.sha256,
                entry:source.entry,entryBytes:decoded,entrySha256:sourceHash.digest('hex'),quads:ordinal,quotedSubjects,
                quotedObjects,quotedTermOccurrences:quotedOccurrences,termDepth,maxIri,maxLiteral,maxEscapedLiteral,
                maxWireBytes,maxWireOrdinal,maxWires,maxWiresOrdinal,oversized,envelopeChecks,lexicalNotWellFormed,relativeIri,
                predicates:sorted(predicates),embeddedPredicates:sorted(embeddedPredicates),datatypes:sorted(types),
                languages:sorted(languages),termKinds:sorted(termKinds),peakRss:Math.max(peakRss,process.memoryUsage.rss()),
                elapsedS:(performance.now()-start)/1000};
        }
    }finally{zip.close();}
    if(!data)throw Error('Empty archive');
    const dest=join(output,component.name+'.json'), pending=dest+'.pending';
    await writeFile(pending,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
    await rename(pending,dest);
    console.log(JSON.stringify(Object.fromEntries(Object.entries(data).filter(([,value])=>typeof value!=='object'))));
}
