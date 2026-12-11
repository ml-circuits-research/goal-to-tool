import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {strToU8,zipSync} from 'fflate';
import {serializeCircuit} from '../../lib/sop.mjs';
import {digest} from './confirmation.mjs';
import {featureNames} from './dataset.mjs';
import {encode,forward,frozenConfirmation,lexicalScore,modelFormat,parameterCount,score} from './ranker.mjs';

const width=featureNames.length;

function generator(seed){
    let state=seed;
    return ()=>{
        state=(Math.imul(1664525,state)+1013904223)>>>0;
        return state/4294967296;
    };
}
function standardize(groups){
    const total=groups.reduce((n,row)=>n+row.candidates.length,0);
    const mean=new Array(width).fill(0),sum2=new Array(width).fill(0);
    for(const row of groups)for(const {features} of row.candidates)for(let index=0;index<width;index++){
        mean[index]+=features[index]/total;
        sum2[index]+=features[index]**2/total;
    }
    const scale=mean.map((value,index)=>Math.max(0.05,Math.sqrt(Math.max(0,sum2[index]-value**2))));
    return {mean,scale};
}

export function listwiseGradient(logits,positives){
    const highest=Math.max(...logits);
    const upper=Math.max(...logits.filter((_,index)=>positives[index]));
    if(!Number.isFinite(upper))throw Error('A ranking group requires an attested proposal');
    const all=logits.map(logit=>Math.exp(logit-highest));
    const positive=logits.map((logit,i)=>positives[i]?Math.exp(logit-upper):0);
    const sumAll=all.reduce((sum,v)=>sum+v,0),sumPositive=positive.reduce((sum,v)=>sum+v,0);
    return {gradient:all.map((weight,index)=>weight/sumAll-positive[index]/sumPositive),
        loss:highest+Math.log(sumAll)-upper-Math.log(sumPositive)};
}
function gradExample(weights,hidden,group,gradient){
    const activations=hidden?group.values.map(()=>new Float64Array(hidden)):[];
    const logits=group.values.map((vector,index)=>forward(vector,weights,hidden,activations[index]));
    const {gradient:deltas}=listwiseGradient(logits,group.positives);
    for(const [index,values] of group.values.entries()){
        const delta=deltas[index];
        if(!hidden){
            for(let i=0;i<width;i++)gradient[i]+=delta*values[i];
            gradient[width]+=delta;
            continue;
        }
        gradient[weights.length-1]+=delta;
        for(let row=0;row<hidden;row++){
            const start=row*(width+2),output=start+width+1,value=activations[index][row];
            gradient[output]+=delta*value;
            const back=delta*weights[output]*(1-value*value);
            gradient[start+width]+=back;
            for(let i=0;i<width;i++)gradient[start+i]+=back*values[i];
        }
    }
}
function evaluate(groups,scoreCandidate){
    let top1=0,mrr=0,top5=0,oracle=0;
    for(const group of groups){
        const candidates=group.candidates.filter(row=>row.status!=='datatype-conflict')
            .map((row,index)=>({...row,index,value:scoreCandidate(row.features)}))
            .sort((a,b)=>b.value-a.value||a.index-b.index);
        const position=candidates.findIndex(row=>row.status==='attested')+1;
        if(position){
            oracle++;
            top1+=Number(position===1);
            top5+=Number(position<=5);
            mrr+=1/position;
        }
    }
    return {groups:groups.length,top1,top5,oracle,mrr:mrr/groups.length};
}
function fitVariant(train,validation,normalization,hidden,lambda){
    const init=generator(21917+hidden),rng=generator(33013);
    const size=parameterCount(hidden);
    const weights=Float64Array.from({length:size},()=>hidden?(init()-0.5)*0.16:0);
    const gradient=new Float64Array(size),m=new Float64Array(size),v=new Float64Array(size);
    const base=[...train.keys()];
    const lr=hidden?0.015:0.03;
    let updates=0;
    const snapshots=[];
    for(let epoch=1;epoch<=60;epoch++){
        const order=base.slice();
        for(let i=order.length-1;i>0;i--){
            const j=Math.floor(rng()*(i+1));
            [order[i],order[j]]=[order[j],order[i]];
        }
        for(let start=0;start<order.length;start+=24){
            const batch=order.slice(start,start+24);
            gradient.fill(0);
            for(const index of batch)gradExample(weights,hidden,train[index],gradient);
            updates++;
            const mScale=1-0.9**updates,vScale=1-0.999**updates;
            for(let i=0;i<size;i++){
                const g=gradient[i]/batch.length+lambda*weights[i];
                m[i]=0.9*m[i]+0.1*g;
                v[i]=0.999*v[i]+0.001*g*g;
                weights[i]-=lr*(m[i]/mScale)/(Math.sqrt(v[i]/vScale)+1e-8);
            }
        }
        if(epoch===30||epoch===60){
            const model={...normalization,hidden,weights:[...weights],lambda,epoch};
            snapshots.push({...model,calibration:evaluate(validation,feature=>score(model,feature))});
        }
    }
    return snapshots;
}
const compare=(a,b)=>b.calibration.top1-a.calibration.top1||b.calibration.mrr-a.calibration.mrr||a.epoch-b.epoch||b.lambda-a.lambda;

