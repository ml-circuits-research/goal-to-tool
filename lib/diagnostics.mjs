/** Evidence-based explanations of an attempted compilation. Never invokes tools. */
import { loadCatalog, catalogSchemas } from './contracts.mjs';
import { compileControls, applyControlPolicies } from './controls.mjs';
import { compileRequest, nextObjective } from './goals.mjs';
import { createBeliefState } from './state.mjs';
import { parseContextDetailed } from './observations.mjs';
import { parseNativeFacts, projectSemanticContext } from './native-facts.mjs';
import { createFreshnessView } from './freshness.mjs';
import { saturate } from './inference.mjs';
import { planInvestigation } from './investigation.mjs';
import { planNext } from './planner.mjs';
import { serializeCircuit, parseSop, validateWires } from './sop.mjs';
import { createValueWriter, emitSemantic } from './values.mjs';
import { isData, isVar, isRef, stableKey, variantKey, matchRecord, freshen } from './terms.mjs';

const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const diagnosticSchemas = {
    'diagnostic.summary': shape({ status: 'string', complete: 'boolean', attempted: 'number', achieved: 'number', scope: 'string', detail: 'string' }),
    'diagnostic.issue': shape({ kind: 'string', stage: 'string', message: 'string', wire: 'string?', concept: 'string?', role: 'string?', provider: 'string?', parameter: 'string?', pattern: 'ref?', coverage: 'ref?', category: 'string?', operation: 'string?', scope: 'term?' }),
    'diagnostic.coverage': shape({ goal: 'ref', declarations: 'number', unavailable: 'number', status: 'string' }),
    'diagnostic.investigation-probe': shape({ status: 'string' }),
    'diagnostic.investigation': shape({ declaration: 'string', role: 'string', obligation: 'ref', demand: 'ref', cost: 'number', status: 'string', mode: 'string?' }),
    'diagnostic.achievement': shape({ source: 'string', state: 'string', kind: 'string', concept: 'string', pattern: 'ref?' }),
    'diagnostic.pattern': catalogSchemas['kb.pattern'],
    'diagnostic.option': shape({ issue: 'ref', order: 'number', value: 'term' }),
    'diagnostic.policy': shape({ issue: 'ref', name: 'string' }),
    'diagnostic.cnl': shape({ language: 'string', text: 'string' }),
};
const ref = name => ({ $ref: name });
const statusSentence = {
    solved: 'The request is satisfied by confirmed evidence.',
    blocked: 'No eligible continuation was found under the current facts and policies.',
    budget: 'The search or execution budget was reached. This does not prove that no plan exists.',
    no_capability: 'The request uses a task meaning that is not declared in the catalog.',
    needs_input: 'The request needs a value or a choice before execution can continue.',
    invalid_input: 'The input does not satisfy the declared request contract.',
    invalid_catalog: 'The tool catalog does not satisfy its declared schema or semantic checks.',
    needs_observation: 'An external effect or source state remains unconfirmed.',
    inconsistent_goal: 'The requested final conditions contradict one another for the same state identity.',
    needs_model: 'A joint plan requires transition models that are missing from the catalog.',
    invalid_observation: 'A tool result failed the observation contract and was not accepted as evidence.',
    tool_error: 'A tool invocation failed before a valid result was accepted.',
    tool_stopped: 'A declared tool outcome stopped this execution.',
    timeout: 'The invocation deadline was reached.',
    cancelled: 'The execution was cancelled.',
    paused: 'The requested execution slice has completed. The task is not yet complete.',
};
const primitive = value => typeof value === 'string' ? JSON.stringify(value) : isVar(value) ? '?' + value.$var.replace(/[^A-Za-z0-9_.-]/g, '_') : isRef(value) ? '@' + value.$ref : isData(value) ? '[structured value]' : String(value);
export function patternCnl(pattern) {
    if (!pattern) return 'an unspecified fact';
    const roles = Object.entries(pattern).filter(([key]) => !['concept', 'polarity'].includes(key)).map(([key, value]) => key + '=' + primitive(value));
    return (pattern.polarity === 'negative' ? 'NOT ' : '') + pattern.concept + '(' + roles.join(', ') + ')';
}
function issueMessage(issue) {
    switch (issue.kind) {
        case 'missing_role': return 'Supply role ' + issue.role + ' for task @' + issue.wire + ' (' + issue.concept + ').';
        case 'unknown_intent': return 'Declare an intent and observable completion condition for ' + primitive(issue.concept) + ', or choose a declared task meaning.';
        case 'ambiguous_query': return 'Choose one of the distinct supported values for query @' + issue.wire + ', role ' + issue.role + '.';
        case 'query_role': return 'Query @' + issue.wire + ' needs one asked role or a declared query.binding.';
        case 'uninterpreted_role': return 'Role ' + issue.role + ' on @' + issue.wire + ' has no declared interpretation; it has not been discarded.';
        case 'invalid_schema': return 'Schema findings: ' + (issue.findings ?? []).map(f => [f.code, f.wire ? '@' + f.wire : '', f.key ?? ''].filter(Boolean).join(' ')).join('; ') + '.';
        case 'missing_premise': return 'A rejected branch requires ' + patternCnl(issue.pattern) + '. No active matching fact or declared provider matched that obligation.';
        case 'forbidden_tool': return 'Provider ' + issue.provider + ' is excluded by the current policy for this branch.';
        case 'disabled_tool': return 'Provider ' + issue.provider + ' was disabled by a previous outcome.';
        case 'adapter_unavailable': return 'Provider ' + issue.provider + ' has no executable host binding: ' + issue.detail + '.';
        case 'unbound_parameter': return 'Provider ' + issue.provider + ' needs input ' + issue.parameter + ', which is not bound by the request, its premises, or an earlier output.';
        case 'parameter_type': case 'local_type': return 'Provider ' + issue.provider + ' has an incompatible binding for ' + issue.parameter + '. ' + (issue.detail ?? '');
        case 'scoped_source_miss': return 'The read by '+issue.provider+' did not establish the requested information within that invocation’s scope.';
        case 'exhausted_action': return 'The matching invocation of ' + issue.provider + ' has already been attempted without new relevant evidence, or exhausted its retries.';
        case 'guard_failed': return 'A declared rule comparison is false in a rejected branch.';
        case 'cycle': return 'A rejected branch repeats the unresolved obligation ' + patternCnl(issue.pattern) + '.';
        case 'depth_budget': return 'The depth budget was reached while examining ' + patternCnl(issue.pattern) + '.';
        default: return issue.detail ?? issue.message ?? issue.kind;
    }
}

