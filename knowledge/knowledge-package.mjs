/** Portable, deterministic authoring pipeline. Packages contain data and contracts, never executable adapters. */
import { parseSop, serializeCircuit, validateWires } from '../lib/sop.mjs';
import { loadCatalog, normalizeFact, validateFact, matchesDatatype } from '../lib/contracts.mjs';
import { parseNativeFacts } from '../lib/native-facts.mjs';
import { isVar, isRef, isGround, stableKey } from '../lib/terms.mjs';

const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const packageSchemas = {
    'knowledge.package': shape({ name: 'string', version: 'string', catalog: 'string', policy: 'string', description: 'string?' }),
    'knowledge.source': shape({ name: 'string', uri: 'string', license: 'string' }),
    'knowledge.dataset': shape({ source: 'ref', path: 'string', format: 'string', mapping: 'ref?', observedAt: 'number?', delimiter: 'string?' }),
    'knowledge.mapping': shape({ concept: 'string' }),
    'knowledge.field': shape({ mapping: 'ref', column: 'string', role: 'string', datatype: 'string', trim: 'boolean?' }),
    'knowledge.constant': shape({ mapping: 'ref', role: 'string', value: 'term' }),
    'knowledge.value': shape({ mapping: 'ref', role: 'string', from: 'string', to: 'term' }),
    'knowledge.check': shape({ name: 'string', pattern: 'ref', min: 'number', max: 'number?' }),
    'kb.pattern': { open: true, fields: { concept: { type: 'string', required: true }, polarity: { type: 'term', required: false } } },
};
export const knowledgeReportSchemas = {
    'knowledge.report': shape({ command: 'string', status: 'string', name: 'string?', version: 'string?', facts: 'number?', datasets: 'number?', warnings: 'number?', snapshot: 'string?', previousSnapshot: 'string?', generation: 'number?', imported: 'number?', policy: 'string?', digest: 'string?', error: 'string?', detail: 'string?' }),
    'knowledge.count': shape({ report: 'ref', kind: 'string', count: 'number' }),
    'knowledge.decision': shape({ report: 'ref', index: 'number', identity: 'string', kind: 'string', reason: 'string' }),
    'knowledge.notice': shape({ report: 'ref', code: 'string', message: 'string' }),
    'knowledge.check-result': shape({ report: 'ref', name: 'string', status: 'string', min: 'number', max: 'number?', count: 'number', complete: 'boolean', examined: 'number', pages: 'number', snapshot: 'string?', detail: 'string?' }),
};
export const defaultKnowledgeLimits = Object.freeze({ maxFacts: 10000, maxBytes: 16 * 1024 * 1024, maxDatasets: 100, maxChecks: 100, maxColumns: 1000 });
const scalarTypes = new Set(['string', 'integer', 'number', 'boolean']);
const scalar = value => ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);
const fail = message => { throw new TypeError(message); };
const text = (value, label) => { if (typeof value !== 'string' || !value.trim()) fail(label + ' must be a nonempty string'); return value; };
const primitive = (value, label) => { if (!scalar(value)) fail(label + ' must be one literal scalar'); return value; };
const wireFields = row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id' && key !== 'type'));
const ref = name => ({ $ref: name });

export function knowledgeLimits(overrides = {}) {
    const result = { ...defaultKnowledgeLimits };
    for (const [name, value] of Object.entries(overrides)) {
        if (!Object.hasOwn(result, name) || !Number.isSafeInteger(value) || value < 1) fail('Invalid knowledge limit ' + name);
        result[name] = value;
    }
    return result;
}
export function packageRelativePath(value) {
    text(value, 'Package path');
    if (value.includes('\\') || value.includes('\0') || value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) fail('Package paths must be confined relative paths: ' + value);
    return value;
}

