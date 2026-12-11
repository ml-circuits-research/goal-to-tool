import {strFromU8,unzipSync} from 'fflate';
import {featureNames} from './dataset.mjs';
import {digest} from './confirmation.mjs';
import {parseSop} from '../../lib/sop.mjs';

export const modelFormat='schema-listwise-rank-v1';
export const frozenConfirmation='e8e29752301cca9ab524b5924dd118d61cbf28ebf25777f7cd635d889e7695de';
const width=featureNames.length;
export const parameterCount=hidden=>hidden?hidden*(width+2)+1:width+1;

export function lexicalScore(feature){
    return 4*(feature[0]+feature[3])+3*(feature[1]+feature[4])+(feature[2]+feature[5]);
}
export function encode(feature,model){
    return feature.map((value,index)=>(value-model.mean[index])/model.scale[index]);
}
export function forward(values,weights,hidden,activations){
    if(!hidden){
        let value=weights[width];
        for(let i=0;i<width;i++)value+=weights[i]*values[i];
        return value;
    }
    let score=weights[weights.length-1];
    for(let row=0;row<hidden;row++){
        const start=row*(width+2);
        let sum=weights[start+width];
        for(let i=0;i<width;i++)sum+=weights[start+i]*values[i];
        const value=Math.tanh(sum);
        if(activations)activations[row]=value;
        score+=weights[start+width+1]*value;
    }
    return score;
}
export function score(model,feature){
    if(!Array.isArray(feature)||feature.length!==width||!feature.every(Number.isFinite))
        throw TypeError('Invalid feature vector');
    return forward(encode(feature,model),model.weights,model.hidden);
}

export function loadRankers(bytes){
    const archive=unzipSync(bytes);
    if(Object.keys(archive).sort().join(',')!=='manifest.sop,models.json')throw Error('Unexpected ranking package');
    const [wire,...rest]=parseSop(strFromU8(archive['manifest.sop'])).wires;
    const payload=strFromU8(archive['models.json']),data=JSON.parse(payload);
    if(rest.length||wire?.type!=='study.ranker-pack'||wire.format!==modelFormat||
        wire.models_digest!==digest(payload)||wire.confirmation_digest!==frozenConfirmation||
        !Array.isArray(data.features)||data.features.join(' ')!==featureNames.join(' ')||
        wire.feature_order!==featureNames.join(' ')||wire.feature_version!=='query-independent-source-kinds-v1'||
        data.featureVersion!==wire.feature_version||data.trainingDigest!==wire.training_digest||data.sourceRelease!==wire.source_release)throw Error('Invalid ranking package');
    for(const [name,hidden] of [['linear',0],['mlp',32]]){
        const model=data.models[name];
        if(model?.hidden!==hidden||model.weights?.length!==parameterCount(hidden)||model.mean?.length!==width||
            model.scale?.length!==width||![...model.weights,...model.mean,...model.scale].every(Number.isFinite)||
            model.scale.some(scale=>scale<=0))throw Error('Invalid portable numeric model');
    }
    return data;
}