function declaredCoverage(catalog, goal) {
    if (!goal || !catalog) return undefined;
    let remaining = 4096, declarations = 0, unavailable = 0;
    for (const provider of [...catalog.tools, ...catalog.rules]) {
        if (--remaining < 0) return { goal, declarations, unavailable, status: 'bounded' };
        for (const effect of provider.provides ?? [provider.head]) {
            if (--remaining < 0) return { goal, declarations, unavailable, status: 'bounded' };
            if (effect?.concept !== goal.concept || !matchRecord(goal, freshen(effect, 'diagnostic-provider'))) continue;
            declarations++;
            if (catalog.unavailableTools?.has(provider.id)) unavailable++;
            break;
        }
    }
    return { goal, declarations, unavailable, status: 'installed-catalog' };
}

/** Explain only actual execution assessments/rejections; branch gaps are alternatives, not a minimal repair set. */
export function buildDiagnostics({ status, detail = '', assessments = [], calls = [], events = [], failure = null, catalog } = {}) {
    const latest = assessments.at(-1), trace = latest?.objective?.trace ?? [];
    const achievements = trace.filter(row => ['supported', 'bound', 'completed'].includes(row.state)).map(row => ({ source: row.source, state: row.state, kind: row.kind, concept: row.concept, ...(row.pattern ? { pattern: row.pattern } : {}) }));
    const issues = [], seen = new Set();
    const wanted = latest?.objective?.goal;
    const checkedCoverage=new Map();
    function coverageFor(pattern){
        if(!pattern||!catalog)return undefined;
        const key=variantKey(pattern);
        if(checkedCoverage.has(key))return checkedCoverage.get(key);
        if(checkedCoverage.size>=32)return {goal:pattern,declarations:0,unavailable:0,status:'bounded'};
        const result=declaredCoverage(catalog,pattern);
        checkedCoverage.set(key,result);
        return result;
    }
    const coverage = coverageFor(wanted);
    let boundedCoverage=coverage?.status==='bounded';
    const probeStatus = latest?.investigationProbe;
    const investigations = assessments.flatMap(row => row.investigation ? [{
        ...row.investigation, status: row.investigationProbe ? 'feasible-with-supplied-context' : 'selected',
    }] : []).slice(-12);
    const category=issue=>{
        if(['missing_role','unbound_parameter','query_role'].includes(issue.kind))return 'missing-grounded-input';
        if(issue.kind==='adapter_unavailable')return 'unavailable-provider-binding';
        if (['unknown_intent', 'root_kind', 'uninterpreted_role'].includes(issue.kind)) return 'unsupported-semantic-projection';
        if (issue.kind === 'missing_premise') {
            const checked=coverageFor(issue.pattern);
            boundedCoverage||=checked?.status==='bounded';
            if(checked?.status==='installed-catalog'&&checked.declarations===0&&
                latest.search?.status==='blocked'&&latest.search.complete&&!latest.search.failure?.truncated)
                return 'missing-compatible-capability';
            if(checked?.declarations>0&&checked.unavailable===checked.declarations)
                return 'unavailable-provider-binding';
            if((!wanted||variantKey(wanted)!==variantKey(issue.pattern))&&checked?.declarations>0)
                return 'missing-connecting-prerequisite';
        }
        if(issue.kind==='scoped_source_miss')return 'scoped-source-miss';
        return undefined;
    };
    const add = issue => {
        if (!issue) return;
        const key = stableKey([issue.kind, issue.wire, issue.role, issue.provider, issue.parameter, issue.pattern,issue.operation]);
        if (seen.has(key)) return;
        const group=category(issue);
        const effectCoverage=issue.kind==='missing_premise'?coverageFor(issue.pattern):undefined;
        const message=group==='missing-compatible-capability'?
            'No installed tool or rule declares a compatible effect for '+patternCnl(issue.pattern)+'.':issueMessage(issue);
        seen.add(key);
        issues.push({...issue,...(group&&{category:group}),...(effectCoverage&&{effectCoverage}),message});
    };
    const lastFailure = failure ?? latest?.failure;
    if (lastFailure?.kind) add({ stage: 'interpretation', ...lastFailure });
    for (const issue of latest?.search?.failure?.events ?? []) add({ stage: 'planning', ...issue });
    if(['blocked','tool_stopped'].includes(status)) {
        if(wanted&&catalog?.unavailableTools?.size){
            for(const tool of catalog.tools.filter(tool=>catalog.unavailableTools.has(tool.id)&&
                tool.provides.some(effect=>matchRecord(wanted,effect))).slice(0,12)){
                add({stage:'registration',kind:'adapter_unavailable',provider:tool.id,pattern:wanted,
                    detail:catalog.unavailableTools.get(tool.id)});
            }
        }
    }
    if (['blocked', 'tool_stopped', 'budget'].includes(status)) {
        const byOperation=new Map(calls.map(call=>[call.operation,call]));
        for(const event of events.filter(row=>row.kind==='observed'&&row.outcome==='not-found').slice(-12)){
            const call=byOperation.get(event.operation);
            if (call?.tool === event.tool && catalog?.tools.some(tool => tool.name === call.tool && tool.kind === 'read'))
                add({stage:'observation',kind:'scoped_source_miss',provider:call.tool,operation:event.operation,scope:call.args});
        }
    }
    if (status !== 'solved' && !issues.length && detail) add({ kind: status ?? 'unknown', stage: 'execution', detail });
    const complete = status !== 'budget' && latest?.search?.complete !== false &&
        !latest?.search?.failure?.truncated && !boundedCoverage && probeStatus !== 'bounded-unknown';
    const lines = [statusSentence[status] ?? 'Execution status: ' + status + '.'];
    lines.push('I attempted ' + calls.length + ' tool call' + (calls.length === 1 ? '.' : 's.'));
    for (const achievement of achievements.filter(row => row.kind === 'want').slice(0, 12))
        lines.push((achievement.state === 'completed' ? 'Completed earlier in this task: ' : 'Supported now: ') + patternCnl(achievement.pattern) + '.');
    for (const issue of issues.slice(0, 12)) lines.push(issue.message);
    for (const investigation of investigations)
        lines.push((investigation.status === 'selected' ? 'Selected investigation for ' : 'Feasible read-only investigation for ') +
            patternCnl(investigation.obligation) + ' seeks ' + patternCnl(investigation.demand) + '.');
    if (!complete) lines.push('The diagnostic search or report is bounded; additional alternatives may exist.');
    if (issues.some(issue => issue.kind === 'missing_premise'))
        lines.push('Provide evidence for a missing premise or register a matching capability. Each listed gap belongs to an attempted branch; filling one gap does not by itself prove the whole task can be completed.');
    const cnlText = lines.join('\n');
    const rows = [{ id: ref('diagnosis'), type: 'diagnostic.summary', status: status ?? 'unknown', complete, attempted: calls.length, achieved: achievements.filter(a => a.kind === 'want').length, scope: 'active-evidence-and-attempted-branches', detail }];
    const writer = createValueWriter('diagnostic_value'), variables = new Map();
    let serial = 0;
    const lower = value => {
        if (isVar(value)) {
            if (!variables.has(value.$var)) variables.set(value.$var, 'v_' + (variables.size + 1));
            return { $var: variables.get(value.$var) };
        }
        if (isData(value) || value === null || Array.isArray(value)) return writer.write(value);
        return value;
    };
    const pattern = value => {
        const id = 'diagnostic_pattern_' + (++serial);
        rows.push({ id: ref(id), type: 'diagnostic.pattern', ...Object.fromEntries(Object.entries(value).map(([key, term]) => [key, lower(term)])) });
        return ref(id);
    };
    if (probeStatus) rows.push({ id: ref('investigation_probe'), type: 'diagnostic.investigation-probe', status: probeStatus });
    if (coverage) rows.push({ id: ref('diagnostic_coverage'), type: 'diagnostic.coverage', ...coverage, goal: pattern(coverage.goal) });
    investigations.forEach((row, index) => rows.push({
        id: ref('investigation_' + (index + 1)), type: 'diagnostic.investigation',
        declaration: row.declaration, role: row.role, cost: row.cost, status: row.status, ...(row.mode&&{mode:row.mode}),
        obligation: pattern(row.obligation), demand: pattern(row.demand),
    }));
    achievements.forEach((row, index) => rows.push({ id: ref('achievement_' + (index + 1)), type: 'diagnostic.achievement', ...row, ...(row.pattern ? { pattern: pattern(row.pattern) } : {}) }));
    issues.forEach((issue, index) => {
        const id = 'issue_' + (index + 1), fields = Object.fromEntries(['wire', 'concept', 'role', 'provider', 'parameter','category','operation'].filter(key => typeof issue[key] === 'string').map(key => [key, issue[key]]));
        const obligation=issue.pattern&&pattern(issue.pattern);
        const coverageId=issue.effectCoverage&&ref(id+'_coverage');
        if(coverageId)rows.push({id:coverageId,type:'diagnostic.coverage',...issue.effectCoverage,goal:obligation});
        rows.push({id:ref(id),type:'diagnostic.issue',kind:issue.kind,stage:issue.stage,message:issue.message,...fields,
            ...(issue.scope&&{scope:writer.write(issue.scope)}),...(obligation&&{pattern:obligation}),
            ...(coverageId&&{coverage:coverageId})});
        (issue.candidates ?? []).slice(0, 64).forEach((candidate, at) => rows.push({ id: ref(id + '_option_' + (at + 1)), type: 'diagnostic.option', issue: ref(id), order: at + 1, value: lower(candidate.value) }));
        (issue.policies ?? []).forEach((name, at) => rows.push({ id: ref(id + '_policy_' + (at + 1)), type: 'diagnostic.policy', issue: ref(id), name }));
    });
    rows.push({ id: ref('diagnostic_cnl'), type: 'diagnostic.cnl', language: 'en', text: cnlText });
    return { status, complete, issues, achievements, coverage, investigations, probeStatus, cnlText, diagnosticText: serializeCircuit(rows) + emitSemantic(writer.wires) };
}

