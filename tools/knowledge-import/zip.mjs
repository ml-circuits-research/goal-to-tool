import {createWriteStream} from 'node:fs';
import {once} from 'node:events';
import {finished} from 'node:stream/promises';
import {promisify} from 'node:util';
import yauzl from 'yauzl';
import {Zip,ZipDeflate} from 'fflate';

export async function openZip(path){
    return promisify(yauzl.open)(path,{lazyEntries:true,autoClose:false,strictFileNames:true,validateEntrySizes:true});
}

export async function* zipEntries(zip){
    for(;;){
        let remove;
        const entry=await new Promise((resolve,reject)=>{
            const next=value=>resolve(value);
            const end=()=>resolve(null);
            remove=()=>{zip.off('entry',next);zip.off('end',end);zip.off('error',reject);};
            zip.once('entry',next);
            zip.once('end',end);
            zip.once('error',reject);
            zip.readEntry();
        }).finally(()=>remove());
        if(!entry)return;
        yield entry;
    }
}

export function entryStream(zip,entry){
    return promisify(zip.openReadStream.bind(zip))(entry);
}

export async function readBounded(stream,bound){
    const chunks=[];
    let bytes=0;
    for await(const chunk of stream){
        bytes+=chunk.length;
        if(bytes>bound)throw Error('ZIP entry exceeds declared extraction budget');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks,bytes);
}

export function writeShardsZip(path){
    const output=createWriteStream(path,{flags:'wx'});
    let failure;
    const done=finished(output).catch(error=>{failure=error;});
    const zip=new Zip((error,bytes,final)=>{
        if(error){failure=error;output.destroy(error);return;}
        if(bytes.length)output.write(bytes);
        if(final)output.end();
    });
    return {
        async add(name,text){
            if(failure)throw failure;
            const entry=new ZipDeflate(name,{level:5});
            entry.mtime=new Date(2000,0,1,0,0,0);
            entry.os=3;
            zip.add(entry);
            entry.push(Buffer.from(text),true);
            if(output.writableNeedDrain)await once(output,'drain');
            if(failure)throw failure;
        },
        async close(){zip.end();await done;if(failure)throw failure;},
        async abort(){output.destroy();zip.terminate();await done;}
    };
}
