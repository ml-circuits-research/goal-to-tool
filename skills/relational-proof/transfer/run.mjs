import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';

if (isMainThread) {
    const [panelFile, split, host, toolkit, output, workers='4'] = process.argv.slice(2);
    const count=Number(workers);
    if (!output || !['development','confirmation'].includes(split) ||
        !Number.isInteger(count) || count < 1 || count > 12)
        throw Error('Usage: run.mjs PANELS.json development|confirmation DEMO TOOLKIT|packaged OUTPUT.json [workers]');
    const rows=JSON.parse(await readFile(panelFile,'utf8'))[split];
    const masked=rows.map(({id,turns})=>({id,turns}));
    const hostUrl=pathToFileURL(resolve(host,'scripts/node-pipeline.mjs')).href;
    const toolkitUrl=toolkit === 'packaged' ? null : pathToFileURL(resolve(toolkit)+'/').href;
    const results=await Promise.all(Array.from({length:count},(_,part)=>new Promise((done,fail)=>{
        const items=masked.filter((_,i)=>i%count===part);
        const job=new Worker(new URL(import.meta.url),{workerData:{hostUrl,toolkitUrl,items}});
        job.once('message',done);
        job.once('error',fail);
        job.once('exit',code=>{if(code)fail(Error('Inference worker exited with code '+code));});
    })));
    const observed=new Map(results.flat().map(row=>[row.id,row]));
    if(observed.size!==rows.length)throw Error('Incomplete panel');
    await writeFile(output,JSON.stringify(rows.map(row=>observed.get(row.id))),{flag:'wx'});
} else {
    globalThis.fetch=async()=>{throw Error('Only local inference assets may be loaded.');};
    const {createNodePipeline,createWorkspacePipeline}=await import(workerData.hostUrl);
    const resources={readers:new Map()}, results=[];
    try {
        for(const {id,turns} of workerData.items) {
            const session=workerData.toolkitUrl ?
                createWorkspacePipeline({resources,goalToToolRoot:new URL(workerData.toolkitUrl)}) : createNodePipeline({resources});
            const outputs=[];
            try {
                for (const [i,text] of turns.entries()) {
                    let reply;
                    await session.handleTurn({id:i+1,text,reader:'auto',spellingMode:'browser'},event=>{
                        if(typeof event.answer==='string')reply=event;
                    });
                    if(!reply||reply.failed)throw Error('Failed chat turn for '+id);
                    outputs.push({answer:reply.answer,sources:reply.sources?.map(item=>item.url)??[]});
                }
                results.push({id,outputs});
            } finally {await session.close();}
        }
    } finally {
        await Promise.all([...resources.readers.values()].map(reader=>reader.close?.()));
        await resources.passageQA?.close();
        await resources.factualStore?.close();
    }
    parentPort.postMessage(results);
}
