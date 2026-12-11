/** Bounded backward relevance analysis for external knowledge acquisition. No tools are executed. */
import { freshen, matchRecord, subst, isGround, stableKey, variantKey } from '../lib/terms.mjs';
import { normalizeFact, validateFact } from '../lib/contracts.mjs';
import { guardsHold } from './knowledge.mjs';
export function enumerateRetrievalFrontiers({ catalog, state, goal, maxDepth = 18, maxPatterns = 128, maxExpansions = 5000, admitProvider, shouldStop = () => false }) {
    for (const [name, value] of Object.entries({ maxDepth, maxPatterns, maxExpansions }))
        if (!Number.isSafeInteger(value) || value < (name === 'maxDepth' ? 0 : 1))
            throw new TypeError('Invalid retrieval bound ' + name);
    const patterns = [], seen = new Map(), providers = new Map();
    let expansions = 0, serial = 0, truncated = false;
    const addProvider = (concept, item) => { const list = providers.get(concept) ?? []; list.push(item); providers.set(concept, list); };
    for (const tool of catalog.tools)
        for (const promise of tool.provides)
            addProvider(promise.concept, { id: tool.id, promise, needs: tool.needs, guards: [],
                args: Object.fromEntries(tool.params.map(port => [port.name, { $var: port.variable }])) });
    for (const rule of catalog.rules ?? [])
        addProvider(rule.head.concept, { id: rule.id, promise: rule.head, needs: rule.needs, guards: rule.guards });
    function add(wanted, depth, via) {
        const pattern = normalizeFact(Object.fromEntries(Object.entries(wanted).filter(([, value]) => isGround(value))));
        validateFact(pattern, catalog, { partial: true });
        const key = stableKey(pattern), exact = Object.keys(pattern).length === Object.keys(wanted).length && Object.values(wanted).every(isGround);
        if (seen.has(key)) {
            if (exact)
                seen.get(key).exact = true;
            return;
        }
        if (patterns.length >= maxPatterns) {
            truncated = true;
            return;
        }
        const record = { pattern, exact, wanted: structuredClone(wanted), via: [...via], depth };
        patterns.push(record);
        seen.set(key, record);
    }
    function spend() { if (shouldStop() || expansions >= maxExpansions) {
        truncated = true;
        return false;
    } expansions++; return true; }
    function* visit(wanted, env, ancestors, depth, via) {
        if (depth > maxDepth) {
            truncated = true;
            yield env;
            return;
        }
        if (!spend())
            return;
        const current = normalizeFact(subst(wanted, env)), key = variantKey(current);
        if (ancestors.has(key)) {
            yield env;
            return;
        }
        const nextAncestors = new Set([...ancestors, key]);
        let known = false;
        if (depth === 0)
            add(current, depth, via); // Root acquisition may be required to prove exhaustive coverage.
        for (const record of state.candidates(current)) {
            if (!spend())
                return;
            const next = new Map(env);
            if (matchRecord(current, record.fact, next)) {
                known = true;
                yield next;
            }
        }
        if (known)
            return;
        add(current, depth, via);
        if (patterns.length >= maxPatterns) {
            truncated = true;
            yield env;
            return;
        }
        let yielded = false;
        for (const provider of providers.get(current.concept) ?? []) {
            if (!spend())
                return;
            const instance = freshen(provider, 'retrieval_' + (++serial)), binding = new Map(env);
            if (!matchRecord(current, instance.promise, binding) ||
                !guardsHold(instance.guards, binding, { optimistic: !admitProvider }) ||
                admitProvider && !admitProvider(provider.id, subst(instance.args, binding), subst(instance.needs, binding), depth, provider.promise))
                continue;
            function* needsAt(index, local) {
                if (index === instance.needs.length) {
                    if (guardsHold(instance.guards, local, { optimistic: true }))
                        yield local;
                    return;
                }
                for (const next of visit(instance.needs[index], local, nextAncestors, depth + 1, [...via, provider.id]))
                    yield* needsAt(index + 1, next);
            }
            for (const next of needsAt(0, binding)) {
                yielded = true;
                yield next;
            }
        }
        if (!yielded)
            yield env; // A missing external premise can still be acquired before later siblings.
    }
    for (const unused of visit(normalizeFact(goal), new Map(), new Set(), 0, [])) {
        void unused;
        if (expansions >= maxExpansions) {
            truncated = true;
            break;
        }
    }
    return { patterns, complete: !truncated, expansions };
}
export const relevantRetrievalPatterns = options => enumerateRetrievalFrontiers(options).patterns;