/** Compile only the bounded authoring profile; RDF/OWL/NL interpretation belongs to source preparation. */
export function parseKnowledgePackage(source, { catalog, limits: overrides } = {}) {
    const limits = knowledgeLimits(overrides);
    if (typeof source !== 'string' || new TextEncoder().encode(source).length > limits.maxBytes) fail('Knowledge manifest byte budget exceeded');
    const wires = parseSop(source).wires;
    const errors = validateWires(wires, packageSchemas, { allowVariables: true });
    for (const row of wires) for (const [key, value] of Object.entries(row)) {
        if (Array.isArray(value)) errors.push('@' + row.id.$ref + ': repeated ' + key);
        if (isVar(value) && row.type !== 'kb.pattern') errors.push('@' + row.id.$ref + ': variable in authoring metadata');
    }
    if (errors.length) fail(errors.join('; '));
    const packages = wires.filter(row => row.type === 'knowledge.package');
    if (packages.length !== 1) fail('A package must declare exactly one knowledge.package');
    const root = packages[0];
    for (const name of ['name', 'version']) text(root[name], 'Package ' + name);
    packageRelativePath(root.catalog);
    if (!['reject-conflict', 'same-source-newer'].includes(root.policy)) fail('Unsupported import policy ' + root.policy);
    const byId = new Map(wires.map(row => [row.id.$ref, row]));
    function target(reference, type) {
        const found = byId.get(reference?.$ref);
        if (found?.type !== type) fail('Reference must identify ' + type);
        return found;
    }
    const sources = new Map(), sourceNames = new Set();
    for (const row of wires.filter(row => row.type === 'knowledge.source')) {
        for (const name of ['name', 'uri', 'license']) text(row[name], 'Source ' + name);
        if (sourceNames.has(row.name)) fail('Duplicate source name ' + row.name);
        sourceNames.add(row.name); sources.set(row.id.$ref, row);
    }
    const mappings = new Map();
    for (const row of wires.filter(row => row.type === 'knowledge.mapping')) {
        text(row.concept, 'Mapping concept');
        if (catalog && !catalog.facts.has(row.concept)) fail('Mapping uses undeclared concept ' + row.concept);
        mappings.set(row.id.$ref, { ...row, fields: [], constants: [], values: new Map() });
    }
    const ownRoles = new Map([...mappings.keys()].map(key => [key, new Set()]));
    for (const row of wires.filter(row => ['knowledge.field', 'knowledge.constant'].includes(row.type))) {
        const owner = target(row.mapping, 'knowledge.mapping'), mapping = mappings.get(owner.id.$ref);
        text(row.role, 'Mapped role');
        if (['concept', 'id', 'type', '__proto__', 'constructor', 'prototype'].includes(row.role)) fail('Invalid mapped role ' + row.role);
        if (ownRoles.get(owner.id.$ref).has(row.role)) fail('Duplicate mapped role ' + row.role);
        ownRoles.get(owner.id.$ref).add(row.role);
        if (catalog && row.role !== 'polarity' && !catalog.facts.get(owner.concept).slots[row.role]) fail('Mapping uses undeclared role ' + row.role);
        if (row.type === 'knowledge.field') {
            text(row.column, 'CSV column');
            if (!scalarTypes.has(row.datatype)) fail('Unsupported CSV datatype ' + row.datatype);
            mapping.fields.push(row);
        } else {
            primitive(row.value, 'Mapping constant');
            mapping.constants.push(row);
        }
    }
    for (const row of wires.filter(row => row.type === 'knowledge.value')) {
        const owner = target(row.mapping, 'knowledge.mapping'), mapping = mappings.get(owner.id.$ref);
        const field = mapping.fields.find(field => field.role === row.role);
        if (!field) fail('Value mapping must refer to a mapped field ' + row.role);
        primitive(row.to, 'Canonical mapped value');
        if (!matchesDatatype(row.to, field.datatype)) fail('Mapped value has incompatible datatype for ' + row.role);
        if (!mapping.values.has(row.role)) mapping.values.set(row.role, new Map());
        const values = mapping.values.get(row.role);
        if (values.has(row.from)) fail('Duplicate source value mapping for ' + row.role);
        values.set(row.from, row.to);
    }
    if (catalog) for (const mapping of mappings.values()) {
        const candidate = { concept: mapping.concept };
        for (const field of mapping.fields) candidate[field.role] = { $var: field.role };
        for (const constant of mapping.constants) candidate[constant.role] = constant.value;
        validateFact(candidate, catalog, { variablesAllowed: true });
    }
    const datasets = [], paths = new Set();
    for (const row of wires.filter(row => row.type === 'knowledge.dataset')) {
        const source = target(row.source, 'knowledge.source');
        packageRelativePath(row.path);
        if (paths.has(row.path) || row.path === root.catalog) fail('Repeated or reserved dataset path ' + row.path);
        paths.add(row.path);
        if (!['sop', 'csv'].includes(row.format)) fail('Unsupported dataset format ' + row.format);
        if (row.observedAt !== undefined && (!Number.isFinite(row.observedAt) || row.observedAt < 0)) fail('Invalid dataset observation time');
        if (row.format === 'csv') {
            const mapping = mappings.get(target(row.mapping, 'knowledge.mapping').id.$ref);
            const delimiter = row.delimiter ?? ',';
            if (delimiter.length !== 1 || ['"', '\r', '\n'].includes(delimiter)) fail('CSV delimiter must be one non-quote, non-newline character');
            if (!mapping.fields.length && !mapping.constants.length) fail('CSV mapping cannot be empty');
            datasets.push({ ...row, source, mapping, delimiter });
        } else {
            if (row.mapping !== undefined || row.delimiter !== undefined) fail('SOP datasets cannot declare CSV mapping/delimiter');
            datasets.push({ ...row, source });
        }
    }
    if (!datasets.length || datasets.length > limits.maxDatasets) fail('Dataset count must be between 1 and ' + limits.maxDatasets);
    const checks = [], usedPatterns = new Set(), checkNames = new Set();
    for (const row of wires.filter(row => row.type === 'knowledge.check')) {
        text(row.name, 'Check name');
        if (checkNames.has(row.name)) fail('Duplicate check name ' + row.name);
        checkNames.add(row.name);
        if (!Number.isSafeInteger(row.min) || row.min < 0 || row.max !== undefined && (!Number.isSafeInteger(row.max) || row.max < row.min)) fail('Invalid check count bounds');
        const patternRow = target(row.pattern, 'kb.pattern'), pattern = normalizeFact(wireFields(patternRow));
        if (Object.values(pattern).some(isRef)) fail('Check patterns use variables or scalars, not references');
        if (catalog) validateFact(pattern, catalog, { partial: true, variablesAllowed: true });
        checks.push({ ...row, pattern }); usedPatterns.add(patternRow.id.$ref);
    }
    if (!checks.length || checks.length > limits.maxChecks) fail('Package needs 1..' + limits.maxChecks + ' knowledge.check declarations');
    for (const row of wires.filter(row => row.type === 'kb.pattern')) if (!usedPatterns.has(row.id.$ref)) fail('Unreferenced check pattern ' + row.id.$ref);
    return { ...root, sources, mappings, datasets, checks, wires, limits };
}

