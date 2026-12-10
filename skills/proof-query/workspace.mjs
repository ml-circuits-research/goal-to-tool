import {parseSop, validateWires} from '../../lib/sop.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {readZipFiles} from '../../knowledge/zip-files.mjs';

const moduleName = 'proof-board';
const fields = {
  workspace:[['name','string',true]],
  proposition:[['label','string',true],['alias','string',false,true]],
  assertion:[['name','string',true],['proposition','ref',true]],
  rule:[['name','string',true],['premise','ref',true,true],['conclusion','ref',true]],
};
const schemaHeader = '@proof-board core.module name=proof-board version=1 ' +
  Object.keys(fields).map(name=>'exports=' + name).join(' ');
const fieldSpecs = Object.entries(fields).map(([name,spec])=>[moduleName + '.' + name,spec]);
const schemas = Object.fromEntries(fieldSpecs.map(([name,spec])=>[name,{open:false,fields:
  Object.fromEntries(spec.map(([key,kind,required,many])=>[key,{type:many?'term':kind,required}]))}]));
export const proofWorkspaceSchema = [schemaHeader,...fieldSpecs.flatMap(([name,spec])=>[
  '@' + name + ' core.type of=' + name + ' closed=true',
  ...spec.map(([key,kind,required,many])=>'@' + name + '.' + key + ' core.slot of=' + name +
    ' key=' + key + ' kind=' + kind + (kind==='ref' ? ' type=proof-board.proposition' : '') +
    (many ? ' many=true' : '') + (required ? ' required=true present=true' : '')),
])].join('\n') + '\n';
const boards = new WeakMap();
export const asList = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
export const normalizeLabel = value => typeof value === 'string'
  ? value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ') : '';
const phrase = value => typeof value === 'string' && value.length <= 96 &&
  /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} _'-]*$/u.test(value);

export async function loadProofWorkspace(source) {
  if (typeof source !== 'string' || source.length > 32768 || /[\uD800-\uDFFF]/u.test(source))
    throw new TypeError('Supply a proof board as bounded UTF-8 SOP text.');
  const {wires} = parseSop(source);
  const errors = validateWires(wires,schemas);
  if (errors.length) throw new TypeError(errors[0]);
  const roots = wires.filter(wire => wire.type === 'proof-board.workspace');
  const symbols = wires.filter(wire => wire.type === 'proof-board.proposition');
  const premises = wires.filter(wire => ['proof-board.assertion','proof-board.rule'].includes(wire.type));
  if (roots.length !== 1 || !phrase(roots[0].name) || !symbols.length || symbols.length > 96 ||
      !premises.length || premises.length > 128)
    throw new TypeError('A proof board needs one workspace, 1–96 propositions and 1–128 premises.');

  const byAtom = new Map(), labels = new Map(), byPremise = new Map();
  const propositions = symbols.map(symbol => {
    const aliases = asList(symbol.alias);
    if (aliases.length > 8 || ![symbol.label,...aliases].every(phrase))
      throw new TypeError('Invalid proposition label or aliases on @' + symbol.id.$ref);
    const record = Object.freeze({atom:symbol.id.$ref,label:symbol.label,aliases:Object.freeze(aliases)});
    for (const name of [record.label,...record.aliases]) {
      const key = normalizeLabel(name);
      if (labels.has(key)) throw new TypeError('Duplicate proof proposition label ' + name);
      labels.set(key,record);
    }
    byAtom.set(record.atom,record);
    return record;
  });
  function atom(ref) {
    if (typeof ref?.$ref !== 'string' || !byAtom.has(ref.$ref))
      throw new TypeError('Proof premises must reference a declared proposition.');
    return ref.$ref;
  }
  const candidates = premises.map(premise => {
    const id = premise.id.$ref;
    if (!phrase(premise.name)) throw new TypeError('Invalid premise name on @' + id);
    const assertion = premise.type === 'proof-board.assertion';
    const head = atom(assertion ? premise.proposition : premise.conclusion);
    const body = assertion ? [] : asList(premise.premise).map(atom);
    if (!assertion && (!body.length || body.length > 8 || new Set(body).size !== body.length))
      throw new TypeError('Rules need 1–8 distinct premises on @' + id);
    byPremise.set(id,Object.freeze({id,name:premise.name,kind:assertion?'assertion':'rule',head,body:Object.freeze(body)}));
    const roles = assertion ? {atom:head} : {head,body:Object.freeze(body)};
    return Object.freeze({id,concept:assertion?'assertion':'rule',roles:Object.freeze(roles)});
  });
  const id = 'proof-board:sha256:' + await sha256(source);
  const workspace = Object.freeze({
    id,name:roots[0].name,propositions:Object.freeze(propositions),premiseCount:candidates.length,
  });
  const known = candidates.filter(candidate => candidate.concept === 'assertion').map(candidate => candidate.roles.atom);
  boards.set(workspace,Object.freeze({
    label:name=>labels.get(name), proposition:id=>byAtom.get(id), premise:id=>byPremise.get(id),
    candidates:Object.freeze(candidates),known:Object.freeze([...new Set(known)]),
  }));
  return workspace;
}

export function loadedBoard(workspace) {
  return boards.get(workspace);
}

export async function loadProofExampleZip(bytes) {
  const files = await readZipFiles(bytes,{maxBytes:64 * 1024,maxFiles:2});
  if (files.size !== 2 || files.get('schema.sop') !== proofWorkspaceSchema || !files.has('example.sop'))
    throw new TypeError('Expected the canonical proof-board schema and example SOP.');
  const source = files.get('example.sop');
  await loadProofWorkspace(source);
  return source;
}
