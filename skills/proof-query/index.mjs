import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {solveCandidates} from '../../lib/intuition/dataset.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';
import {asList, loadedBoard, normalizeLabel} from './workspace.mjs';
export {loadProofWorkspace, loadProofExampleZip, proofWorkspaceSchema} from './workspace.mjs';

export const proofQueryTool = 'proof.verify-workspace';
export const proofRankingTool = 'intuition-relevance';
const query = 'semantic-goal.query', task = 'semantic-goal.task', info = 'semantic-goal.info';
const nominal = 'syntax.nominal', clause = 'syntax.clause';
const only = (node,keys) => Object.keys(node ?? {}).every(key => ['id','type',...keys].includes(key));
const requestForm = /^(?:(please\s+)?prove\s+|((?:can|could)\s+you)\s+prove\s+)([\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} _'-]*)[?.]?$/iu;
const maxLimit = 32;
const maxOperations = 20000;
const validLimit = limit => Number.isSafeInteger(limit) && limit >= 1 && limit <= maxLimit;

function surfaceWitness(text, syntax) {
  if (typeof text !== 'string' || text.length > 160 || !Array.isArray(syntax) || syntax.length !== 1 ||
      typeof syntax[0] !== 'string' || syntax[0].length > 4096) return null;
  const match = requestForm.exec(text.trim());
  if (!match) return null;
  const [,please,question,name] = match;
  const target = normalizeLabel(name);
  const {wires} = parseSop(syntax[0]);
  const head = wires.find(wire => wire.type === clause);
  const referred = ref => wires.find(wire => wire.id.$ref === ref?.$ref);
  const subject = referred(head?.subject), object = referred(head?.complement);
  if (!head || object?.type !== nominal || !only(object,['head','dependent']) ||
      typeof object.head !== 'string' || !asList(object.dependent).every(term=>typeof term==='string')) return null;
  const terms = [...asList(object.dependent),object.head];
  const discourse = normalizeLabel(head.discourse);
  if (discourse !== (please ? 'please' : '')) return null;
  if (head.form === 'fragment' && !question && !please && wires.length === 2 &&
      only(head,['form','complement','modifier']) && normalizeLabel(terms.shift()) === 'prove') {
    const echoed = normalizeLabel([...terms,...asList(head.modifier)].join(' '));
    return echoed === target ? {target,fragment:true} : null;
  }
  if (normalizeLabel(head.verb) !== 'prove' ||
      normalizeLabel([...terms,...asList(head.modifier)].join(' ')) !== target ||
      !only(head,['form','verb','subject','auxiliary','complement','discourse','modifier'])) return null;
  const interrogative = question && wires.length === 3 && head.form === 'interrogative' &&
    ['can','could'].includes(normalizeLabel(head.auxiliary)) &&
    normalizeLabel(question).startsWith(normalizeLabel(head.auxiliary) + ' ') &&
    subject?.type === nominal && normalizeLabel(subject.head) === 'you' && only(subject,['head']);
  const imperative = !question && wires.length === 2 && head.form === 'imperative' &&
    head.subject === undefined && head.auxiliary === undefined;
  return interrogative || imperative ? {target,fragment:false} : null;
}

function compatibleGoal(sop, witness) {
  if (typeof sop !== 'string' || sop.length > 4096 || !checkSemanticGoal(sop).ok) return false;
  const {wires} = parseSop(sop);
  const [root,term] = wires;
  const target = new Set(witness.target.split(' '));
  const supports = value => typeof value === 'string' && normalizeLabel(value).split(' ').every(word => target.has(word));
  if (witness.fragment) {
    const properties = asList(root.property);
    return wires.length === 1 && root.type === query && only(root,['concept','name','property','quantity']) &&
      properties.includes('prove') && supports(root.concept) &&
      properties.filter(value=>value!=='prove').every(supports) && asList(root.name).every(supports);
  }
  if (![task,query].includes(root.type) || root.concept !== 'prove' || root.agent !== 'assistant' ||
      !only(root,['concept','agent','theme','modality','polarity']) ||
      (root.modality !== undefined && !['ability','possibility'].includes(root.modality)) ||
      (root.polarity !== undefined && root.polarity !== 'asked')) return false;
  if (wires.length === 1) return supports(root.theme);
  return wires.length === 2 && root.theme?.$ref === term.id.$ref && [query,info,task].includes(term.type) &&
    only(term,['concept','name','property','theme','quantity']) &&
    (term.concept !== undefined || term.name !== undefined) &&
    [term.concept,...asList(term.name),...asList(term.property),...asList(term.theme)]
      .filter(value=>value!==undefined).every(supports);
}

function proofInput(workspace, board, proposition, limit) {
  return {sourceId:workspace.id, goal:{concept:'prove',target:proposition.atom,known:board.known},
    candidates:board.candidates,limit};
}

/** Ground one complete English request onto a proposition in the selected board. */
export function groundProofQuery(sop, {text,syntax,unread,workspace,limit=12} = {}) {
  if (unread !== undefined && (!Array.isArray(unread) || unread.length)) return {status:'unmatched'};
  try {
    const witness = surfaceWitness(text,syntax);
    if (!witness || !compatibleGoal(sop,witness)) return {status:'unmatched'};
    const board = loadedBoard(workspace);
    if (!board) return {status:'needs_input',reason:'missing-proof-workspace',message:'Select a proof workspace first.'};
    const proposition = board.label(witness.target) ?? board.label(witness.target.replace(/^the /u,''));
    if (!proposition) return {status:'needs_input',reason:'unknown-proof-target',
      message:'Which proposition in the selected proof workspace should I verify?'};
    if (!validLimit(limit)) return {status:'unmatched'};
    return {status:'grounded',tool:proofQueryTool,skill:'workspace-proof',
      requestText:cognitiveRequest(proofQueryTool,proofInput(workspace,board,proposition,limit)),
      evidence:{sourceId:workspace.id,target:proposition.label,atom:proposition.atom,originalSemanticGoal:sop,
        originalSyntax:syntax[0],...(witness.fragment && {recoveredProofIntent:true})}};
  } catch {
    return {status:'unmatched'};
  }
}

function orderedPremises(board, support) {
  const pending = support.map(id=>board.premise(id));
  const introduced = new Set(), steps=[];
  while (pending.length) {
    const index = pending.findIndex(premise=>premise?.body.every(atom=>introduced.has(atom)));
    if (index < 0) throw new Error('Verified support could not be presented in dependency order');
    const [premise] = pending.splice(index,1);
    introduced.add(premise.head);
    steps.push({
      id:premise.id, name:premise.name, relation:premise.kind,
      conclusion:{atom:premise.head,label:board.proposition(premise.head).label},
      premises:premise.body.map(atom=>({atom,label:board.proposition(atom).label})),
    });
  }
  return steps;
}

function stop(message,status='invalid') {
  return result({},message,{status,epistemic:'summary'});
}

export const proofQueryTools = [{
  name:proofQueryTool,
  family:'verification',
  kind:'read',
  description:'Verify a named proposition using ranked premises from the selected finite proof workspace.',
  semantics:'Check a positive Horn proof relative to the selected supplied premises. Rank scores contribute no proof evidence.',
  limits:'Up to 128 supplied premises, 1–32 ranked candidates, and 20,000 verifier operations. Failure to prove leaves the proposition unknown.',
  inputFields:[field('sourceId','string'),field('goal','Record'),field('candidates','Records'),field('limit','integer')],
  dependencies:[{tool:proofRankingTool,as:'ranking'}],
  sample:{input:{sourceId:'missing',goal:{concept:'prove',target:'missing'},candidates:[],limit:12},expectedStatus:'not-found'},
  run(input,{proofWorkspace,evidence,signal} = {}) {
    const workspace = typeof proofWorkspace === 'function' ? proofWorkspace() : proofWorkspace;
    const board = loadedBoard(workspace);
    if (!board || input.sourceId !== workspace.id)
      return stop('The selected proof workspace is no longer available.','not-found');
    const proposition = board.proposition(input.goal?.target);
    if (!proposition || !validLimit(input.limit) || !Array.isArray(input.candidates) ||
        input.candidates.length !== board.candidates.length ||
        stableKey(input) !== stableKey(proofInput(workspace,board,proposition,input.limit)))
      return stop('The proposed proof input does not match the selected workspace.');
    const ranking = evidence?.ranking;
    if (!Array.isArray(ranking?.ranked) || ranking.ranked.length !== Math.min(input.limit,board.candidates.length) ||
        ranking.examined !== board.candidates.length || ranking.retrievalComplete !== false ||
        typeof ranking.modelId !== 'string' || ranking.modelId.length > 160)
      return stop('No checked ranking receipt was available.');
    const byId = new Map(board.candidates.map(candidate=>[candidate.id,candidate])), seen = new Set(), chosen = [];
    for (const row of ranking.ranked) {
      const entry = byId.get(row?.candidate?.id);
      if (!entry || seen.has(entry.id) || stableKey(entry) !== stableKey(row.candidate))
        return stop('The ranker proposed a premise outside the selected workspace.');
      seen.add(entry.id);
      chosen.push(entry);
    }
    signal?.throwIfAborted();
    const checked = solveCandidates(input.goal,chosen,{maxOperations});
    const scope = {sourceId:workspace.id,workspace:workspace.name,target:proposition.label,atom:proposition.atom,
      modelId:ranking.modelId,candidateIds:chosen.map(candidate=>candidate.id),operations:checked.operations,
      verifier:checked.verifier,verificationComplete:checked.complete};
    if (!checked.solved)
      return result({...scope,proofStatus:'unknown',established:false,proof:[]},
        'I could not establish ' + proposition.label + ' from the ' + chosen.length + ' ranked premises in ' +
          workspace.name + '.', {epistemic:'summary',evidence:[{sourceId:scope.sourceId,kind:'checked-selection'}]});
    const proof = orderedPremises(board,checked.support);
    const chain = proof.map(premise=>premise.relation==='assertion'
      ? premise.name + ' establishes ' + premise.conclusion.label + '.'
      : premise.name + ' uses ' + premise.premises.map(term=>term.label).join(' and ') + ' to establish ' + premise.conclusion.label + '.');
    return result({...scope,proofStatus:'proved',established:true,proof},
      'Verified ' + proposition.label + ' within ' + workspace.name + '.\n' + chain.join('\n'),
      {epistemic:'observed',evidence:proof.map(step=>({sourceId:scope.sourceId,premiseId:step.id,relation:step.relation}))});
  },
}];
