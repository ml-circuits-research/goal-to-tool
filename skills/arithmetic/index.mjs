import {parseSop} from '../../lib/sop.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {evidenceTokens, readInteger, tokens} from './numbers.mjs';

const unsupported = Object.freeze({status:'unmatched'});
const asList = value => Array.isArray(value) ? value : [value];
const unary = new Set(['-','minus','negative']);
const lexicalSlots = new Set(['head','dependent','modifier','verb','discourse','marker','conjunction']);
const syntaxTypes = new Set(['syntax.clause','syntax.nominal','syntax.relation','syntax.coordination']);
const punctuation = new Set(['(',')',',']);

function expressionReader(input, operators) {
    let at = 0, operands = 0;
    function literal() {
        const negative = unary.has(input[at]);
        if (negative) at++;
        const number = readInteger(input,at);
        if (!number) return null;
        at = number.end;
        operands++;
        const leaf = {value:number.value};
        return negative ? {op:'negate',args:[leaf]} : leaf;
    }
    function atom() {
        if (input[at] === '(') {
            at++;
            const value = expression(0);
            return input[at++] === ')' ? value : null;
        }
        if (input[at] === '-' && input[at+1] === '(') {
            at++;
            const child = atom();
            return child && {op:'negate',args:[child]};
        }
        return literal();
    }
    function expression(minimum) {
        let left = atom();
        while (left && at < input.length) {
            const operator = operators.find(o => o.precedence >= minimum && o.words.every((w,i) => input[at+i] === w));
            if (!operator) break;
            at += operator.words.length;
            const right = expression(operator.precedence+1);
            if (!right) return null;
            left = {op:operator.op,args:[left,right]};
        }
        return left;
    }
    return {
        literal,
        done: () => at === input.length,
        read() {
            const tree = expression(0);
            return at === input.length && operands >= 2 ? tree : null;
        },
    };
}

function matchFrame(frame,input,operators) {
    const parts = frame.pattern.split(' ');
    if (parts.at(-1) === 'EXPR') {
        const prefix = parts.slice(0,-1);
        return prefix.every((word,index) => input[index] === word)
            ? expressionReader(input.slice(prefix.length),operators).read() : null;
    }
    const [verb,left,separator,right] = parts;
    if (parts.length !== 4 || input[0] !== verb || !['AB','BA'].includes(left+right)) return null;
    const literal = words => {
        const reader = expressionReader(words,operators), value = reader.literal();
        return reader.done() ? value : null;
    };
    let expression;
    // A phrase such as "one hundred and two" can contain the frame separator.
    // Accept only when exactly one split supplies two complete operands.
    for (let at = 2; at < input.length-1; at++) {
        if (input[at] !== separator) continue;
        const first = literal(input.slice(1,at)), second = literal(input.slice(at+1));
        if (!first || !second) continue;
        if (expression) return null;
        expression = {op:frame.op,args:left === 'A' ? [first,second] : [second,first]};
    }
    return expression ?? null;
}

function syntaxSupports(source,input,kind) {
    if (typeof source !== 'string' || source.length > 16_384) return false;
    const {wires} = parseSop(source);
    if (!wires.length || wires.length > 64 || wires.some(wire => !syntaxTypes.has(wire.type))) return false;
    const principal = wires.filter(wire => wire.type === 'syntax.clause' && wire.form !== 'nonfinite');
    const forms = kind === 'task' ? ['imperative'] : ['interrogative','fragment'];
    if (principal.length !== 1 || !forms.includes(principal[0].form)) return false;

    // Relations can attach as separate wires, so follow links in both directions.
    const links = new Map(wires.map(wire => [wire.id.$ref, new Set()]));
    if (links.size !== wires.length) return false;
    const available = new Map();
    for (const wire of wires) for (const [slot,field] of Object.entries(wire)) {
        if (slot === 'id' || slot === 'type') continue;
        for (const value of asList(field)) {
            if (value?.$ref) {
                if (!links.has(value.$ref)) return false;
                links.get(wire.id.$ref).add(value.$ref);
                links.get(value.$ref).add(wire.id.$ref);
            } else if (lexicalSlots.has(slot) && typeof value === 'string') {
                for (const word of evidenceTokens(value)) {
                    if (!punctuation.has(word)) available.set(word,(available.get(word) ?? 0)+1);
                }
            }
        }
    }
    const connected = new Set([principal[0].id.$ref]);
    for (const id of connected) for (const other of links.get(id)) connected.add(other);
    if (connected.size !== wires.length) return false;

    for (const word of input.flatMap(evidenceTokens)) {
        if (punctuation.has(word)) continue;
        const count = available.get(word) ?? 0;
        if (!count) return false;
        if (count === 1) available.delete(word);
        else available.set(word,count-1);
    }
    return !available.size;
}

