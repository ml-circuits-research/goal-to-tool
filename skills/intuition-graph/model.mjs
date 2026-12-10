import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {candidateWidth, encodeGraph, entityWidth} from './features.mjs';

export const width = 48;
export const rounds = 4;

export function layerShapes() {
  return [
    ['candidate', candidateWidth, width], ['entity', entityWidth, width],
    ...Array.from({length: rounds}, (_, index) => [
      ['premise' + index, 3 * width, width], ['symbol' + index, 3 * width, width],
    ]).flat(),
    ['score', width, 1],
  ];
}

const modelParameters = new WeakMap();

export function loadGraphModel(metadataText, weightBytes) {
  if (typeof metadataText !== 'string' || metadataText.length > 8192 ||
      !(weightBytes instanceof Uint8Array)) throw new TypeError('Invalid graph model files');
  const meta = JSON.parse(metadataText);
  const shapes = layerShapes();
  const count = shapes.reduce((sum, [, input, output]) => sum + output * (1 + input), 0);
  if (!meta || meta.format !== 1 || meta.width !== width || meta.rounds !== rounds ||
      !['graph','local'].includes(meta.mode) || typeof meta.id !== 'string' ||
      !/^intuition-graph-(?:graph|local)-\d+$/u.test(meta.id) ||
      !Number.isInteger(meta.epoch) || meta.epoch < 0 || meta.epoch > 100 ||
      !/^[a-f0-9]{64}$/u.test(meta.trainingDigest) || weightBytes.length !== 4 * count)
    throw new TypeError('Unsupported graph model architecture or weights');
  const layers = {};
  const view = new DataView(weightBytes.buffer, weightBytes.byteOffset, weightBytes.byteLength);
  let offset = 0;
  const read = () => {
    const value = view.getFloat32(offset, true);
    offset += 4;
    if (!Number.isFinite(value)) throw new TypeError('Nonfinite intuition weight');
    return value;
  };
  for (const [name, input, output] of shapes) {
    layers[name] = {
      input, output,
      weights: Float32Array.from({length: input * output}, read),
      bias: Float32Array.from({length: output}, read),
    };
  }
  const model = Object.freeze({id:meta.id, mode:meta.mode, epoch:meta.epoch, trainingDigest:meta.trainingDigest, parameterCount:count});
  modelParameters.set(model, layers);
  return model;
}

export async function loadGraphZip(input) {
  const entries = await readZipFiles(input, {maxBytes:512 * 1024,maxFiles:2});
  if (entries.size !== 2 || !entries.has('model.json') || !entries.has('weights.b64'))
    throw new TypeError('Expected graph intuition metadata and float32 weights');
  const base64 = entries.get('weights.b64');
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(base64)) throw new TypeError('Invalid weight encoding');
  return loadGraphModel(entries.get('model.json'), Uint8Array.from(atob(base64), char => char.charCodeAt(0)));
}

function project(layer, state, second, third) {
  const result = new Float32Array(layer.output);
  const length = state.length;
  const matrix = layer.weights;
  for (let row = 0; row < layer.output; row++) {
    const start = row * layer.input;
    let value = layer.bias[row];
    for (let i = 0; i < length; i++) value += matrix[start + i] * state[i];
    if (second) {
      for (let i = 0; i < length; i++) value += matrix[start + length + i] * second[i];
      for (let i = 0; i < length; i++) value += matrix[start + 2 * length + i] * third[i];
    }
    result[row] = value;
  }
  return result;
}

const zeros = () => new Float32Array(width);
function add(target, source) {
  for (let i = 0; i < width; i++) target[i] += source[i];
}
function average(vector, count) {
  if (count > 1) for (let i = 0; i < width; i++) vector[i] /= count;
  return vector;
}
const activation = vector => vector.map(value => Math.tanh(value));
const update = (base, delta) => base.map((value, i) => value + .5 * Math.tanh(delta[i]));

export function graphScores({goal, candidates, model}) {
  const layers = modelParameters.get(model);
  if (!layers) throw new TypeError('A loaded intuition graph model is required');
  const graph = encodeGraph(goal,candidates,model.mode);
  let c = graph.candidates.map(row => activation(project(layers.candidate,row)));
  let e = graph.entities.map(row => activation(project(layers.entity,row)));
  const outputDegree = new Uint16Array(e.length), inputDegree = new Uint16Array(e.length);
  for (let i = 0; i < c.length; i++) {
    outputDegree[graph.head[i]]++;
    for (const at of graph.body[i]) inputDegree[at]++;
  }
  for (let round = 0; round < rounds; round++) {
    const output = e.map(zeros), input = e.map(zeros);
    const body = c.map(zeros);
    for (let i = 0; i < c.length; i++) {
      add(output[graph.head[i]],c[i]);
      for (const at of graph.body[i]) {
        add(input[at],c[i]);
        add(body[i],e[at]);
      }
    }
    const next = c.map((row,i) => update(row,project(layers['premise' + round],
      row, average(body[i],graph.body[i].length), e[graph.head[i]])));
    e = e.map((row,i) => update(row,project(layers['symbol' + round],
      row,average(output[i],outputDegree[i]),average(input[i],inputDegree[i]))));
    c = next;
  }
  return c.map(row => project(layers.score,row)[0]);
}

export function rankGraphCandidates({goal,candidates,model,limit=16}) {
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 512) throw new TypeError('Invalid graph rank limit');
  const logits = graphScores({goal,candidates,model});
  return {
    candidates: candidates.map((candidate,index) => ({candidate,score:logits[index],index}))
      .sort((a,b) => b.score - a.score || a.index - b.index).slice(0,limit)
      .map(({candidate,score},index) => ({candidate,score,rank:index+1})),
    complete:false, examined:candidates.length, modelId:model.id, scope:'supplied-candidate-pool',
  };
}
