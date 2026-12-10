import {parseSop} from '../../lib/sop.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';

const tokens = text => text.toLowerCase().match(/\d+|\p{L}+|[^\s]/gu) ?? [];
const integer = /^\d{1,128}$/u;
const unsupported = Object.freeze({status:'unmatched'});
const asList = value => Array.isArray(value) ? value : [value];

function readExpression(input, operators) {
    let at = 0;
    function atom() {
        if (input[at] === '(') {
            at++;
            const value = expression(0);
            return input[at++] === ')' ? value : null;
        }
        if (input[at] === '-') {
            at++;
            const child = atom();
            return child && {op:'negate', args:[child]};
        }
        const value = input[at++];
        return integer.test(value) ? {value} : null;
    }
    function expression(minimum) {
        let left = atom();
        while (left && at < input.length) {
            const operator = operators.find(o => o.precedence >= minimum && o.words.every((w,i) => input[at+i] === w));
            if (!operator) break;
            at += operator.words.length;
            const right = expression(operator.precedence + 1);
            if (!right) return null;
            left = {op:operator.op, args:[left,right]};
        }
        return left;
    }
    const tree = expression(0);
    return at === input.length && tree?.op ? tree : null;
}

function matchFrame(frame, input, operators) {
    const slots = {};
    let at = 0;
    for (const part of frame.pattern.split(' ')) {
        if (part === 'EXPR') return readExpression(input.slice(at), operators);
        if (part === 'A' || part === 'B') {
            const value = input[at++];
            if (!integer.test(value)) return null;
            slots[part] = {value};
        } else if (input[at++] !== part) return null;
    }
    return at === input.length && slots.A && slots.B ? {op:frame.op, args:[slots.A,slots.B]} : null;
}

/** Some syntax readings retain an operator that the semantic rule discards.
 * Require a complete grammar match, both operands in the semantic reading,
 * and lexical evidence from the selected syntax circuit. */
export function createArithmeticGrounder({grammarText}) {
    const {wires} = parseSop(grammarText);
    const operators = wires.filter(w => w.type === 'arithmetic.operator').flatMap(w =>
        asList(w.surface).map(surface => ({op:w.op, precedence:w.precedence, words:tokens(surface)}))
    ).sort((a,b) => b.words.length - a.words.length);
    const frames = wires.filter(w => w.type === 'arithmetic.frame');
    return (goal, {syntax, text}) => {
        if (syntax?.length !== 1 || !checkSemanticGoal(goal).ok) return unsupported;
        const {wires:meaning} = parseSop(goal);
        const kind = meaning[0].type.slice('semantic-goal.'.length);
        if (!['task','query'].includes(kind) || meaning.some(w => w.polarity || w.given || w.depends)) return unsupported;
        const input = tokens(text);
        if (input.length > 96) return unsupported;
        if (['?','.','!'].includes(input.at(-1))) input.pop();
        if (input[0] === 'please') input.shift();
        const numbers = input.filter(v => integer.test(v));
        if (numbers.length < 2) return unsupported;
        const retained = meaning.flatMap(w => Object.entries(w)
            .filter(([k]) => !['id','type'].includes(k))
            .flatMap(([,value]) => asList(value).filter(v => typeof v === 'number' || typeof v === 'string').flatMap(v => tokens(String(v)))));
        if (!numbers.every(n => retained.includes(n))) return unsupported;
        const quoted = [...syntax[0].matchAll(/"(?:[^"\\]|\\.)*"/gu)].flatMap(m => tokens(JSON.parse(m[0])));
        if (!input.filter(w => w !== '(' && w !== ')').every(w => quoted.includes(w))) return unsupported;
        for (const frame of frames.filter(f => f.kind === kind)) {
            const expression = matchFrame(frame,input,operators);
            if (expression) {
                const tool = 'math.rational.evaluate';
                return {status:'grounded', skill:'arithmetic', tool, requestText:cognitiveRequest(tool,{expression}),
                    evidence:{frame:frame.id.$ref,syntax:syntax[0],semanticGoal:goal}};
            }
        }
        return unsupported;
    };
}