/** Reconstruct a closed expression from the current spelling and selected syntax.
 * Semantic-goal can project spoken numbers lossily or include earlier referents.
 * It supplies the speech act. Neither it nor prior receipts supply operands. */
export function createArithmeticGrounder({grammarText,nativeIntents=false}) {
    const {wires} = parseSop(grammarText);
    const intents=wires.filter(wire=>wire.type==='arithmetic.intent');
    const intent=nativeIntents?intents[0]?.name:undefined;
    if(nativeIntents&&(intents.length!==1||typeof intent!=='string'||!/^answer\.[a-z][a-z0-9.-]{0,72}$/u.test(intent)))
        throw new TypeError('Expected the arithmetic desired fact contract');
    const operators = wires.filter(w => w.type === 'arithmetic.operator').flatMap(w =>
        asList(w.surface).map(surface => ({op:w.op,precedence:w.precedence,words:tokens(surface)}))
    ).sort((a,b) => b.words.length-a.words.length);
    const wrappers = new Set(wires.filter(w => w.type === 'arithmetic.wrapper').flatMap(w => asList(w.surface)));
    const frames = wires.filter(w => w.type === 'arithmetic.frame');
    const ground = (goal,{syntax,text}={}) => {
        if (!Array.isArray(syntax) || syntax.length !== 1 || typeof text !== 'string' || text.length > 16_384 || !checkSemanticGoal(goal).ok) return unsupported;
        const {wires:meaning} = parseSop(goal);
        const kind = meaning[0].type.slice('semantic-goal.'.length);
        if (!['task','query','suggestion'].includes(kind) || meaning.some(w => w.polarity || w.given || w.depends)) return unsupported;
        const input = tokens(text);
        if (input.length > 96) return unsupported;
        if (['?','.','!'].includes(input.at(-1))) input.pop();
        const evidence = input.slice();
        if (input[0] === 'please') input.shift();
        if (kind !== 'task' && wrappers.has(input[0])) {
            input.shift();
            if (input[0] === ',') input.shift();
        }
        for (const frame of frames.filter(f => f.kind === kind)) {
            const expression = matchFrame(frame,input,operators);
            if (!expression) continue;
            // Courtesy can be absent from the selected circuit.
            const withoutCourtesy = evidence[0] === 'please' ? evidence.slice(1) : evidence;
            try {
                if (!syntaxSupports(syntax[0],evidence,kind) &&
                    (withoutCourtesy === evidence || !syntaxSupports(syntax[0],withoutCourtesy,kind))) return unsupported;
            } catch { return unsupported; }
            const tool = 'math.rational.evaluate';
            return {status:'grounded',skill:'arithmetic',tool,...(intent&&{intent}),requestText:cognitiveRequest(intent??tool,{expression}),
                evidence:{frame:frame.id.$ref,syntax:syntax[0],semanticGoal:goal}};
        }
        return unsupported;
    };
    ground.recover = ({text, syntax, unread, goals}) => {
        if (!Array.isArray(goals) || goals.length || !Array.isArray(unread) || unread.length)
            return unsupported;
        const semanticGoal = '@goal semantic-goal.query concept="amount" quantity=asked';
        const plan = ground(semanticGoal, {text, syntax});
        if (plan.status !== 'grounded') return unsupported;
        return {...plan, evidence: {...plan.evidence, semanticGoal, originalGoals: [],
            reconstruction: 'complete arithmetic expression in the selected syntax'}};
    };
    return ground;
}