export async function fit({datasetPath,archivePath}){
    const raw=await readFile(datasetPath,'utf8');
    const dataset=JSON.parse(raw);
    if(dataset.featureVersion!=='query-independent-source-kinds-v1'||dataset.featureNames.join(' ')!==featureNames.join(' '))throw Error('Unexpected feature order');
    const calibration=dataset.dataset.filter(row=>row.split==='calibration');
    const scoped=dataset.dataset.filter(row=>row.split==='train')
        .map(row=>({candidates:row.candidates.filter(candidate=>candidate.status!=='datatype-conflict')}))
        .filter(row=>row.candidates.some(candidate=>candidate.status==='attested')&&row.candidates.some(candidate=>candidate.status==='unknown'));
    const normalization=standardize(scoped);
    const train=scoped.map(row=>({values:row.candidates.map(candidate=>encode(candidate.features,normalization)),
        positives:row.candidates.map(candidate=>candidate.status==='attested')}));
    const models={},selection={};
    for(const [name,hidden] of [['linear',0],['mlp',32]]){
        const trials=[0.001,0.02,0.1].flatMap(lambda=>fitVariant(train,calibration,normalization,hidden,lambda)).sort(compare);
        models[name]=trials[0];
        selection[name]=trials.map(row=>({lambda:row.lambda,epoch:row.epoch,...row.calibration}));
    }
    const trainingDigest=digest(JSON.stringify(dataset.dataset.filter(row=>['train','calibration'].includes(row.split))));
    const data={format:modelFormat,sourceRelease:dataset.release,features:featureNames,featureVersion:dataset.featureVersion,trainingDigest,
        trainGroups:train.length,calibrationGroups:calibration.length,models,selection,lexical:evaluate(calibration,lexicalScore)};
    const payload=JSON.stringify(data)+'\n';
    const manifest=serializeCircuit([{id:{$ref:'models'},type:'study.ranker-pack',format:modelFormat,
        feature_order:featureNames.join(' '),source_release:dataset.release,feature_version:dataset.featureVersion,models_digest:digest(payload),
        training_digest:trainingDigest,confirmation_digest:frozenConfirmation,
        trained_groups:train.length,calibration_groups:calibration.length}]);
    const archive=zipSync({'manifest.sop':strToU8(manifest),'models.json':strToU8(payload)},
        {level:9,mtime:new Date(1980,0,2)});
    await writeFile(archivePath,archive,{flag:'wx'});
    return {digest:digest(archive),bytes:archive.length,trainingDigest,trainGroups:train.length,
        lexical:data.lexical,linear:selection.linear[0],mlp:selection.mlp[0]};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const [datasetPath,archivePath]=process.argv.slice(2);
    if(!datasetPath||!archivePath)throw Error('Usage: node fit.mjs DATASET_JSON MODELS_ZIP');
    console.log(JSON.stringify(await fit({datasetPath,archivePath}),null,2));
}