/** RFC-style CSV quoting; no implicit trimming or locale numeric conversion. */
export function parseCsv(source, { delimiter = ',', maxRows = 10000, maxColumns = 1000 } = {}) {
    if (typeof source !== 'string') fail('CSV source must be text');
    if (delimiter.length !== 1 || ['"', '\r', '\n'].includes(delimiter)) fail('Invalid CSV delimiter');
    if (!Number.isSafeInteger(maxRows) || maxRows < 0 || !Number.isSafeInteger(maxColumns) || maxColumns < 1) fail('Invalid CSV limits');
    const input = source.replace(/^\uFEFF/, ''), rows = [];
    let row = [], field = '', quoted = false, closedQuote = false, fieldStarted = false, touched = false;
    function appendField() {
        row.push(field); field = ''; fieldStarted = false; closedQuote = false;
        if (row.length > maxColumns) fail('CSV column budget exceeded');
    }
    function appendRow() {
        appendField(); rows.push(row); row = []; touched = false;
        if (rows.length > maxRows + 1) fail('CSV row budget exceeded');
    }
    for (let i = 0; i < input.length; i++) {
        const c = input[i];
        if (quoted) {
            if (c === '"') {
                if (input[i + 1] === '"') { field += '"'; i++; }
                else { quoted = false; closedQuote = true; }
            } else field += c;
            touched = true; continue;
        }
        if (c === delimiter) { appendField(); touched = true; continue; }
        if (c === '\r' || c === '\n') {
            if (c === '\r' && input[i + 1] === '\n') i++;
            appendRow(); continue;
        }
        if (closedQuote) fail('Characters after a closed CSV quote');
        if (c === '"') {
            if (fieldStarted) fail('Unexpected quote in CSV field');
            quoted = true; fieldStarted = true; touched = true; continue;
        }
        field += c; fieldStarted = true; touched = true;
    }
    if (quoted) fail('Unclosed CSV quoted field');
    if (touched || fieldStarted || row.length) appendRow();
    if (!rows.length) fail('CSV requires a header row');
    const [header, ...values] = rows;
    if (header.some(value => !value) || new Set(header).size !== header.length) fail('CSV header names must be nonempty and unique');
    for (const [index, value] of values.entries()) if (value.length !== header.length) fail('CSV row ' + (index + 2) + ' has a different column count');
    return { header, rows: values };
}
function convertScalar(value, datatype) {
    if (datatype === 'string') return value;
    if (datatype === 'boolean') {
        if (value === 'true') return true;
        if (value === 'false') return false;
        fail('Boolean requires true or false, or an explicit knowledge.value mapping');
    }
    if (datatype === 'integer') {
        if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) fail('Integer requires a safe, complete decimal integer');
        return Number(value);
    }
    if (datatype === 'number') {
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(Number(value))) fail('Number requires a finite, complete decimal number');
        return Number(value);
    }
    fail('Unsupported scalar conversion');
}
export function convertKnowledgeDataset(dataset, source, { catalog, remainingFacts = 10000, maxColumns = 1000 } = {}) {
    const entries = [];
    const append = entry => {
        validateFact(entry.fact, catalog);
        if (!isGround(entry.fact)) fail('Imported facts must be ground');
        if (catalog.facts.get(entry.fact.concept).mode === 'derived') fail('Imported assertions cannot bypass a derived concept: ' + entry.fact.concept);
        entries.push(entry);
        if (entries.length > remainingFacts) fail('Knowledge package fact budget exceeded');
    };
    if (dataset.format === 'sop') {
        const parsed = parseNativeFacts(source, { catalog });
        const evidenceIds = new Set(parseSop(source).wires.filter(row => row.type === 'kb.evidence').map(row => row.fact.$ref));
        for (const entry of parsed.entries) {
            if (evidenceIds.has(entry.id) && entry.source !== dataset.source.name) fail('Fact evidence source disagrees with declared dataset source');
            append({ fact: entry.fact, source: dataset.source.name, observedAt: evidenceIds.has(entry.id) ? entry.observedAt : dataset.observedAt ?? null });
        }
    } else {
        const table = parseCsv(source, { delimiter: dataset.delimiter, maxRows: remainingFacts, maxColumns });
        const offsets = new Map(table.header.map((name, index) => [name, index])), mapping = dataset.mapping;
        for (const field of mapping.fields) if (!offsets.has(field.column)) fail('Missing CSV column ' + field.column);
        for (const [rowIndex, row] of table.rows.entries()) {
            const fact = { concept: mapping.concept };
            for (const item of mapping.constants) fact[item.role] = item.value;
            for (const field of mapping.fields) {
                let value = row[offsets.get(field.column)];
                if (field.trim) value = value.trim();
                const table = mapping.values.get(field.role);
                try {
                    if (table) {
                        if (!table.has(value)) fail('Unmapped source value ' + value + ' for ' + field.role);
                        fact[field.role] = table.get(value);
                    } else fact[field.role] = convertScalar(value, field.datatype);
                } catch (error) { fail(dataset.path + ': row ' + (rowIndex + 2) + ', ' + field.column + ': ' + error.message); }
            }
            append({ fact: normalizeFact(fact), source: dataset.source.name, observedAt: dataset.observedAt ?? null });
        }
    }
    return entries;
}

