import {unzipSync,strFromU8} from 'fflate';
import {sha256} from '../../knowledge/sha256.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {decodeSchemaVocabulary} from './wires.mjs';
import {release,sopSha256,pinnedFiles} from './release.mjs';

export async function readSchemaVocabularyZip(input) {
    const bytes=input instanceof Uint8Array?input:new Uint8Array(input??0);
    if(bytes.length<10||bytes.length>4_000_000) throw Error('Invalid Schema.org ZIP size');
    let expanded=0;
    const names=new Set();
    const files=unzipSync(bytes,{filter:entry=>{
        const metadata=Object.hasOwn(pinnedFiles,entry.name)&&entry.originalSize<30_000;
        const shard=/^shards\/graph-[a-z0-9-]+\.sop$/u.test(entry.name)&&entry.originalSize<270_000;
        if(!metadata&&!shard) return false;
        if(names.has(entry.name)||names.size>=80||(expanded+=entry.originalSize)>16_000_000)
            throw Error('Unbounded or duplicate vocabulary ZIP entry');
        names.add(entry.name);
        return true;
    }});
    for(const [name,hash] of Object.entries(pinnedFiles)) {
        if(!files[name]||await sha256(files[name])!==hash) throw Error('Unexpected vocabulary ZIP provenance file '+name);
    }
    const found=parseSop(strFromU8(files['inventory.sop'])).wires;
    if(found.length!==76||new Set(found.map(row=>row.filename)).size!==found.length) throw Error('Invalid vocabulary ZIP inventory');
    const texts=[];
    for(const wire of found) {
        if(wire.type!=='k.schema-vocabulary.shard'||!/^graph-[a-z0-9-]+\.sop$/u.test(wire.filename)) throw Error('Invalid vocabulary ZIP shard path');
        const file=files['shards/'+wire.filename];
        if(!file||file.length!==wire.bytes||await sha256(file)!==wire.digest) throw Error('Vocabulary ZIP shard digest differs');
        texts.push(strFromU8(file));
    }
    if(await sha256(texts.join(''))!==sopSha256) throw Error('Unexpected vocabulary ZIP release');
    return decodeSchemaVocabulary(texts,{source:'schema-org '+release.version});
}