/** Analyze a supplied result, or perform a bounded, read-only compilation probe against supplied context. */
export function diagnoseRequest({ catalogText, requestText, contextText = '', domainContextText = '', result, limits = {}, probeInvestigation = false, clock = () => Date.now() }) {
    if (result?.diagnosis) return result.diagnosis;
    if (result) return buildDiagnostics(result);
    const explain = input => ({ ...buildDiagnostics(input), requestText });
    let catalog, request, objective;
    try { catalog = loadCatalog(catalogText); }
    catch (error) { return explain({ status: 'invalid_catalog', detail: error.message }); }
    try {
        const controls = compileControls(requestText, contextText);
        applyControlPolicies(catalog, controls);
        request = compileRequest(requestText, catalog);
        const legacy = projectSemanticContext(parseContextDetailed(contextText), catalog), native = parseNativeFacts(domainContextText, { catalog });
        const state = createBeliefState(catalog, [], { clock });
        const entries = [...legacy.entries, ...native.entries];
        state.integrate(entries.map(entry => entry.fact), { metadataByFact: new Map(entries.map(entry => [stableKey(entry.fact), { source: entry.source, observedAt: entry.observedAt }])), source: 'context', observedAt: null });
        const selected = new Set();
        function include(reference) {
            if (!isRef(reference) || selected.has(reference.$ref)) return;
            const wire = request.byId.get(reference.$ref);
            if (!wire || !['semantic-goal.info', 'semantic-goal.attachment'].includes(wire.type)) throw Error('A given fact must have ground info/attachment references');
            selected.add(reference.$ref);
            for (const [key, value] of Object.entries(wire)) if (key !== 'id') for (const item of Array.isArray(value) ? value : [value]) if (isRef(item)) include(item);
        }
        for (const reference of [].concat(request.root.given ?? [])) if (request.byId.get(reference.$ref)?.type === 'semantic-goal.info') include(reference);
        if (selected.size) {
            const given = projectSemanticContext(parseContextDetailed(emitSemantic(request.wires.filter(w => selected.has(w.id.$ref)), { sourceText: requestText })), catalog);
            state.integrate(given.facts, { observedAt: null, source: 'request' });
        }
        const view = createFreshnessView(state, controls, { clock, startedAt: clock() });
        const inference = saturate(catalog, view, { maxRounds: Math.min(controls.get('inference.max-rounds'), limits.maxRounds ?? 64), maxMatches: Math.min(controls.get('inference.max-matches'), limits.maxMatches ?? 5000), maxDerived: Math.min(controls.get('inference.max-derived'), limits.maxDerived ?? 1000) });
        if (inference.status !== 'ok') return explain({ status: inference.status, detail: inference.detail });
        objective = nextObjective(request, catalog, view);
        if (objective.ready) return explain({ status: 'solved', catalog, assessments: [{ objective }] });
        const search = planNext({ catalog, state: view, goal: objective.goal, purpose: objective.query ? 'query' : 'task', limits: { maxDepth: Math.min(controls.get('planning.max-depth'), limits.maxDepth ?? 18), maxExpansions: Math.min(controls.get('planning.max-expansions'), limits.maxExpansions ?? 2000), maxSolutions: Math.min(controls.get('planning.max-solutions'), limits.maxSolutions ?? 64) } });
        const canProbe = probeInvestigation && search.status === 'blocked' && search.complete &&
            !objective.search && objective.goal && catalog.investigations.length > 0;
        const probeDeadline = performance.now() + Math.min(controls.get('execution.time-budget') ?? 50, 50);
        const next = canProbe && planInvestigation({
            catalog, state: view, goal: objective.goal, blocked: search,
            limits: { maxDepth: Math.min(controls.get('planning.max-depth'), limits.maxDepth ?? 8, 8),
                maxExpansions: Math.min(controls.get('planning.max-expansions'), limits.maxExpansions ?? 256, 256),
                maxSolutions: Math.min(controls.get('planning.max-solutions'), limits.maxSolutions ?? 16, 16) },
            frontierLimits: { maxDepth: Math.min(controls.get('retrieval.max-depth'), 6),
                maxPatterns: Math.min(controls.get('retrieval.max-patterns'), 32),
                maxExpansions: Math.min(controls.get('retrieval.max-expansions'), 128) },
            allowUnimplementedEvidence: controls.get('interpretation.mode') !== 'strict',
            remainingCost: controls.get('execution.max-cost') ?? Infinity,
            shouldStop: () => performance.now() >= probeDeadline,
        });
        return explain({ catalog, status: search.status, detail: search.status === 'planned' ? 'An executable frontier was found. No tool was called and external coverage was not checked.' : 'Read-only probe over the supplied active context; external retrieval and global planning were not performed.', assessments: [{ objective, search, ...(canProbe && { investigationProbe: next ? 'feasible-with-supplied-context' : 'bounded-unknown' }),
            ...(next && { investigation: next.discovery }) }] });
    }
    catch (error) { return explain({ status: error.status ?? 'invalid_input', detail: error.message, failure: error.goalIssue, assessments: error.goalTrace ? [{ objective: { trace: error.goalTrace } }] : [] }); }
}

export function validateDiagnostics(text) {
    const wires = parseSop(text).wires, errors = validateWires(wires.filter(w => !w.type.startsWith('semantic-goal.')), diagnosticSchemas, { allowVariables: true });
    const ids = new Set(wires.map(w => w.id.$ref));
    for (const wire of wires) for (const [key, value] of Object.entries(wire)) if (key !== 'id') for (const item of [].concat(value)) if (isRef(item) && !ids.has(item.$ref)) errors.push('Unresolved diagnostic reference ' + item.$ref);
    return errors;
}