export function prepareKnowledgePackage({ manifestText, catalogText, datasets, limits: overrides } = {}) {
    const limits = knowledgeLimits(overrides), encoder = new TextEncoder();
    if (typeof manifestText !== 'string' || typeof catalogText !== 'string') fail('Manifest and catalog must be SOP text');
    let bytes = encoder.encode(manifestText).length + encoder.encode(catalogText).length;
    if (bytes > limits.maxBytes) fail('Knowledge package byte budget exceeded');
    const catalog = loadCatalog(catalogText);
    const manifest = parseKnowledgePackage(manifestText, { catalog, limits }), entries = [], notices = [];
    const datasetTexts = datasets instanceof Map ? datasets : new Map(Object.entries(datasets ?? {}));
    for (const dataset of manifest.datasets) {
        if (!datasetTexts.has(dataset.path)) fail('Missing dataset content ' + dataset.path);
        const source = datasetTexts.get(dataset.path);
        if (typeof source !== 'string') fail('Dataset source must be text');
        bytes += encoder.encode(source).length;
        if (bytes > limits.maxBytes) fail('Knowledge package byte budget exceeded');
        entries.push(...convertKnowledgeDataset(dataset, source, { catalog, remainingFacts: limits.maxFacts - entries.length, maxColumns: limits.maxColumns }));
    }
    if (bytes > limits.maxBytes) fail('Knowledge package byte budget exceeded');
    if (!entries.length) fail('Knowledge package must contain at least one assertion');
    const unknownTime = entries.filter(entry => entry.observedAt === null).length;
    if (unknownTime) notices.push({ code: 'unknown_observation_time', message: unknownTime + ' assertions have unknown observation time; recent-data requests may reject them.' });
    const consumers = new Set(manifest.checks.map(check => check.pattern.concept));
    const catalogRows = parseSop(catalogText).wires, byId = new Map(catalogRows.map(row => [row.id.$ref, row]));
    for (const row of catalogRows) {
        if (['tool.need', 'rule.when', 'goal.want'].includes(row.type)) {
            const pattern = byId.get(row.pattern.$ref);
            if (typeof pattern?.concept === 'string') consumers.add(pattern.concept);
        }
        if (row.type === 'query.binding') consumers.add(row.concept);
    }
    for (const concept of new Set(entries.map(entry => entry.fact.concept))) if (!consumers.has(concept)) notices.push({ code: 'no_declared_consumer', message: concept + ' has no rule premise, tool precondition, goal, binding or package check referring to it; usefulness is unproven.' });
    // Detect accidental intra-package identity disagreement before touching a store.
    const identities = new Map();
    for (const entry of entries) {
        const spec = catalog.facts.get(entry.fact.concept);
        const identity = spec.mode !== 'receipt' && spec.keys.length ? stableKey([entry.fact.concept, ...spec.keys.map(key => entry.fact[key])]) : stableKey(entry.fact);
        if (identities.has(identity) && stableKey(identities.get(identity)) !== stableKey(entry)) fail('Conflicting assertions or provenance for one identity inside package');
        identities.set(identity, entry);
    }
    return { manifest, catalog, catalogText, entries: [...identities.values()], bytes, notices, limits };
}

