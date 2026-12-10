import {readFile} from 'node:fs/promises';
import {parseSop} from '../../lib/sop.mjs';
import {openEntailmentModel} from './runtime.mjs';

const [assetsPath,wasmPath]=process.argv.slice(2);
if(!wasmPath)throw Error('Usage: node diagnosed.mjs MODEL_ZIP SHARED_ORT_WASM');
const {wires}=parseSop(await readFile(new URL('controls.sop',import.meta.url),'utf8'));
const testSources=new Set(wires.filter(row=>row.split==='test').map(row=>row.id.$ref));
const rows=wires.filter(row=>testSources.has(row.source?.$ref)&&row.evidence);
const model=await openEntailmentModel({assets:await readFile(assetsPath),wasm:await readFile(wasmPath),
    wasmSha256:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'});
try {
    const report={yes:{},no:{}};
    for(const row of rows){
        const [scores]=await model.classify([row.evidence],row.proposition);
        const winner=Object.entries(scores).sort(([,left],[,right])=>right-left)[0][0];
        report[row.answer][winner]=(report[row.answer][winner]??0)+1;
    }
    console.log(JSON.stringify(report,null,2));
}finally{
    await model.close();
}
