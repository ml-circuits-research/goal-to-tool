/** Semi-naive additions, support overdeletion and targeted rederivation, with atomic rounds. */
import { normalizeFact, validateFact } from './contracts.mjs';
import { matchRecord, subst, stableKey, isGround } from './terms.mjs';
import { guardsHold } from '../knowledge/knowledge.mjs';
class InferenceBudget extends Error {
}
const caches = new WeakMap();
export const invalidateInference = state => caches.delete(state);
/** The child begins with exactly its parent's saturated facts; future changes are local. */
export function inheritInference(parent, child) { const prior = caches.get(parent); if (prior && prior.revision === parent.revision)
    caches.set(child, { catalog: prior.catalog, revision: child.revision }); }
export function saturate(catalog, state, limits = {}) {
    const bounds = { maxRounds: 64, maxMatches: 50000, maxDerived: 10000, strategy: 'incremental', ...limits };
    const derivations = [], added = [], knownProofs = new Set();
    let rounds = 0, matches = 0, ruleEvaluations = 0, mode = 'full';
    const result = (status, detail = '') => ({ status, detail, derivations, added, rounds, matches, ruleEvaluations, mode });
    try {
        for (const [key, value] of Object.entries(bounds))
            if (key === 'strategy') {
                if (!['incremental', 'full'].includes(value))
                    throw new TypeError('Invalid inference strategy');
            }
            else if (!['maxRounds', 'maxMatches', 'maxDerived'].includes(key) || !Number.isSafeInteger(value) || value < 1)
                throw new TypeError('Invalid inference budget ' + key);
        const rules = catalog.rules ?? [];
        if (!rules.length)
            return result('ok');
        const cached = caches.get(state);
        let full = bounds.strategy === 'full' || !cached || cached.catalog !== catalog || !state.changesSince, delta = [], rederive = [];
        if (!full) {
            const changes = state.inferenceChangesSince ? state.inferenceChangesSince(cached.revision) : state.changesSince(cached.revision);
            if (changes.reset)
                full = true;
            else {
                delta = [...new Map([...changes.added, ...changes.updated].map(record => [record.id, record])).values()];
                rederive = changes.removed.filter(record => record.mode === 'derived');
            }
        }
        mode = full ? 'full' : 'incremental';
        if (!full && !delta.length && !rederive.length) {
            caches.set(state, { catalog, revision: state.inferenceRevision ?? state.revision });
            return result('ok');
        }
        const identity = fact => { const definition = catalog.facts.get(fact.concept); return definition.keys.length ? stableKey([fact.concept, ...definition.keys.map(key => fact[key])]) : stableKey(fact); };
        const candidates = pattern => state.candidates ? state.candidates(pattern) : state.active().filter(record => record.fact.concept === pattern.concept);
        const exact = fact => state.findExact ? state.findExact(fact) : candidates(fact).find(record => stableKey(record.fact) === stableKey(fact));
        const sameIdentity = fact => state.getByIdentity ? state.getByIdentity(fact) : candidates({ concept: fact.concept, ...Object.fromEntries(catalog.facts.get(fact.concept).keys.map(key => [key, fact[key]])) }).find(record => record.mode !== 'receipt' && identity(record.fact) === identity(fact));
        while (rounds < bounds.maxRounds) {
            const pending = new Map(), identities = new Map(), roundProofs = new Map(), deltaConcepts = new Map();
            for (const record of delta) {
                if (!candidates(record.fact).some(visible => visible.id === record.id))
                    continue;
                const bucket = deltaConcepts.get(record.fact.concept) ?? [];
                bucket.push(record);
                deltaConcepts.set(record.fact.concept, bucket);
            }
            function spend() { if (matches >= bounds.maxMatches)
                throw new InferenceBudget('Inference match budget exhausted'); matches++; }
            function* join(rule, index, env, support, anchor = -1) {
                if (index === rule.needs.length) {
                    if (guardsHold(rule.guards, env))
                        yield { env, support: support.filter(Boolean) };
                    return;
                }
                if (index === anchor) {
                    yield* join(rule, index + 1, env, support, anchor);
                    return;
                }
                const wanted = subst(rule.needs[index], env);
                for (const record of candidates(wanted)) {
                    spend();
                    const next = new Map(env);
                    if (matchRecord(wanted, record.fact, next)) {
                        const nextSupport = [...support];
                        nextSupport[index] = record.id;
                        yield* join(rule, index + 1, next, nextSupport, anchor);
                    }
                }
            }
            function* proofs(rule) {
                if (full) {
                    ruleEvaluations++;
                    yield* join(rule, 0, new Map(), []);
                    return;
                }
                for (let index = 0; index < rule.needs.length; index++) {
                    const possible = deltaConcepts.get(rule.needs[index].concept);
                    if (!possible?.length)
                        continue;
                    ruleEvaluations++;
                    for (const record of possible) {
                        spend();
                        const env = new Map();
                        if (matchRecord(rule.needs[index], record.fact, env)) {
                            const support = [];
                            support[index] = record.id;
                            yield* join(rule, 0, env, support, index);
                        }
                    }
                }
                for (const removed of rederive)
                    if (removed.fact.concept === rule.head.concept) {
                        const env = new Map();
                        if (matchRecord(rule.head, removed.fact, env)) {
                            ruleEvaluations++;
                            yield* join(rule, 0, env, []);
                        }
                    }
            }
            for (const rule of rules) {
                if (!rule.needs?.length)
                    throw new TypeError('A rule needs confirmed premises: ' + rule.id);
                for (const proof of proofs(rule)) {
                    const conclusion = normalizeFact(subst(rule.head, proof.env));
                    if (!isGround(conclusion))
                        throw new TypeError('Rule conclusion is not ground: ' + rule.id);
                    validateFact(conclusion, catalog);
                    if (catalog.facts.get(conclusion.concept).mode !== 'derived')
                        throw new TypeError('Rule conclusion must be derived: ' + rule.id);
                    const key = stableKey(conclusion), keyIdentity = identity(conclusion), prior = identities.get(keyIdentity) ?? (sameIdentity(conclusion) ? stableKey(sameIdentity(conclusion).fact) : undefined);
                    if (prior !== undefined && prior !== key)
                        throw new TypeError('Conflicting derived identity from rule ' + rule.id + ': ' + keyIdentity);
                    identities.set(keyIdentity, key);
                    const derivation = { rule: rule.id, conclusion, support: [...new Set(proof.support)] }, proofKey = stableKey([rule.id, key, [...derivation.support].sort()]);
                    if (!knownProofs.has(proofKey))
                        roundProofs.set(proofKey, derivation);
                    if (!exact(conclusion) && !pending.has(key)) {
                        if (added.length + pending.size >= bounds.maxDerived)
                            throw new InferenceBudget('Inference derived-fact budget exhausted');
                        pending.set(key, derivation);
                    }
                }
            }
            let update = { added: [] };
            if (pending.size) {
                const supportByFact = new Map([...pending].map(([key, proof]) => [key, proof.support]));
                update = state.integrate([...pending.values()].map(proof => proof.conclusion), { supportByFact, source: 'inference' });
            }
            rounds++;
            added.push(...update.added);
            for (const [key, proof] of roundProofs) {
                knownProofs.add(key);
                derivations.push(proof);
            }
            if (!pending.size) {
                caches.set(state, { catalog, revision: state.inferenceRevision ?? state.revision });
                return result('ok');
            }
            delta = [...new Set([...update.added, ...(update.updated ?? [])])].map(id => state.getRecord ? state.getRecord(id) : state.active().find(record => record.id === id)).filter(record => record?.active);
            rederive = [];
            full = false;
        }
        caches.delete(state);
        return result('budget', 'Inference round budget exhausted before a fixed point was confirmed');
    }
    catch (error) {
        caches.delete(state);
        return result(error instanceof InferenceBudget ? 'budget' : 'invalid_knowledge', error.message);
    }
}
