function requireValue(value, message) {
    if (!value) throw new Error(message);
}

export async function runBundleSmoke({ runtime, tools, knowledge, read, openStore }) {
    const { createThinkingSession, loadIntuitionZip } = runtime;
    const { loadToolZip, createSkillGrounder, createDialogueGrounder, createArithmeticGrounder,
        conversationToolDefinitions: definitions, createClaimMemory, createClaimGrounder, cognitiveRequest,
        loadSkillSelectionZip, createSkillSuggester, interpretInputAnswer, renderInputClarification } = tools;
    const [compiled, pack, model, factualPack, selection] = await Promise.all([
        read('conversation-tools.zip').then(loadToolZip),
        read('conversation-knowledge.zip').then(knowledge.loadKnowledgeZip),
        read('intuition-relevance-v3.zip').then(loadIntuitionZip),
        read('factual-knowledge.zip').then(knowledge.loadKnowledgeZip),
        read('skill-selection.zip').then(loadSkillSelectionZip),
    ]);
    requireValue(createArithmeticGrounder({ grammarText: compiled.arithmeticText }), 'Missing arithmetic constructor');
    const store = await openStore(pack.catalog, 'capabilities');
    let factualStore;
    try {
        factualStore = await openStore(factualPack.catalog, 'factual');
        await knowledge.importKnowledgeZip(factualPack, { store: factualStore });
        const preview = await knowledge.previewKnowledgeZip(pack, { store });
        const imported = await knowledge.importKnowledgeZip(pack, { store, expectedDigest: preview.digest, expectedSnapshot: preview.snapshot });
        requireValue(imported.imported === definitions.length, 'Capability package and executable definitions differ');
        const ground = createSkillGrounder({ definitions, catalogText: compiled.skillsText });
        const dialogue = createDialogueGrounder({ ground });
        requireValue(!selection.enabled && createSkillSuggester({ model: selection, ground }).suggest(
            '@g semantic-goal.task concept="remove" agent=assistant theme="task"').status === 'unmatched',
        'The failed skill-ranker candidate must remain off');
        const claimMemory = createClaimMemory();
        const groundClaim = createClaimGrounder({ memory: claimMemory });
        const session = createThinkingSession({
            definitions, compiled, intuitionModel: model, context: { factualStore, claimMemory }, runOptions: { knowledgeStore: store },
            historySource: () => [{ order: 1, status: 'unmatched', text: 'A request with unavailable semantics' }],
        });
        const plan = dialogue.ground('@g1 semantic-goal.query concept="list" agent=assistant theme=$q1\n' +
            '@q1 semantic-goal.query concept="tool" property="search" quantity=several\n');
        requireValue(plan.requestText, 'List tools did not ground');
        const listing = await session.submitText(plan.requestText);
        requireValue(listing.status === 'solved' && listing.observation?.value?.records?.length >= 1 &&
            listing.observation.value.records.every(row => row.family === 'search' && row.source === 'goal-to-tool'),
        'SQLite-backed capability listing returned incorrect evidence');
        const summaryPlan = ground('@g semantic-goal.task concept="summarize" agent=assistant theme="history"');
        const summary = await session.submitText(summaryPlan.requestText);
        requireValue(summary.observation?.value?.statusCounts?.unmatched === 1, 'Host-visible history lost an abstention');

        const average = await session.submitText(ground('@g semantic-goal.task concept="compute" agent=assistant theme="average"').requestText);
        const clarification = { catalog: session.registered.catalog };
        requireValue(average.status === 'needs_input' && renderInputClarification(average.question, clarification).includes('numbers'),
            'The statistics request did not ask for typed values');
        const answer = interpretInputAnswer('3, 8 and 10', average.question, clarification);
        const resolved = answer.ok ? await session.submitText(answer.sop) : null;
        requireValue(resolved?.observation?.value?.mean === 7, 'The typed numeric answer was not executed');

        const factQuery = '@g semantic-goal.query concept="number" property="atomic" possessor="Tungsten"';
        const fact = await session.submitText(cognitiveRequest('knowledge.lookup-fact', { sop: factQuery }));
        requireValue(fact.status === 'solved' && fact.observation?.value?.values?.[0]?.value === '74',
            'Factual tool could not read sourced tungsten data');
        const statement = '@f semantic-goal.info concept="live" tense=present agent=user location="Paris"';
        const remember = groundClaim(statement, { text: 'I live in Paris.' });
        const recorded = await session.submitText(remember.requestText);
        requireValue(recorded.status === 'solved', 'The session did not retain a scoped user claim');
        const ask = groundClaim('@q semantic-goal.query concept="live" tense=present agent=user location=asked');
        const recalled = await session.submitText(ask.requestText);
        requireValue(recalled.observation?.value?.values?.[0] === 'Paris' &&
            recalled.observation?.evidence?.[0]?.source === 'user', 'The session did not ground the answer in the user claim');

        const ranked = await session.submitText(cognitiveRequest('intuition-relevance', {
            goal: { concept: 'route', start: 'a', target: 'c', maxCost: 3 },
            candidates: [
                { id: 'first', concept: 'edge', roles: { from: 'a', to: 'b', cost: 1 } },
                { id: 'second', concept: 'edge', roles: { from: 'b', to: 'c', cost: 2 } },
                { id: 'decoy', concept: 'edge', roles: { from: 'a', to: 'c', cost: 9 } },
            ],
            limit: 2,
        }));
        requireValue(ranked.observation?.value?.modelId === 'intuition-relevance-v3' &&
            ranked.observation.value.ranked.every(row => row.candidate.id !== 'decoy'),
        'ZIP model did not rank the viable path premises');
        const { loadGraphZip, rankGraphCandidates } = await import('../dist/intuition-graph.mjs');
        const graphModel = await loadGraphZip(await read('intuition-graph.zip'));
        const graphSession = createThinkingSession({
            intuitionModel: model,
            intuitionRanker: input => rankGraphCandidates({ ...input, model: graphModel }),
        });
        const proposed = await graphSession.submitText(cognitiveRequest('intuition-relevance', {
            goal: { concept: 'route', start: 'a', target: 'c', maxCost: 3 },
            candidates: [
                { id: 'first', concept: 'edge', roles: { from: 'a', to: 'b', cost: 1 } },
                { id: 'second', concept: 'edge', roles: { from: 'b', to: 'c', cost: 2 } },
                { id: 'decoy', concept: 'edge', roles: { from: 'a', to: 'c', cost: 9 } },
                { id: 'unrelated', concept: 'edge', roles: { from: 'x', to: 'y', cost: 5 } },
            ],
            limit: 2,
        }));
        const proposal = proposed.observation;
        requireValue(proposed.status === 'solved' && proposal?.tool === 'intuition-relevance' &&
            proposal.epistemic === 'candidate' && proposal.value.retrievalComplete === false &&
            proposal.value.modelId === graphModel.id && proposal.value.examined === 4 &&
            proposal.value.ranked.map(row => row.candidate.id).sort().join(',') === 'first,second',
        'The graph ZIP did not return the viable path premises as candidates');
        const edges = proposal.value.ranked.map(({ candidate: { roles: { from, to, cost } } }) => ({
            from, to, weight: cost,
        }));
        const graph = { nodes: ['a', 'b', 'c'], edges };
        const checked = await graphSession.submitText(cognitiveRequest('graph.path.verify', { graph, path: ['a', 'b', 'c'] }));
        const rejected = await graphSession.submitText(cognitiveRequest('graph.path.verify', { graph, path: ['a', 'c'] }));
        requireValue(checked.observation?.value?.verified === true && checked.observation.value.cost === 3 &&
            rejected.observation?.value?.verified === false,
        'The symbolic verifier did not distinguish a supported route from an unsupported edge');
        return { capabilities: imported.imported, historyTurns: summary.observation.value.turns, model: model.id,
            graphModel: graphModel.id, factualRows: factualPack.entries.length, recalled: recalled.observation.value.values[0] };
    } finally {
        if (factualStore) await factualStore.close();
        await store.close();
    }
}
