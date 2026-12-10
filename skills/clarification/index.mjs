import {parseSop} from '../../lib/sop.mjs';
import {matchesDatatype} from '../../lib/types.mjs';
import {createValueWriter, emitSemantic} from '../../lib/values.mjs';

const NUMBER = '[+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?';
const scalarNumber = new RegExp('^' + NUMBER + '$', 'u');
const numberList = new RegExp('^' + NUMBER + '(?:,\\s+' + NUMBER + ')*(?:,?\\s+and\\s+' + NUMBER + ')?$', 'iu');
const listDelimiter = /,?\s+and\s+|,\s+/iu;
const MAX_TEXT = 65536;
const plainLabel = name => name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').replace(/[-_]+/gu, ' ').toLowerCase();

function schemaQuestion(question, catalog) {
    if (question?.kind !== 'value' || typeof question.id !== 'string' ||
        typeof question.circuit !== 'string' || !catalog?.types?.has(question.datatype)) return null;
    let root;
    try { [root] = parseSop(question.circuit).wires; } catch { return null; }
    if (root?.type !== 'semantic-goal.query' || root.concept !== 'argument-value' ||
        root.property !== question.datatype || typeof root.topic !== 'string') return null;
    const tool = catalog.tools?.find(tool => tool.name === root.topic);
    return {tool, type: catalog.types.get(question.datatype), types: catalog.types};
}

function baseType(type, types) {
    while (type?.kind === 'scalar') type = types.get(type.base);
    return type;
}

function labelOf(question) {
    const path = typeof question.inputPath === 'string' && question.inputPath.startsWith('/') ?
        question.inputPath.slice(1).split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~')) : [];
    if (path.length > 1 && /^[0-9]{1,6}$/u.test(path.at(-1))) {
        return 'item ' + (Number(path.at(-1)) + 1) + ' in ' + plainLabel(path.at(-2));
    }
    return plainLabel(path.at(-1) || question.label || question.role || 'input');
}

function typeLabel(type, types) {
    if (!type) return 'value';
    if (type.kind === 'list') return 'list of ' + pluralType(types.get(type.item), types);
    if (type.kind === 'record') return 'JSON object';
    if (type.kind === 'union') return type.options.map(name => typeLabel(types.get(name), types)).join(' or ');
    const {name} = baseType(type, types);
    if (name === 'integer') return 'whole number';
    if (name === 'boolean') return 'true or false';
    if (name === 'string') return 'text';
    return name;
}

function pluralType(type, types) {
    const label = typeLabel(type, types);
    if (label === 'text') return 'text values';
    if (label === 'true or false') return 'true-or-false values';
    if (type?.kind === 'union') return 'values of type ' + label;
    return label + 's';
}

function numeric(type, types) {
    return ['number', 'integer'].includes(baseType(type, types)?.name);
}

function constraints(type) {
    if (type.kind === 'scalar') {
        if (type.values.length) return ' Choose from ' + type.values.map(value => JSON.stringify(value)).join(', ') + '.';
        if (type.minimum !== undefined && type.maximum !== undefined) return ' Use a value from ' + type.minimum + ' to ' + type.maximum + '.';
        if (type.minimum !== undefined) return ' Use at least ' + type.minimum + '.';
        if (type.maximum !== undefined) return ' Use at most ' + type.maximum + '.';
    }
    if (type.kind === 'list' && type.minimum > 0) {
        return ' Provide ' + (type.minimum === type.maximum ? 'exactly ' : 'at least ') + type.minimum +
            (type.minimum === 1 ? ' item.' : ' items.');
    }
    return '';
}

/** Render current session metadata without changing how the engine validates the answer. */
export function renderInputClarification(question, {catalog} = {}) {
    const shown = schemaQuestion(question, catalog);
    if (!shown) return question?.cnl ?? null;
    const {type, types} = shown, label = labelOf(question);
    if (type.kind === 'record') {
        const fields = [...type.fields].map(([key, field]) =>
            key + ' (' + typeLabel(types.get(field.datatype), types) + (field.required ? ', required' : ', optional') + ')');
        return 'What should I use for ' + label + '? Reply with a JSON object' +
            (fields.length ? ' containing the relevant fields. Available fields are ' + fields.join(', ') + '.' : '.');
    }
    if (type.kind === 'list' && numeric(types.get(type.item), types)) {
        return 'Which ' + pluralType(types.get(type.item), types) + ' should I use for ' + label +
            '? Reply with a list like 3, 8 and 10.' + constraints(type);
    }
    if (numeric(type, types)) return 'What ' + typeLabel(type, types) + ' should I use for ' + label + '?' + constraints(type);
    return question.cnl;
}