/** Reports are public SOP, including failures. The report describes a checked scope, not global semantic correctness. */
export function knowledgeReport(command, prepared, result = {}) {
    const manifest = prepared?.manifest;
    const root = { id: ref('report'), type: 'knowledge.report', command, status: result.status ?? (result.ok === false ? 'rejected' : 'ok') };
    if (manifest) Object.assign(root, { name: manifest.name, version: manifest.version, facts: prepared.entries.length, datasets: manifest.datasets.length, warnings: prepared.notices.length, policy: manifest.policy });
    for (const key of ['snapshot', 'previousSnapshot', 'generation', 'imported', 'digest', 'error', 'detail']) if (result[key] !== undefined) root[key] = result[key];
    const rows = [root];
    for (const [kind, count] of Object.entries(result.counts ?? {})) rows.push({ id: ref('count_' + rows.length), type: 'knowledge.count', report: ref('report'), kind, count });
    for (const decision of result.decisions ?? []) rows.push({ id: ref('decision_' + rows.length), type: 'knowledge.decision', report: ref('report'), index: decision.index, identity: decision.identity, kind: decision.kind, reason: decision.reason });
    for (const notice of prepared?.notices ?? []) rows.push({ id: ref('notice_' + rows.length), type: 'knowledge.notice', report: ref('report'), ...notice });
    for (const check of result.checks ?? []) rows.push({ id: ref('check_' + rows.length), type: 'knowledge.check-result', report: ref('report'), ...check });
    const errors = validateWires(rows, knowledgeReportSchemas);
    if (errors.length) fail('Invalid generated knowledge report: ' + errors.join('; '));
    return serializeCircuit(rows);
}
