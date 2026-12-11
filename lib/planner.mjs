/** Regression through tool contracts and safe rules, with an explicit proof tree. */
import { freshen, matchRecord, subst, walk, isVar, isRef, isGround, stableKey, variantKey } from './terms.mjs';
import { matchesDatatype } from './contracts.mjs';
import { guardsHold } from '../knowledge/knowledge.mjs';
import { assessTool } from './policy.mjs';
import {planFeatures} from './intuition/plans.mjs';
import {projectBranchShape} from './branch-shape.mjs';
import { describeContractProof } from './contract-proof.mjs';
import { PriorityQueue } from './priority-queue.mjs';
export const actionKey = (tool, args) => stableKey([tool.id, args]);
export function planNext({ catalog, state, goal, disabled = new Set(), excluded = new Set(), purpose = 'task', limits = {}, planIntuition, branchHint, shareGroundedFacts = false, captureContractProof = false, shouldStop = () => false }) {
    if(planIntuition!==undefined&&(typeof planIntuition.score!=='function'||typeof planIntuition.name!=='string'))
        throw TypeError('Invalid plan intuition scorer');
    if(branchHint!==undefined&&(typeof branchHint?.score!=='function'||typeof branchHint.name!=='string'||
        !branchHint.name.length||branchHint.name.length>100))throw TypeError('Invalid branch hint scorer');
    const aboveBest=cost=>planIntuition?cost>bestCost:cost>=bestCost;
    const bounds = { maxDepth: 18, maxExpansions: 15000, maxSolutions: 256, ...limits };
    for (const [key, value] of Object.entries(bounds))
        if (!['maxDepth', 'maxExpansions', 'maxSolutions'].includes(key) || !Number.isSafeInteger(value) || value < 1)
            throw Error('Invalid planning budget ' + key);
    let serial = 0, expansions = 0, truncated = false, sharedGroundedFacts = 0;
    const rejected = [], rejectionKeys = new Set(), rejectionCounts = new Map();
    let rejectionsTruncated = false;
    function reject(kind, details = {}) {
        rejectionCounts.set(kind, (rejectionCounts.get(kind) ?? 0) + 1);
        const key = stableKey([kind, details.provider, details.parameter, details.pattern ? variantKey(details.pattern) : null, details.detail]);
        if (rejectionKeys.has(key)) return;
        if (rejected.length >= 64) { rejectionsTruncated = true; return; }
        rejectionKeys.add(key);
        rejected.push({ kind, ...details });
    }
    const providers = new Map();
    const add = (concept, provider) => { const list = providers.get(concept) ?? []; list.push(provider); providers.set(concept, list); };
    for (const tool of catalog.tools) {
        const initialPolicy = assessTool(tool, {}, state, catalog, purpose);
        for (const [provideOrdinal, promise] of tool.provides.entries())
            add(promise.concept, { tool, promise, provideOrdinal, blocked: catalog.unavailableTools?.has(tool.id) ? 'adapter_unavailable' : disabled.has(tool.id) ? 'disabled_tool' : !initialPolicy.allowed ? 'forbidden_tool' : null, policyReasons: initialPolicy.reasons });
    }
    for (const rule of catalog.rules ?? [])
        add(rule.head.concept, { rule, promise: rule.head });
    // Agenda ordering uses a conservative lower bound: at least one invocation
    // of every distinct provider selected so far. Sharing can only reduce repeated
    // calls of the same provider; policy penalties are nonnegative.
    for (const list of providers.values())
        list.sort((a, b) => (a.tool?.cost ?? 0) - (b.tool?.cost ?? 0) || String(a.tool?.id ?? a.rule.id).localeCompare(String(b.tool?.id ?? b.rule.id)));
    let sequence = 0, cacheHits = 0, solutions = 0, bestCost = Infinity;
    const factCache = new Map();
    const groundedProofs = shareGroundedFacts ? new Map() : null;
    const hintStats=branchHint?{name:branchHint.name,attempted:0,positive:0,unsupported:0,invalid:0,capped:0}:null;
    const queue = new PriorityQueue((a, b) => a.lower - b.lower || (hintStats?b.hint-a.hint:0) ||
        a.pending.length - b.pending.length || a.sequence - b.sequence);
    const candidates = [];
    queue.push({ env: new Map(), tree: new Map(), pending: [{ wanted: goal, path: 'root', depth: 0, ancestors: new Set() }],
        used: new Set(), lower: 0, ...(hintStats&&{hint:0}), sequence: sequence++ });
    function spend() { if (expansions >= bounds.maxExpansions || shouldStop()) {
        truncated = true;
        return false;
    } expansions++; return true; }
    function scoreBranch(branch){
        if(hintStats.attempted>=512){
            hintStats.capped++;
            return 0;
        }
        hintStats.attempted++;
        const shape=projectBranchShape(branch,catalog);
        if(!shape){
            hintStats.unsupported++;
            return 0;
        }
        try{
            const score=branchHint.score(shape);
            if(!Number.isFinite(score)||score<0||score>65536)throw Error('Invalid branch score');
            if(score>0)hintStats.positive++;
            return score;
        }catch{
            hintStats.invalid++;
            return 0;
        }
    }
    function push(branch) { queue.push({ ...branch, ...(hintStats&&{hint:scoreBranch(branch)}), sequence: sequence++ }); }
    function factMatches(wanted) { const key = variantKey(wanted); if (factCache.has(key)) {
        cacheHits++;
        return factCache.get(key);
    } const records = state.candidates(wanted); if (records.length <= 128 && factCache.size < 4096)
        factCache.set(key, records); return records; }
    function proofAt(tree, path) { const { paths, ...entry } = tree.get(path); return { ...entry, ...(paths ? { children: paths.map(child => proofAt(tree, child)) } : {}) }; }
    while (queue.size) {
        if (shouldStop()) { truncated = true; break; }
        if (bestCost < Infinity && aboveBest(queue.peek().lower))
            break;
        const currentBranch = queue.pop();
        if (currentBranch.pending.length) {
            const [obligation, ...tail] = currentBranch.pending;
            if (obligation.guards) {
                if (guardsHold(obligation.guards, currentBranch.env, { optimistic: true }))
                    push({ ...currentBranch, pending: tail });
                else reject('guard_failed', { guards: subst(obligation.guards, currentBranch.env), detail: 'A declared rule comparison is false for this branch' });
                continue;
            }
            if (obligation.depth > bounds.maxDepth) {
                truncated = true;
                reject('depth_budget', { pattern: subst(obligation.wanted, currentBranch.env), detail: 'Regression depth limit reached' });
                continue;
            }
            const current = subst(obligation.wanted, currentBranch.env), key = variantKey(current);
            if (obligation.ancestors.has(key)) {
                reject('cycle', { pattern: current, detail: 'This branch repeats the same unresolved obligation' });
                continue;
            }
            const options = providers.get(current.concept) ?? [];
            // A fully instantiated prerequisite with one observed match and
            // no producer has no branch-specific bindings or output ports.
            // Charge the initial match through the ordinary path. A cache
            // hit contributes that same immutable fact ID to a new proof leaf.
            const shareable = groundedProofs && obligation.depth > 0 && !options.length && isGround(current);
            if (shareable && groundedProofs.has(key)) {
                const tree = new Map(currentBranch.tree);
                tree.set(obligation.path, { kind: 'fact', wanted: current, fact: groundedProofs.get(key) });
                sharedGroundedFacts++;
                push({ ...currentBranch, tree, pending: tail });
                continue;
            }
            const next = new Set([...obligation.ancestors, key]);
            // Matching facts are zero-cost leaves. The cache contains records, not
            // substitutions, so each branch still gets a fresh unification environment.
            let matchedFact = false, matchedProvider = false;
            const matchingFacts = factMatches(current);
            for (const fact of matchingFacts) {
                if (!spend())
                    break;
                const binding = new Map(currentBranch.env);
                if (!matchRecord(current, fact.fact, binding))
                    continue;
                matchedFact = true;
                if (shareable && matchingFacts.length === 1 && groundedProofs.size < 4096)
                    groundedProofs.set(key, fact.id);
                const tree = new Map(currentBranch.tree);
                tree.set(obligation.path, { kind: 'fact', wanted: current, fact: fact.id });
                push({ ...currentBranch, env: binding, tree, pending: tail });
            }
            for (const provider of options) {
                if (!spend())
                    break;
                const { tool, rule, promise } = provider;
                const instance = freshen({ promise, needs: tool?.needs ?? rule.needs, guards: rule?.guards ?? [], params: (tool?.params ?? []).map(p => ({ ...p, term: { $var: p.variable } })), locals: (tool?.locals ?? []).map(p => ({ ...p, term: { $var: p.variable } })), outputs: (tool?.outputs ?? []).map(p => ({ ...p, term: { $var: p.variable } })) }, String(++serial));
                const binding = new Map(currentBranch.env);
                if (!matchRecord(current, instance.promise, binding))
                    continue;
                matchedProvider = true;
                if (provider.blocked) {
                    reject(provider.blocked, { pattern: current, provider: tool.id, policies: provider.policyReasons, detail: provider.blocked === 'adapter_unavailable' ? catalog.unavailableTools.get(tool.id) : provider.blocked === 'disabled_tool' ? 'This tool was disabled by a previous outcome' : 'The active policy forbids this provider' });
                    continue;
                }
                const used = new Set(currentBranch.used), lower = currentBranch.lower + (tool && !used.has(tool.id) ? tool.cost : 0);
                if (tool)
                    used.add(tool.id);
                if (aboveBest(lower))
                    continue;
                const paths = instance.needs.map((_, i) => obligation.path + '.' + i), tree = new Map(currentBranch.tree);
                tree.set(obligation.path, { kind: tool ? 'tool' : 'rule', wanted: current, tool, rule, instance, paths, provideOrdinal: provider.provideOrdinal });
                const pending = instance.needs.map((wanted, i) => ({ wanted, path: paths[i], ancestors: next, depth: obligation.depth + 1 }));
                if (instance.guards.length)
                    pending.push({ guards: instance.guards });
                push({ env: binding, tree, pending: [...pending, ...tail], used, lower });
            }
            if (!matchedFact && !matchedProvider && !truncated)
                reject('missing_premise', { pattern: current, detail: 'No active matching fact or matching declared provider in this branch' });
            continue;
        }
        if (solutions >= bounds.maxSolutions) {
            truncated = true;
            break;
        }
        solutions++;
        const found = { env: currentBranch.env, proof: proofAt(currentBranch.tree, 'root') };
        const nodes = [], memo = new Map(), outputBindings = new Map(), outputOwners = new Map();
        let bad = false;
        function lower(value) { const resolved = walk(value, found.env); return isVar(resolved) ? outputBindings.get(resolved.$var) : subst(resolved, found.env); }
        function emit(proof) {
            const wanted = subst(proof.wanted, found.env);
            if (proof.kind === 'fact')
                return { calls: [], support: [proof.fact], explanation: { kind: 'fact', wanted, fact: proof.fact, children: [] } };
            const children = proof.children.map(emit), support = [...new Set(children.flatMap(child => child.support))];
            if (proof.kind === 'rule')
                return { calls: [...new Set(children.flatMap(child => child.calls))], support, explanation: { kind: 'rule', wanted, provider: proof.rule.id, children: children.map(child => child.explanation), guards: subst(proof.instance.guards, found.env) } };
            const args = {};
            for (const param of proof.instance.params) {
                let value = lower(param.term);
                if (value === undefined && !param.required)
                    value = param.default;
                if (value === undefined) {
                    if (param.required) {
                        bad = true;
                        reject('unbound_parameter', { provider: proof.tool.id, parameter: param.name, pattern: wanted, detail: 'The required tool input is not bound by the request, premises, or an earlier output' });
                    }
                    continue;
                }
                if (!isRef(value) && !matchesDatatype(value, param.datatype, catalog.types)) {
                    bad = true;
                    reject('parameter_type', { provider: proof.tool.id, parameter: param.name, pattern: wanted, detail: 'The inferred argument does not satisfy datatype ' + param.datatype });
                    continue;
                }
                args[param.name] = value;
            }
            for (const local of proof.instance.locals) {
                const value = lower(local.term);
                if (value === undefined || (!isRef(value) && !matchesDatatype(value, local.datatype, catalog.types))) {
                    bad = true;
                    reject('local_type', { provider: proof.tool.id, parameter: local.variable, pattern: wanted, detail: 'The precondition binding does not satisfy local datatype ' + local.datatype });
                }
            }
            const key = actionKey(proof.tool, args), policy = assessTool(proof.tool, args, state, catalog, purpose);
            if (excluded.has(key) || !policy.allowed) {
                bad = true;
                reject(excluded.has(key) ? 'exhausted_action' : 'forbidden_tool', { provider: proof.tool.id, pattern: wanted, policies: policy.reasons, detail: excluded.has(key) ? 'This invocation was already attempted without new relevant evidence or exhausted retries' : 'The active policy forbids these grounded arguments' });
            }
            const dependencies = new Set(children.flatMap(child => child.calls));
            for (const value of Object.values(args))
                if (isRef(value)) {
                    const owner = outputOwners.get(value.$ref);
                    if (!owner)
                        bad = true;
                    else
                        dependencies.add(owner);
                }
            let node = memo.get(key);
            if (!node) {
                const id = 'call_' + (nodes.length + 1);
                node = { id, tool: proof.tool, args, depends: [...dependencies], support, outputs: proof.instance.outputs.map(port => ({ id: id + '_output_' + port.name, name: port.name, datatype: port.datatype })), cost: policy.cost, policies: policy.reasons };
                nodes.push(node);
                memo.set(key, node);
                for (const output of node.outputs)
                    outputOwners.set(output.id, node.id);
            }
            else {
                node.depends = [...new Set([...node.depends, ...dependencies])];
                node.support = [...new Set([...node.support, ...support])];
            }
            for (const port of proof.instance.outputs) {
                const value = walk(port.term, found.env);
                if (isVar(value))
                    outputBindings.set(value.$var, { $ref: node.outputs.find(output => output.name === port.name).id });
            }
            return { calls: [node.id], support, explanation: { kind: 'tool', wanted, provider: proof.tool.id, call: node.id, cost: node.cost, policies: node.policies, ...(captureContractProof && { contractProof: describeContractProof(proof.tool, proof.provideOrdinal, catalog.facts) }), children: children.map(child => child.explanation) } };
        }
        const proof = emit(found.proof).explanation;
        if (bad || !nodes.length)
            continue;
        const byId = new Map(nodes.map(node => [node.id, node])), visiting = new Set(), visited = new Set();
        function acyclic(node) { if (visiting.has(node.id))
            return false; if (visited.has(node.id))
            return true; visiting.add(node.id); for (const id of node.depends)
            if (!byId.has(id) || !acyclic(byId.get(id)))
                return false; visiting.delete(node.id); visited.add(node.id); return true; }
        if (!nodes.every(acyclic))
            continue;
        const first = nodes.find(node => !node.depends.length && Object.values(node.args).every(value => !isRef(value) && isGround(value)));
        if (!first)
            continue;
        const cost = nodes.reduce((total, node) => total + node.cost, 0);
        bestCost = Math.min(bestCost, cost);
        candidates.push({ nodes, first, proof, cost });
    }
    const ranked=[];
    if(planIntuition)for(const candidate of candidates){
        if(candidate.cost!==bestCost||shouldStop())continue;
        const features=planFeatures(candidate,catalog);
        const score=planIntuition.score(features);
        if(!Number.isFinite(score))throw TypeError('Plan intuition must return a finite score');
        candidate.preference=score;
        ranked.push({first:candidate.first.tool.name,cost:candidate.cost,score,features});
    }
    candidates.sort((a, b) => a.cost - b.cost || (b.preference??-Infinity)-(a.preference??-Infinity) ||
        stableKey(a.nodes.map(node => node.tool.id)).localeCompare(stableKey(b.nodes.map(node => node.tool.id))));
    const intuition=planIntuition&&ranked.length?{model:planIntuition.name,policy:planIntuition.policy,
        candidates:ranked,selected:candidates[0].preference}:undefined;
    return candidates.length ? { status: 'planned', ...candidates[0], ...(intuition&&{intuition}), complete: !truncated, search: 'best-first', cacheHits, ...(shareGroundedFacts&&{sharedGroundedFacts}), ...(hintStats&&{branchHint:hintStats}), expansions, solutions, candidates: candidates.length } : { status: truncated ? 'budget' : 'blocked', nodes: [], complete: !truncated, search: 'best-first', cacheHits, ...(shareGroundedFacts&&{sharedGroundedFacts}), ...(hintStats&&{branchHint:hintStats}), expansions, solutions, candidates: 0, failure: { events: rejected, counts: Object.fromEntries(rejectionCounts), truncated: rejectionsTruncated } };
}
