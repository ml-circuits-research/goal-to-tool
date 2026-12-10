import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import panel from './heldout.mjs';

const directory = resolve(process.argv[2] ?? '../nlu-demo');
const reader = process.argv[3] ?? 'rvss';
const {createNodePipeline} = await import(pathToFileURL(resolve(directory,'scripts/node-pipeline.mjs')));
const resources = {readers:new Map()};
const results=[];
try {
    for (const row of panel) {
        const paired={...row};
        for (const symbolicReference of [false,true]) {
            const session=createNodePipeline({resources,symbolicReference});
            try {
                const events=[];
                await session.handleTurn({id:1,text:row.text,reader,spell:false},event=>events.push(event));
                const stage=events.findLast(event=>event.stage===3);
                const answer=events.findLast(event=>'answer' in event);
                const goal=events.findLast(event=>event.stage===2);
                paired[symbolicReference?'pilot':'baseline']={stage:stage?.summary,detail:stage?.detail,
                    goal:goal?.detail,answer:answer?.answer,sources:answer?.sources,failed:answer?.failed};
                if(symbolicReference && stage?.summary.startsWith('Symbolic intent')) {
                    const trace=JSON.parse(stage.detail);
                    paired.native={status:trace.status,handlers:trace.calls.map(call=>call.handler),
                        value:trace.observation?.value,attempts:trace.attempts?.map(row=>[row.tool,row.status]),
                        proofIterations:trace.proof?.length};
                }
            } finally {await session.close();}
        }
        results.push(paired);
    }
} finally {
    await resources.factualStore?.close?.();
    for(const implementation of resources.readers.values()) await implementation.close?.();
}
console.log(JSON.stringify({reader,count:results.length,admitted:results.filter(row=>row.native).length,
    solved:results.filter(row=>row.native?.status==='solved').length,
    controlsSolved:results.filter(row=>row.unresolved&&row.native?.status==='solved').length,results},null,2));