function jsonValue(text) {
    const value = JSON.parse(text);
    // JSON.parse uses the last repeated object key. An answer must identify each
    // supplied field once, including nested fields and escaped names.
    const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|[^\s{}\[\]:,"]+/gu) ?? [];
    const containers = [];
    for (const [i, token] of tokens.entries()) {
        if (token === '{') containers.push(new Set());
        else if (token === '[') containers.push(null);
        else if (token === '}' || token === ']') containers.pop();
        else if (token.startsWith('"') && tokens[i + 1] === ':') {
            const key = JSON.parse(token), keys = containers.at(-1);
            if (keys.has(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('Ambiguous object field');
            keys.add(key);
        }
    }
    return value;
}

function parseAnswer(text, type, types) {
    if (type.kind === 'record' || (type.kind === 'list' && text.startsWith('['))) return jsonValue(text);
    if (type.kind === 'list' && numeric(types.get(type.item), types)) {
        const list = text.replace(/^use\s+/iu, '').replace(/\.$/u, '');
        if (!numberList.test(list)) throw Error('Expected a numeric list');
        return list.split(listDelimiter).map(Number);
    }
    if (numeric(type, types)) {
        const number = text.replace(/\.$/u, '');
        if (!scalarNumber.test(number)) throw Error('Expected one number');
        return Number(number);
    }
    throw Error('No natural answer adapter for this type');
}

/** Convert an explicit browser reply into the existing semantic answer format. */
export function interpretInputAnswer(text, question, {catalog} = {}) {
    const shown = schemaQuestion(question, catalog);
    if (!shown) return {ok: false, handled: false, reason: 'There is no matching typed clarification.'};
    const {type, types, tool} = shown;
    if (!tool || tool.kind === 'write' || (!['list', 'record'].includes(type.kind) && !numeric(type, types))) {
        return {ok: false, handled: false, reason: 'Use the existing typed reply for this question.'};
    }
    const failure = () => ({ok: false, handled: true, reason: renderInputClarification(question, {catalog})});
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return failure();
    try {
        const value = parseAnswer(text.trim(), type, types);
        if (!matchesDatatype(value, type.name, types)) return failure();
        const writer = createValueWriter('clarifying_value');
        const answer = {id: {$ref: 'clarification_answer'}, type: 'semantic-goal.answer', concept: 'answer', theme: writer.lower('theme', value)};
        return {ok: true, handled: true, questionId: question.id, sop: emitSemantic([answer, ...writer.wires])};
    } catch {
        return failure();
    }
}

/** Turn a rejected semantic circuit into a request for the missing distinction. */
export function clarifySemanticReading(findings = []) {
    if (findings.some(finding => finding.code === 'goal-referred')) {
        return 'I could not tell which part of the description the question refers to. Could you separate the description from the question?';
    }
    const quantity = findings.find(finding => finding.code === 'wrong-value-kind' &&
        ['minimum', 'maximum', 'quantity'].includes(finding.key) && /^-?\d+\.\d+$/u.test(String(finding.value)));
    if (quantity) {
        return 'I read a quantity of ' + quantity.value + '. What does that quantity measure or limit in your question?';
    }
    if (findings.some(finding => finding.key === 'property' && finding.code === 'wrong-value-kind')) {
        return 'I could not connect the attribute to its subject. Could you name the subject and the detail you want to know about it?';
    }
    if (findings.some(finding => finding.code === 'empty-wire')) {
        return 'Part of the request has no identifiable subject or action. Could you restate that part using its name?';
    }
    return 'I could read the words, but could not identify a complete request. Could you phrase it as a single question or instruction?';
}
