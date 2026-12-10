import { PriorityQueue } from '../priority-queue.mjs';

export const CORRIDOR_FEATURE_NAMES = Object.freeze([
    'within_cost_bound', 'minimum_cost_slack', 'minimum_hop_witness',
    'premises_reachable', 'fraction_reachable', 'proof_layer_proximity',
]);

function shortestPaths(start, edges) {
    const distance = new Map();
    const queue = new PriorityQueue((left, right) => left.cost - right.cost || left.hops - right.hops);
    queue.push({ node: start, cost: 0, hops: 0 });
    while (queue.size) {
        const current = queue.pop();
        if (distance.has(current.node)) continue;
        distance.set(current.node, current);
        for (const { node, weight } of edges.get(current.node) ?? []) {
            if (!distance.has(node)) queue.push({ node, cost: current.cost + weight, hops: current.hops + 1 });
        }
    }
    return distance;
}

function weightedContext(goal, candidates) {
    if (typeof goal.start !== 'string' || typeof goal.target !== 'string') return null;
    const expected = { route: 'edge', bound: 'bound' }[goal.concept];
    if (!expected) return null;
    const forward = new Map(), reverse = new Map();
    function add(index, key, node, weight) {
        const adjacent = index.get(key) ?? [];
        adjacent.push({ node, weight });
        index.set(key, adjacent);
    }
    for (const { concept, roles } of candidates) {
        if (concept !== expected || roles.polarity === 'negative') continue;
        const { from, to, cost, offset } = roles;
        const weight = cost ?? offset;
        if (typeof from !== 'string' || typeof to !== 'string' || !Number.isFinite(weight) || weight < 0) continue;
        add(forward, from, to, weight);
        add(reverse, to, from, weight);
    }
    const fromStart = shortestPaths(goal.start, forward);
    const minimum = fromStart.get(goal.target);
    return minimum ? { fromStart, toTarget: shortestPaths(goal.target, reverse), minimum, expected } : null;
}

function ruleDepths(goal, candidates) {
    if (goal.concept !== 'prove') return null;
    const depth = new Map();
    const rules = [];
    for (const { concept, roles } of candidates) {
        if (roles.polarity === 'negative') continue;
        if (concept === 'assertion' && typeof roles.atom === 'string') depth.set(roles.atom, 0);
        if (concept === 'rule' && typeof roles.head === 'string' && Array.isArray(roles.body) && roles.body.length <= 128)
            rules.push(roles);
    }
    // Only a bounded local feature computation. An unsettled depth is unknown.
    for (let layer = 1; layer <= 12; layer++) {
        const frontier = new Set();
        for (const { head, body } of rules)
            if (!depth.has(head) && body.every(atom => depth.has(atom))) frontier.add(head);
        if (!frontier.size) break;
        for (const atom of frontier) depth.set(atom, layer);
    }
    return depth;
}

export function prepareCorridorFeatures(goal, candidates) {
    const weighted = weightedContext(goal, candidates);
    const depth = ruleDepths(goal, candidates);
    return ({ concept, roles }, core) => {
        const features = new Float64Array(CORRIDOR_FEATURE_NAMES.length);
        if (roles.polarity === 'negative') return features;
        if (weighted && concept === weighted.expected) {
            const from = weighted.fromStart.get(roles.from), to = weighted.toTarget.get(roles.to);
            const weight = roles.cost ?? roles.offset;
            if (from && to && Number.isFinite(weight) && weight >= 0) {
                const total = from.cost + weight + to.cost;
                const slack = Math.max(0, total - weighted.minimum.cost);
                features[0] = total <= (goal.maxCost ?? weighted.minimum.cost) ? 1 : 0;
                features[1] = 1 / (1 + slack);
                features[2] = slack === 0 && from.hops + 1 + to.hops === weighted.minimum.hops ? 1 : 0;
            }
        }
        if (depth && concept === 'rule' && Array.isArray(roles.body)) {
            const known = roles.body.filter(atom => depth.has(atom));
            features[3] = Number(known.length === roles.body.length);
            features[4] = known.length / Math.max(1, roles.body.length);
            features[5] = depth.has(roles.head) ? core[11] / (1 + depth.get(roles.head)) : 0;
        }
        return features;
    };
}

export function symbolicWeightedCorridor(features) {
    const graph = features[17] || features[18];
    if (features[21]) return -1;
    if (graph) return 16 * features[34] + 8 * features[32] + 4 * features[33] + features[11];
    return (features[15] ? 8 : 5 * features[35]) + 2 * features[11] + features[36] + features[37];
}
