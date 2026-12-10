import {proposalScore} from './index.mjs';

export const residualBound = .12;

export function standardize(features,{center,scale}) {
  return features.map((value,index)=>Math.max(-3,Math.min(3,(value-center[index])/scale[index])));
}

export function residualScore(row,model) {
  return row.history+residualBound*Math.tanh(proposalScore(standardize(row.features,model),model.weights));
}
