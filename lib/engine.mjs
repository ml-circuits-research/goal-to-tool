/** Repeated planning, one grounded invocation, validated observation, belief revision. */
import { loadCatalog, instantiatePreparedCatalog, matchesDatatype } from './contracts.mjs';
import { decodeSelectedCall } from './calls.mjs';
export { runtimeSchemas, runtimeSchemaText } from './calls.mjs';
import { parseObservation, parseContext, parseContextDetailed, makeObservation, emitSemantic } from './observations.mjs';
import { parseNativeFacts, parseNativeObservation, makeNativeObservation, isNativeObservation, requiresNative, projectSemanticContext } from './native-facts.mjs';
import { compileRequest, nextObjective } from './goals.mjs';
import { createBeliefState } from './state.mjs';
import { planPartialFrontier } from './partial-frontier.mjs';
import { planInvestigation } from './investigation.mjs';
import { planNext, actionKey } from './planner.mjs';
import { matchRecord, subst, stableKey, isRef, isData, isGround, unboxData } from './terms.mjs';
import { serializeCircuit } from './sop.mjs';
import { createValueWriter } from './values.mjs';
import { validateOutcomeFacts, matchObserved } from './outcomes.mjs';
import { saturate, invalidateInference } from './inference.mjs';
import { assessTool, actionFingerprint, applyToolAvailability } from './policy.mjs';
import { makeProgressText } from './progress.mjs';
const ref = id => ({ $ref: id });
import { inputBindings, actualNeeds, observationChecked, confirmedOriginalOutcome, compiledText } from './execution-protocol.mjs';
import { compileControls, applyControlPolicies } from './controls.mjs';
import { createFreshnessView } from './freshness.mjs';
import { createCoverageLedger, createQueryGuard, validateCoverage } from './search.mjs';
import { planGlobal, supportsGlobalGoals, globalModelCoverage, conflictingGoals } from './global-planner.mjs';
import { fingerprintExecution, encodeCheckpoint, decodeCheckpoint } from './checkpoint.mjs';
import { lookupGoalPattern, lookupPrerequisites } from '../knowledge/lookup-strategies.mjs';
import { withDeadline, throwIfAborted } from './deadline.mjs';
import { buildDiagnostics } from './diagnostics.mjs';
export function newExecutionId() {
    if (typeof globalThis.crypto?.randomUUID !== 'function')
        throw Error('Supply an executionId when cryptographic UUID generation is unavailable');
    return 'exec_' + globalThis.crypto.randomUUID().replaceAll('-', '_');
}
export async function runAgent({ catalogText, preparedCatalog, requestText, contextText = '', domainContextText = '', invoke, executionId, limits = {}, readOnly = false, onEvent, onDebug, onState, journal, resume, knowledgeStore, knowledgeStrategy = lookupPrerequisites, planIntuition, branchHint, captureContractProof = false, signal, clock = () => Date.now(), monotonicClock = () => globalThis.performance?.now() ?? Date.now() }) {
    if (typeof knowledgeStrategy !== 'function') throw new TypeError('knowledgeStrategy must be a function');
    if (typeof monotonicClock !== 'function') throw Error('monotonicClock must be a function');
    const sliceStartedAt = monotonicClock();
    if (!Number.isFinite(sliceStartedAt)) throw Error('Invalid monotonic clock');
    const suppliedExecutionId = executionId !== undefined;
    executionId ??= newExecutionId();
    let catalog, catalogProblem;
    try { catalog = preparedCatalog ? instantiatePreparedCatalog(preparedCatalog, catalogText) : loadCatalog(catalogText); }
    catch (error) { catalog = loadCatalog(''); catalogProblem = error; catalogProblem.status = 'invalid_catalog'; }
    if (typeof invoke !== 'function' || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(executionId) || typeof clock !== 'function')
        throw Error('Invoker, clock and stable execution identifier are required');
    let startedAt = clock();
    if (!Number.isFinite(startedAt) || startedAt < 0)
        throw Error('Invalid execution clock');
    let state = createBeliefState(catalog, [], { clock }), view = state, controls, request, bounds = { maxSteps: 40, planner: {}, global: {}, inference: {} };
    const events = [], plans = [], observations = [], calls = [], derivations = [], assessments = [], changes = [], retrievals = [];
    const attempts = new Map(), retryCounts = new Map(), replayCounts = new Map(), taskBindings = new Map(), exhaustedRetries = new Set(), completedTasks = new Set(), rememberedPure = new Map(), disabled = new Set(), disabledModels = new Set(), retrievalSeen = new Set();
    let coverage = createCoverageLedger(), step = 0, iteration = 0, status = 'running', detail = '', recovery = null, pending = null, replay = null, inferredRevision = -1, inferredEvidence = '', inferredExpiration = -1, spentCost = 0, hydratedFacts = 0, stepsAtEntry = 0;
    let generation = 0, identity = null, journalActive = false, journalBroken = false, failure = null, initialized = false;
    const remainingTime = () => bounds.timeBudgetMs == null ? Infinity : Math.max(0, bounds.timeBudgetMs - Math.max(0, monotonicClock() - sliceStartedAt));
    const timeExpired = () => remainingTime() <= 0;
    function recordUpdate(update) { const evidence = [...new Set([...(update.added ?? []), ...(update.updated ?? [])])].map(id => state.getRecord(id)).filter(Boolean).map(record => ({ fact: record.id, observedAt: record.observedAt, source: record.source })); changes.push({ iteration, ...update, revision: update.revision ?? state.revision, evidence }); }
    // Awaited observers count toward cooperative elapsed-time limits.
    const emitDebug = typeof onDebug === 'function';
    async function debugEvent(row, detail) {
        try { await onDebug(structuredClone(row), detail && structuredClone(detail)); }
        catch { /* Ignore observer exceptions; the observer receives detached copies. */ }
    }
    let planningElapsedMs;
    async function event(kind, data = {}, debug) {
        const row = { id: ref('event_' + (events.length + 1)), type: 'agent.event', order: events.length + 1, kind, iteration, ...data };
        events.push(row);
        if (onEvent) await onEvent(structuredClone(row));
        if (emitDebug) await debugEvent(row, debug);
    }
    const packed = call => call ? { tool: call.tool.id, args: call.args, operation: call.operation, bindings: [...call.bindings], support: call.support, argv: call.argv ?? [], purpose: call.purpose ?? 'task', recoveryOf: call.recoveryOf ?? null } : null;
    const unpacked = call => { if (!call)
        return null; const tool = catalog.toolById.get(call.tool); if (!tool)
        throw Error('Checkpoint names an undeclared tool'); return { ...call, tool, bindings: new Map(call.bindings) }; };
    function snapshot() { return { format: 3, initialized, status, detail, startedAt, step, iteration, spentCost, hydratedFacts, state: state.exportSnapshot(), events, plans, observations, calls, derivations, assessments, changes, retrievals, attempts: [...attempts].map(([key, value]) => [key, { tool: value.tool.id, args: value.args, signatures: [...value.signatures] }]), retryCounts: [...retryCounts], taskBindings: [...taskBindings], replayCounts: [...replayCounts], exhaustedRetries: [...exhaustedRetries], completedTasks: [...completedTasks], rememberedPure: [...rememberedPure], disabled: [...disabled], disabledModels: [...disabledModels], retrievalSeen: [...retrievalSeen], coverage: coverage.exportSnapshot(), recovery: packed(recovery), pending: packed(pending) }; }
    async function checkpoint() {
        if (!journalActive || journalBroken || !initialized)
            return;
        try {
            const text = await encodeCheckpoint({ executionId, generation: generation + 1, identity, snapshot: snapshot() });
            const saved = await journal.save(executionId, text, { expectedGeneration: generation });
            if (saved.generation !== generation + 1)
                throw Error('Journal returned an inconsistent checkpoint generation');
            generation = saved.generation;
        }
        catch (error) {
            journalBroken = true;
            error.status ??= 'persistence_error';
            throw error;
        }
    }
    async function finish({ persist = true } = {}) {
        if (persist)
            try {
                await checkpoint();
            }
            catch (error) {
                status = error.status;
                detail = error.message;
            }
        // A conversation host needs confirmed deltas independently of the public
        // report verbosity. The isolated snapshot includes inactive records.
        if (typeof onState === 'function') {
            try { await onState(state.exportSnapshot(), { initialized }); }
            catch (error) { status = 'state_export_error'; detail = 'The state observer rejected the confirmed snapshot: ' + error.message; }
        }
        const reportMode = controls?.get('execution.report') ?? 'full', full = reportMode === 'full';
        const facts = full ? view.active().map(r => r.fact) : [], history = full ? state.history() : [], serializeState = requiresNative(facts) ? makeNativeObservation : makeObservation;
        const reportDerivations = full ? derivations : [], reportChanges = full ? changes : [];
        const diagnosis = buildDiagnostics({ status, detail, assessments, calls, events, failure, catalog });
        if (emitDebug)
            await debugEvent({ type: 'agent.debug', kind: 'execution_result', iteration, beliefRevision: state.revision, outcome: status },
                { objective: assessments.at(-1)?.objective, issues: diagnosis.issues, elapsedMs: status === 'solved' ? undefined : planningElapsedMs });
        return { status, detail, executionId, ...(captureContractProof && { contractProofCapture: true }), steps: step, spentCost, checkpointGeneration: generation, reportMode, reportOmissions: full ? [] : ['facts', 'history', 'changes', 'derivations', 'progress proofs', 'stateText'], metrics: { state: state.metrics(), freshness: view.freshnessMetrics?.() ?? null }, plans, observations, calls, derivations: reportDerivations, assessments, changes: reportChanges, retrievals, controlsText: controls?.text ?? '', facts, history, beliefRevision: state.revision, failure, diagnosis, diagnosticText: diagnosis.diagnosticText, cnlText: diagnosis.cnlText, traceText: serializeCircuit(events), progressText: makeProgressText({ executionId, request, assessments: full ? assessments : [], changes: reportChanges, derivations: reportDerivations, history, status, detail }), reportText: serializeCircuit([{ id: ref('report'), type: 'agent.report', execution: executionId, status, steps: step, plans: plans.length, observations: observations.length, beliefRevision: state.revision, detail }]), stateText: full ? serializeState({ operation: executionId + '_final', tool: 'agent.memory', outcome: status.replaceAll('-', '_'), facts }) : '' };
    }
    function restore(saved) {
        if (saved?.format !== 3 || saved.initialized === false || !Number.isSafeInteger(saved.step) || saved.step < 0 || !Number.isSafeInteger(saved.iteration) || saved.iteration < 0 || !Number.isFinite(saved.startedAt) || !Number.isFinite(saved.spentCost))
            throw Error('Invalid executive checkpoint');
        state = createBeliefState(catalog, [], { clock, snapshot: saved.state, indexed: controls.get('knowledge.index') === 'role' });
        startedAt = saved.startedAt;
        step = saved.step;
        iteration = saved.iteration;
        spentCost = saved.spentCost;
        hydratedFacts = saved.hydratedFacts ?? 0;
        status = saved.status;
        detail = saved.detail;
        for (const [name, target] of Object.entries({ events, plans, observations, calls, derivations, assessments, changes, retrievals }))
            target.push(...saved[name]);
        for (const [key, value] of saved.attempts)
            attempts.set(key, { ...value, tool: catalog.toolById.get(value.tool), signatures: new Set(value.signatures) });
        for (const [key, value] of saved.taskBindings ?? [])
            taskBindings.set(key, value);
        for (const [key, value] of saved.retryCounts)
            retryCounts.set(key, value);
        for (const [key, value] of saved.replayCounts ?? [])
            replayCounts.set(key, value);
        for (const [key, value] of saved.rememberedPure)
            rememberedPure.set(key, value);
        for (const [name, target] of Object.entries({ exhaustedRetries, completedTasks, disabled, disabledModels, retrievalSeen }))
            for (const value of saved[name])
                target.add(value);
        for (const id of disabledModels)
            catalog.transitions.delete(id);
        coverage = createCoverageLedger({ snapshot: saved.coverage });
        recovery = unpacked(saved.recovery);
        pending = unpacked(saved.pending);
    }
    const cap = (requested, host) => host === undefined ? requested : Math.min(requested, host);
    try {
        if (catalogProblem) throw catalogProblem;
        if (onState !== undefined && typeof onState !== 'function') throw Error('onState must be a function');
        if (invoke.catalogSource !== undefined && invoke.catalogSource !== catalogText)
            throw Error('Invoker bindings were compiled against a different catalog; rebuild bindings for this catalog');
        if (journal && !suppliedExecutionId) {
            const error = new Error('A journal requires an explicit stable executionId; a new task must have a new identifier');
            error.status = 'invalid_input'; throw error;
        }
        throwIfAborted(signal);
        if (signal != null && (typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function' || typeof signal.aborted !== 'boolean'))
            throw Error('Expected an AbortSignal');
        controls = compileControls(requestText, contextText);
        applyControlPolicies(catalog, controls);
        if (readOnly) {
            catalog.policies.scopes.set('task:write', false);
            catalog.policies.scopes.set('query:write', false);
        }
        // Host registration is separate from semantic capability. Missing bindings
        // must be excluded before planning, not discovered after selecting a call.
        applyToolAvailability(catalog, invoke.availability);
        request = compileRequest(requestText, catalog);
        bounds = { maxSteps: cap(controls.get('execution.max-steps'), limits.maxSteps), planner: { maxDepth: controls.get('planning.max-depth'), maxExpansions: controls.get('planning.max-expansions'), maxSolutions: controls.get('planning.max-solutions') }, global: { maxStates: controls.get('planning.max-states'), maxDepth: controls.get('planning.global-depth'), maxGroundings: controls.get('planning.max-groundings') }, inference: { maxRounds: controls.get('inference.max-rounds'), maxMatches: controls.get('inference.max-matches'), maxDerived: controls.get('inference.max-derived'), strategy: controls.get('inference.strategy') } };
        for (const family of ['planner', 'global', 'inference'])
            for (const [key, value] of Object.entries(limits[family] ?? {})) {
                if (!Object.hasOwn(bounds[family], key))
                    throw Error('Unknown host budget ' + family + '.' + key);
                bounds[family][key] = key === 'strategy' ? value : cap(bounds[family][key], value);
            }
        if (!Number.isSafeInteger(bounds.maxSteps) || bounds.maxSteps < 0)
            throw Error('Invalid invocation budget');
        const costCaps = [controls.get('execution.max-cost'), limits.maxCost].filter(value => value !== null && value !== undefined);
        if (costCaps.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw Error('Invalid invocation cost budget');
        bounds.maxCost = costCaps.length ? Math.min(...costCaps) : null;
        bounds.callTimeoutMs = cap(controls.get('execution.call-timeout'), limits.callTimeoutMs);
        const timeCaps = [controls.get('execution.time-budget'), limits.timeBudgetMs].filter(value => value !== null && value !== undefined);
        if (timeCaps.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 1)) throw Error('Invalid execution time budget');
        bounds.timeBudgetMs = timeCaps.length ? Math.min(...timeCaps) : null;
        bounds.maxExamined = cap(controls.get('retrieval.max-examined'), limits.maxExamined);
        if (!Number.isSafeInteger(bounds.callTimeoutMs) || bounds.callTimeoutMs < 1 || bounds.callTimeoutMs > 2147483647 || !Number.isSafeInteger(bounds.maxExamined) || bounds.maxExamined < 1 || bounds.maxExamined > 1000000)
            throw Error('Invalid adapter timeout or retrieval examination budget');
        if (controls.get('execution.persistence') === 'durable' && !journal?.durable) {
            const error = new Error('Durable persistence requires a durable journal supplied by the host');
            error.status = 'needs_persistence';
            throw error;
        }
        if (controls.get('knowledge.store') === 'external' && typeof knowledgeStore?.query !== 'function') {
            const error = new Error('External knowledge requires a store supplied by the host');
            error.status = 'needs_store';
            throw error;
        }
        if (journal) {
            if (typeof journal.load !== 'function' || typeof journal.save !== 'function')
                throw Error('Invalid journal interface');
            identity = await fingerprintExecution({ catalogText, requestText, contextText, domainContextText, readOnly });
            const existing = await journal.load(executionId), mode = resume === undefined ? controls.get('execution.resume') : resume === true ? 'require' : resume === false ? 'never' : resume;
            if (!['auto', 'require', 'never'].includes(mode))
                throw Error('Invalid resume policy');
            if (existing && mode === 'never') {
                const error = new Error('Execution already has a checkpoint and resume is forbidden');
                error.status = 'persistence_conflict';
                throw error;
            }
            if (!existing && mode === 'require') {
                const error = new Error('Required checkpoint does not exist');
                error.status = 'needs_checkpoint';
                throw error;
            }
            if (existing) {
                const decoded = await decodeCheckpoint(existing.text, { executionId, identity });
                generation = decoded.generation;
                restore(decoded.snapshot);
            }
            journalActive = true;
        }
        if (!generation) {
            const legacy = projectSemanticContext(parseContextDetailed(contextText), catalog), native = parseNativeFacts(domainContextText, { catalog }), context = { entries: [...legacy.entries, ...native.entries], facts: [...legacy.facts, ...native.facts] }, metadataByFact = new Map(context.entries.map(entry => [stableKey(entry.fact), { observedAt: entry.observedAt, source: entry.source }]));
            state = createBeliefState(catalog, [], { clock, indexed: controls.get('knowledge.index') === 'role' });
            recordUpdate(state.integrate(context.facts, { metadataByFact, observedAt: null, source: 'context' }));
            const selected = new Set();
            function include(reference) { if (!reference?.$ref || selected.has(reference.$ref))
                return; const wire = request.byId.get(reference.$ref); if (!wire || !['semantic-goal.info', 'semantic-goal.attachment'].includes(wire.type))
                throw Error('A given fact must have ground info/attachment references'); selected.add(reference.$ref); for (const value of Object.values(wire))
                for (const item of Array.isArray(value) ? value : [value])
                    if (item?.$ref && item.$ref !== wire.id.$ref)
                        include(item); }
            const given = request.root.given === undefined ? [] : Array.isArray(request.root.given) ? request.root.given : [request.root.given];
            for (const reference of given)
                if (request.byId.get(reference.$ref)?.type === 'semantic-goal.info')
                    include(reference);
            if (selected.size) {
                const context = projectSemanticContext(parseContextDetailed(emitSemantic(request.wires.filter(w => selected.has(w.id.$ref)), { sourceText: requestText })), catalog);
                recordUpdate(state.integrate(context.facts, { metadataByFact: new Map(context.entries.map(entry => [stableKey(entry.fact), { observedAt: entry.observedAt, source: entry.source }])), observedAt: null, source: 'request' }));
            }
        }
        view = createFreshnessView(state, controls, { clock, startedAt });
        initialized = true;
        if (status === 'solved')
            taskBindings.clear();
        status = 'running';
        detail = '';
        stepsAtEntry = step;
        if (generation) {
            if (pending) {
                if (pending.tool.kind === 'write' && controls.get('execution.on-uncertain') === 'stop') {
                    status = 'needs_observation';
                    detail = 'The request stops before replaying or reconciling an interrupted write';
                    return finish();
                }
                if (pending.recoveryOf || pending.tool.kind !== 'write')
                    replay = pending;
                else if (pending.tool.reconcile) {
                    recovery = pending;
                    pending = null;
                    iteration++;
                }
                else if (pending.tool.idempotent)
                    replay = pending;
                else {
                    status = 'needs_observation';
                    detail = 'The interrupted write has no declared reconciliation or idempotent replay contract';
                    return finish();
                }
            }
            await event('resumed', { detail: 'checkpoint generation ' + generation });
        }
    }
    catch (error) {
        status = error.status ?? 'invalid_input';
        detail = error.message;
        failure = error.goalIssue ?? null;
        return finish({ persist: journalActive });
    }
    async function infer() {
        const freshness = view.sync();
        const evidence = String(freshness.cursor);
        if (state.revision === inferredRevision && evidence === inferredEvidence)
            return true;
        if (freshness.expirationRevision !== inferredExpiration)
            retrievalSeen.clear();
        const before = state.revision, result = saturate(catalog, view, bounds.inference);
        for (const derivation of result.derivations) {
            const record = view.findExact(derivation.conclusion);
            if (record)
                derivations.push({ ...derivation, conclusion: record.id, iteration });
        }
        if (state.revision !== before) {
            const delta = state.changesSince(before), update = { revision: state.revision, added: delta.added.map(record => record.id), removed: delta.removed.map(record => record.id), updated: delta.updated.map(record => record.id) };
            recordUpdate(update);
            coverage.invalidateAffected(update, state);
        }
        if (result.status !== 'ok') {
            status = result.status;
            detail = result.detail;
            return false;
        }
        inferredRevision = state.revision;
        const freshAfter = view.sync();
        inferredEvidence = String(freshAfter.cursor);
        inferredExpiration = freshAfter.expirationRevision;
        if (result.added.length)
            await event('inferred', { added: result.added.length, beliefRevision: state.revision });
        return true;
    }
    function single(tool, args, purpose, goal) {
        const needs = actualNeeds(tool, args, view);
        if (!needs)
            return null;
        const policy = assessTool(tool, args, view, catalog, purpose), node = { id: 'call_1', tool, args, depends: [], support: needs.support, outputs: tool.outputs.map(port => ({ id: 'call_1_output_' + port.name, name: port.name, datatype: port.datatype })), cost: policy.cost, policies: policy.reasons };
        return { status: 'planned', complete: true, cost: policy.cost, nodes: [node], first: node, proof: goal ? { kind: 'tool', wanted: goal, provider: tool.id, call: node.id, cost: policy.cost, policies: policy.reasons, children: needs.support.map(id => ({ kind: 'fact', wanted: state.getRecord(id).fact, fact: id, children: [] })) } : null };
    }
    function missingNeed(tool, args) { const env = inputBindings(tool, args); for (const wanted of tool.needs) {
        const goal = subst(wanted, env);
        let found = false;
        for (const record of view.candidates(goal)) {
            const next = new Map(env);
            if (matchRecord(goal, record.fact, next)) {
                for (const [key, value] of next)
                    env.set(key, value);
                found = true;
                break;
            }
        }
        if (!found)
            return goal;
    } return null; }
    async function retrieve(pattern) {
        const signature = stableKey(pattern);
        let cursor = null, snapshotId;
        do {
            if (timeExpired()) { status = 'budget'; detail = 'Cooperative execution time slice exhausted during retrieval'; return false; }
            if (coverage.pages >= controls.get('retrieval.max-pages') || hydratedFacts >= controls.get('retrieval.max-facts')) {
                status = 'budget';
                detail = 'External retrieval budget exhausted';
                return false;
            }
            const limit = Math.min(controls.get('retrieval.page-size'), controls.get('retrieval.max-facts') - hydratedFacts);
            const page = await withDeadline(adapterSignal => knowledgeStore.query(pattern, { limit, cursor, maxExamined: bounds.maxExamined, signal: adapterSignal, ...(snapshotId ? { snapshot: snapshotId } : {}) }), { timeoutMs: Math.max(1, Math.min(bounds.callTimeoutMs, Math.ceil(remainingTime()))), signal, label: 'Knowledge query' });
            if (!Array.isArray(page.records) || page.records.length > limit || typeof page.complete !== 'boolean' || typeof page.snapshot !== 'string' || !page.snapshot.length || typeof page.source !== 'string' || !page.source.length || !Number.isFinite(page.observedAt) || page.observedAt < 0 || page.observedAt > clock())
                throw Error('Malformed external fact-store page');
            for (const record of page.records)
                if (record.observedAt !== null && record.observedAt !== undefined && (!Number.isFinite(record.observedAt) || record.observedAt < 0 || record.observedAt > clock()) || record.source !== undefined && (typeof record.source !== 'string' || !record.source.length))
                    throw Error('Malformed external evidence metadata');
            if (snapshotId && snapshotId !== page.snapshot) {
                status = 'needs_observation';
                detail = 'External knowledge changed during exhaustive traversal';
                return false;
            }
            snapshotId = page.snapshot;
            if (page.complete && page.nextCursor !== null || !page.complete && (typeof page.nextCursor !== 'string' || page.nextCursor === cursor))
                throw Error('External store returned a non-progressing cursor');
            const facts = page.records.map(record => record.fact);
            if (facts.some(fact => !matchRecord(pattern, fact, new Map())))
                throw Error('External store returned facts outside its requested scope');
            const trial = createCoverageLedger({ snapshot: coverage.exportSnapshot() }), accepted = trial.accept({ scope: pattern, source: page.source, snapshot: page.snapshot, cursor: cursor ?? 'start', nextCursor: page.nextCursor, complete: page.complete, observedAt: page.observedAt, explicitTime: true, authority: 'store', start: 'start' }, facts, state);
            if (accepted.restart) {
                status = 'needs_observation';
                detail = 'External source lost its snapshot';
                return false;
            }
            const metadataByFact = new Map(page.records.map(record => [stableKey(record.fact), { source: record.source ?? page.source, observedAt: record.observedAt ?? null }]));
            const update = state.integrate(facts, { metadataByFact, invalidate: accepted.invalidate });
            trial.invalidateAffected(update, state, { except: { source: page.source, scope: pattern } });
            coverage = trial;
            hydratedFacts += facts.length;
            recordUpdate(update);
            retrievals.push({ iteration, scope: pattern, source: page.source, snapshot: page.snapshot, cursor: cursor ?? 'start', nextCursor: page.nextCursor, complete: page.complete, records: facts.length });
            await event('retrieved', { added: update.added.length, removed: update.removed.length, beliefRevision: state.revision, detail: page.source + '; ' + facts.length + ' records; ' + (page.complete ? 'complete' : 'partial') });
            cursor = page.nextCursor;
            await checkpoint();
        } while (cursor !== null);
        retrievalSeen.add(signature);
        return true;
    }
    while (true) {
        let objective, plan, call, assessment, planningStarted, purpose = 'task', replaying = false;
        planningElapsedMs = undefined;
        try {
            throwIfAborted(signal);
            if (timeExpired()) { status = 'budget'; detail = 'Cooperative execution time slice exhausted; confirmed evidence is retained'; return finish(); }
            if (!await infer())
                return finish();
            if (!recovery && !replay) {
                const assessmentStarted = emitDebug ? monotonicClock() : undefined;
                objective = nextObjective(request, catalog, view, completedTasks, { taskBindings, taskBindingMode: () => controls.get('execution.task-binding'), queryCandidates: (pattern, wire) => state.candidates(pattern).filter(record => view.eligible(record, pattern.concept, wire.id.$ref)), queryGuard: createQueryGuard({ catalog, state: view, controls, coverage, clock, startedAt, retrievalSeen }) });
                const { search, ...publicObjective } = objective;
                assessment = { iteration, beliefRevision: state.revision, objective: structuredClone(publicObjective) };
                assessments.push(assessment);
                if (emitDebug)
                    await debugEvent({ type: 'agent.debug', kind: 'assessed', iteration, beliefRevision: state.revision },
                        { objective: publicObjective, elapsedMs: Math.max(0, monotonicClock() - assessmentStarted) });
                if (objective.ready) {
                    status = 'solved';
                    await event('finished', { beliefRevision: state.revision });
                    return finish();
                }
                purpose = objective.query ? 'query' : 'task';
                if (emitDebug) planningStarted = monotonicClock();
                if (controls.get('knowledge.store') === 'external') {
                    const maxPatterns = controls.get('retrieval.max-patterns');
                    const frontiers = objective.query
                        ? lookupGoalPattern({ goal: objective.pattern ?? objective.goal })
                        : knowledgeStrategy({ catalog, state: view, goal: objective.goal, maxDepth: controls.get('retrieval.max-depth'), maxPatterns, maxExpansions: controls.get('retrieval.max-expansions') });
                    if (!Array.isArray(frontiers) || frontiers.length > maxPatterns)
                        throw new TypeError('Knowledge strategy returned invalid or excessive retrieval patterns');
                    const candidate = frontiers.find(item => !retrievalSeen.has(stableKey(item.pattern)));
                    if (candidate && coverage.pages < controls.get('retrieval.max-pages') && hydratedFacts < controls.get('retrieval.max-facts')) {
                        if (!await retrieve(candidate.pattern))
                            return finish();
                        iteration++;
                        continue;
                    }
                    if (candidate && objective.reason === 'retrieve_query') {
                        status = 'budget';
                        detail = 'Mandatory source coverage exceeds the remaining retrieval budget';
                        return finish();
                    }
                }
            }
            if (step >= bounds.maxSteps && !replay) {
                status = 'budget';
                detail = 'Invocation budget exhausted';
                return finish();
            }
            let operation = executionId + '_operation_' + (step + 1);
            let contractPlan;
            if (replay) {
                call = replay;
                operation = call.operation;
                purpose = call.purpose ?? 'task';
                replay = null;
                replaying = true;
                assessment = { iteration, beliefRevision: state.revision, status: 'replaying', objective: { ready: false, reason: 'resume_call', trace: [] } };
                assessments.push(assessment);
                plan = single(call.tool, call.args, purpose, null);
                if (!plan) {
                    status = 'needs_observation';
                    detail = 'Interrupted call no longer has confirmed preconditions';
                    return finish();
                }
            }
            else if (recovery) {
                if (controls.get('execution.on-uncertain') === 'stop') {
                    status = 'needs_observation';
                    detail = 'The request stops on uncertain effects';
                    return finish();
                }
                assessment = { iteration, beliefRevision: state.revision, status: 'reconciling', objective: { ready: false, reason: 'reconcile', trace: [] } };
                assessments.push(assessment);
                const tool = catalog.toolById.get(recovery.tool.reconcile.tool), args = {};
                for (const parameter of tool.params)
                    if (parameter.default !== undefined)
                        args[parameter.name] = parameter.default;
                args[recovery.tool.reconcile.port] = recovery.operation;
                const needs = actualNeeds(tool, args, view);
                if (!needs) {
                    status = 'needs_observation';
                    detail = 'Reconciliation has unconfirmed preconditions';
                    return finish();
                }
                call = { tool, args, operation, ...needs, recoveryOf: recovery.operation };
                plan = single(tool, args, 'task', null);
            }
            else {
                const excluded = new Set(exhaustedRetries);
                for (const [key, attempt] of attempts)
                    if (attempt.signatures.has(actionFingerprint(attempt.tool, attempt.args, view, catalog)))
                        excluded.add(key);
                for (const [key, ids] of rememberedPure)
                    if (ids.every(id => view.eligible(state.getRecord(id))))
                        excluded.add(key);
                if (!objective.query && conflictingGoals(objective.goals ?? [objective.goal], catalog)) {
                    status = 'inconsistent_goal';
                    detail = 'The goal requests incompatible values for one state identity';
                    return finish();
                }
                const planningMode = controls.get('planning.mode'), useGlobal = !objective.query && (planningMode === 'global' || planningMode === 'auto' && objective.goals?.length > 1 && supportsGlobalGoals(catalog, objective.goals));
                if (objective.search) {
                    plan = single(objective.search.tool, objective.search.args, 'query', objective.goal);
                    if (!plan) {
                        const need = missingNeed(objective.search.tool, objective.search.args);
                        plan = need ? planNext({ catalog, state: view, goal: need, disabled, excluded, purpose: 'query', limits: bounds.planner, planIntuition, shouldStop: timeExpired }) : null;
                    }
                }
                else if (useGlobal) {
                    plan = planGlobal({ catalog, state: view, goals: objective.goals, disabled, excluded, purpose, limits: bounds.global, shouldStop: timeExpired });
                    if (['blocked', 'not_applicable'].includes(plan.status)) {
                        const frontier = (objective.missing ?? [objective.goal]).map(goal => planNext({ catalog, state: view, goal, disabled, excluded, purpose, limits: bounds.planner, planIntuition, shouldStop: timeExpired })).filter(candidate => candidate.status === 'planned' && candidate.first.tool.kind !== 'write').sort((a, b) => a.cost - b.cost);
                        if (frontier.length)
                            plan = frontier[0];
                        else if (plan.status === 'not_applicable' || globalModelCoverage(catalog, objective.goals).missing.length) {
                            plan = { ...plan, status: 'needs_model', detail: 'The conjunction needs complete transition models for its mutating tools' };
                        }
                    }
                }
                else {
                    plan = planNext({ catalog, state: view, goal: objective.goal, disabled, excluded, purpose, limits: bounds.planner, planIntuition,
                        branchHint, captureContractProof, shareGroundedFacts: controls.get('planning.grounded-fact-sharing'), shouldStop: timeExpired });
                    if (captureContractProof) contractPlan = plan;
                }
                assessment.search = plan ? Object.fromEntries(['status', 'complete', 'expansions', 'solutions', 'candidates', 'sharedGroundedFacts', 'branchHint', 'failure'].filter(key => plan[key] !== undefined).map(key => [key, plan[key]])) : null;
                if (plan?.status === 'blocked' && !useGlobal && !objective.search && catalog.investigations.length) {
                    const investigation = planInvestigation({ catalog, state: view, goal: objective.goal, blocked: plan,
                        disabled, excluded, limits: bounds.planner, planIntuition, shouldStop: timeExpired,
                        allowUnimplementedEvidence: controls.get('interpretation.mode') !== 'strict',
                        remainingCost: bounds.maxCost === null ? Infinity : bounds.maxCost - spentCost,
                        frontierLimits: { maxDepth: controls.get('retrieval.max-depth'), maxPatterns: controls.get('retrieval.max-patterns'),
                            maxExpansions: controls.get('retrieval.max-expansions') } });
                    if (investigation) {
                        assessment.investigation = investigation.discovery;
                        plan = investigation.plan;
                        purpose = 'query';
                    }
                }
                if (plan?.status === 'blocked' && !useGlobal && !objective.search &&
                    controls.get('planning.partial-frontier') === 'required') {
                    const partial = planPartialFrontier({ catalog, state: view, goal: objective.goal, blocked: plan,
                        purpose, disabled, excluded, limits: bounds.planner, planIntuition,
                        shouldStop: () => timeExpired() || signal?.aborted,
                        remainingCost: bounds.maxCost === null ? Infinity : bounds.maxCost - spentCost,
                        frontierLimits: { maxDepth: controls.get('retrieval.max-depth'), maxPatterns: controls.get('retrieval.max-patterns'),
                            maxExpansions: controls.get('retrieval.max-expansions') } });
                    if (partial) {
                        assessment.partialFrontier = partial.discovery;
                        plan = partial.plan;
                        purpose = 'query';
                    }
                }
                if (planningStarted !== undefined) planningElapsedMs = Math.max(0, monotonicClock() - planningStarted);
                if (!plan || plan.status !== 'planned') {
                    status = plan?.status ?? 'blocked';
                    detail = plan?.detail ?? (status === 'budget' ? 'Planning search exhausted its budget' : 'No eligible continuation under current observations');
                    return finish();
                }
                const selected = plan.first;
                if (selected.tool.search) {
                    if (coverage.pages >= controls.get('retrieval.max-pages') || hydratedFacts >= controls.get('retrieval.max-facts')) {
                        status = 'budget';
                        detail = 'Source retrieval budget exhausted';
                        return finish();
                    }
                    if (selected.tool.search.pageSize)
                        selected.args[selected.tool.search.pageSize] = Math.min(controls.get('retrieval.page-size'), controls.get('retrieval.max-facts') - hydratedFacts);
                }
                const needs = actualNeeds(selected.tool, selected.args, view);
                if (!needs) {
                    status = 'needs_observation';
                    detail = 'A selected precondition expired or changed before invocation';
                    return finish();
                }
                call = { tool: selected.tool, args: selected.args, operation, bindings: needs.bindings, ...(plan === contractPlan && { contractNeeds: needs.support }), support: [...new Set([...needs.support, ...objective.support])] };
            }
            assessment.proof = plan.proof ?? null;
            if (plan.intuition) assessment.intuition = plan.intuition;
            assessment.selectedCall = plan.first.id;
            const policy = assessTool(call.tool, call.args, view, catalog, recovery ? 'task' : purpose);
            if (!policy.allowed) {
                status = 'blocked';
                detail = 'The selected tool is forbidden by an execution policy';
                failure = { kind: 'forbidden_tool', stage: 'execution', provider: call.tool.id, policies: policy.reasons, detail };
                return finish();
            }
            const maxCost = bounds.maxCost;
            if (timeExpired()) { status = 'budget'; detail = 'Cooperative execution time slice exhausted before the next invocation'; return finish(); }
            if (maxCost !== null && spentCost + policy.cost > maxCost) {
                status = 'budget';
                detail = 'Invocation cost budget exhausted';
                return finish();
            }
            if (replaying && (replayCounts.get(operation) ?? 0) >= controls.get('execution.max-replays')) {
                status = 'budget';
                detail = 'Interrupted operation replay budget exhausted';
                return finish();
            }
            for (const outcome of call.tool.outcomes.values())
                for (const pattern of outcome.invalidate)
                    if (!isGround(subst(pattern, call.bindings))) {
                        status = 'invalid_plan';
                        detail = 'Invalidation is not grounded before invoking ' + call.tool.name;
                        return finish();
                    }
            const text = compiledText(plan, executionId, iteration, state.revision, recovery ? 'reconcile' : replaying ? 'resume_call' : objective.reason, operation);
            const executableCall = decodeSelectedCall(text, catalog);
            call = { ...call, ...executableCall, purpose: call.purpose ?? purpose };
            plans.push({ iteration, text, selected: call.tool.name, goal: objective?.goal ?? null, proof: plan.proof ?? null,
                ...(plan.intuition && {intuition:plan.intuition}) });
            await event('planned', { operation, tool: call.tool.name, beliefRevision: state.revision, detail: recovery ? 'reconciliation' : plan.mode === 'global' ? 'global_conjunction' : 'observation_frontier' },
                emitDebug && { planSop: text, search: assessment.search, elapsedMs: planningElapsedMs });
            const invocation = { ...executableCall, args: Object.fromEntries(Object.entries(executableCall.args).map(([name, value]) => [name, unboxData(value)])) };
            // The durable intent precedes dispatch. If callbacks or persistence
            // consume the slice, roll back only this unsent reservation. A
            // previously uncertain operation must remain pending for resume.
            const reservation = { pending, step, spentCost, calls: calls.length, replayCount: replayCounts.get(operation) };
            if (!replaying) {
                calls.push({ operation, tool: call.tool.name, handler: call.tool.handler, args: structuredClone(invocation.args), argv: [...call.argv], iteration, recoveryOf: call.recoveryOf ?? null });
                step++;
            }
            else
                replayCounts.set(operation, (replayCounts.get(operation) ?? 0) + 1);
            spentCost += policy.cost;
            pending = call;
            await checkpoint();
            await event(replaying ? 'replayed' : 'invoked', { operation, tool: call.tool.name });
            if (timeExpired()) {
                pending = reservation.pending;
                step = reservation.step;
                spentCost = reservation.spentCost;
                calls.length = reservation.calls;
                if (reservation.replayCount === undefined) replayCounts.delete(operation);
                else replayCounts.set(operation, reservation.replayCount);
                status = 'budget';
                detail = 'Cooperative execution time slice exhausted before adapter dispatch; the unsent reservation was released';
                await event('invocation_deferred', { operation, tool: call.tool.name, detail });
                return finish();
            }
            let source;
            try {
                source = await withDeadline(adapterSignal => invoke({ ...invocation, signal: adapterSignal }), { timeoutMs: Math.max(1, Math.min(bounds.callTimeoutMs, Math.ceil(remainingTime()))), signal, label: call.tool.name });
            }
            catch (error) {
                if (error.code === 'operation_timeout' || error.code === 'execution_cancelled') {
                    if (call.tool.kind !== 'write')
                        pending = null;
                    status = call.tool.kind === 'write' || recovery ? 'needs_observation' : error.status;
                    detail = error.message + (status === 'needs_observation' ? '; external effect remains unconfirmed; resume only with exclusive ownership and reconciliation' : '');
                    await event('invocation_stopped', { operation, tool: call.tool.name, detail });
                    return finish();
                }
                await event('transport_error', { operation, tool: call.tool.name, detail: error.message });
                if (!recovery && call.tool.kind === 'write' && call.tool.reconcile) {
                    recovery = call;
                    pending = null;
                    iteration++;
                    await checkpoint();
                    continue;
                }
                if (call.tool.kind !== 'write')
                    pending = null;
                status = call.tool.kind === 'write' || recovery ? 'needs_observation' : 'tool_error';
                detail = error.message;
                return finish();
            }
            const reportedObservation = { operation, tool: call.tool.name, text: source };
            observations.push(reportedObservation);
            if (call.tool.kind !== 'write')
                pending = null;
            let checked, page;
            try {
                checked = observationChecked(source, call, catalog, { captureWitness: captureContractProof && Boolean(call.contractNeeds) });
                page = validateCoverage(checked.observation, call, { now: clock() });
            }
            catch (error) {
                status = 'invalid_observation';
                detail = error.message;
                await event('rejected', { operation, tool: call.tool.name, detail });
                return finish();
            }
            const { observation, outcome } = checked;
            let invalidate = checked.invalidate, support = call.support, originalRecovery = recovery;
            if (recovery) {
                const original = outcome.action === 'continue' ? confirmedOriginalOutcome(observation.facts, recovery, call, catalog) : null;
                if (!original) {
                    status = 'needs_observation';
                    detail = 'Reconciliation did not confirm the original operation and result';
                    await event('unresolved', { operation, tool: call.tool.name, outcome: observation.outcome });
                    return finish();
                }
                invalidate = [...invalidate, ...original.invalidate];
                support = [...new Set([...support, ...original.support])];
            }
            let nextCoverage = coverage, accepted = null;
            if (page) {
                if (hydratedFacts + page.count > controls.get('retrieval.max-facts')) {
                    status = 'budget';
                    detail = 'Source result exceeds the remaining fact budget';
                    return finish();
                }
                nextCoverage = createCoverageLedger({ snapshot: coverage.exportSnapshot() });
                accepted = nextCoverage.accept(page, observation.facts, state);
                invalidate = [...invalidate, ...accepted.invalidate];
            }
            const observedFacts = accepted?.restart ? [] : observation.facts;
            const metadataByFact = new Map(observedFacts.map(fact => [stableKey(fact), { source: page && matchRecord(page.scope, fact, new Map()) ? page.source : call.tool.name, observedAt: page && matchRecord(page.scope, fact, new Map()) ? accepted.observedAt : clock() }]));
            let update;
            try {
                update = state.integrate(observedFacts, { support, invalidate, metadataByFact });
            }
            catch (error) {
                status = 'invalid_observation';
                detail = error.message;
                await event('rejected', { operation, tool: call.tool.name, detail });
                return finish();
            }
            nextCoverage.invalidateAffected(update, state, page && !accepted.restart ? { except: { source: page.source, scope: page.scope } } : {});
            coverage = nextCoverage;
            if (page)
                hydratedFacts += page.count;
            pending = null;
            if (originalRecovery) {
                recovery = null;
                await event('reconciled', { operation, tool: call.tool.name, detail: originalRecovery.operation });
            }
            else if (outcome.applied === 'unknown' || outcome.action === 'reconcile') {
                if (call.tool.reconcile)
                    recovery = call;
                else
                    pending = call;
            }
            recordUpdate(update);
            if (checked.witness && !originalRecovery && !accepted?.restart)
                reportedObservation.contractObservation = { outcome: observation.outcome, needs: call.contractNeeds, witness: checked.witness };
            await event('observed', { operation, tool: call.tool.name, outcome: observation.outcome, added: update.added.length, removed: update.removed.length, beliefRevision: state.revision },
                emitDebug && { observationSop: source });
            if (accepted?.restart)
                await event('coverage_restart', { operation, tool: call.tool.name, detail: 'Source changed snapshot; enumeration restarts from its initial cursor' });
            const model = catalog.transitions.get(call.tool.id);
            if (model && model.outcome === observation.outcome) {
                const predicted = model.add.map(pattern => subst(pattern, call.bindings));
                if (predicted.some(pattern => !observation.facts.some(fact => matchRecord(pattern, fact, new Map())))) {
                    disabledModels.add(call.tool.id);
                    catalog.transitions.delete(call.tool.id);
                    await event('model_deviation', { operation, tool: call.tool.name, detail: 'Actual observation differs from the declared transition; model disabled for this execution' });
                }
            }
            if (!await infer())
                return finish();
            const signature = actionFingerprint(call.tool, call.args, view, catalog), key = actionKey(call.tool, call.args), retryCount = retryCounts.get(key) ?? 0;
            if (call.tool.kind === 'pure' && outcome.action === 'continue')
                rememberedPure.set(key, observation.facts.map(fact => view.findExact(fact)?.id).filter(Boolean));
            const retry = outcome.action === 'retry' && retryCount < call.tool.retries;
            if (retry) {
                retryCounts.set(key, retryCount + 1);
                await event('retry_allowed', { operation, tool: call.tool.name });
            }
            else {
                if (outcome.action === 'retry')
                    exhaustedRetries.add(key);
                const attempt = attempts.get(key) ?? { tool: call.tool, args: call.args, signatures: new Set() };
                attempt.signatures.add(signature);
                attempts.set(key, attempt);
            }
            if (outcome.action === 'disable') {
                disabled.add(call.tool.id);
                await event('disabled', { operation, tool: call.tool.name });
            }
            if (outcome.action === 'stop') {
                status = 'tool_stopped';
                detail = call.tool.name + ': ' + observation.outcome;
                return finish();
            }
            if (outcome.action === 'reconcile') {
                if (!call.tool.reconcile) {
                    status = 'needs_observation';
                    detail = 'No declared reconciliation tool';
                    return finish();
                }
                recovery = call;
            }
            iteration++;
            await checkpoint();
            if (controls.get('execution.yield-after') !== null && step - stepsAtEntry >= controls.get('execution.yield-after')) {
                status = 'paused';
                detail = 'Requested invocation slice completed';
                return finish();
            }
        }
        catch (error) {
            status = error.status ?? (error.code === 'stale_cursor' ? 'needs_observation' : 'invalid_input');
            detail = error.message;
            failure = error.goalIssue ?? null;
            if (error.goalTrace)
                assessments.push({ iteration, beliefRevision: state.revision, status, failure, objective: { ready: false, trace: error.goalTrace } });
            return finish();
        }
    }
}
