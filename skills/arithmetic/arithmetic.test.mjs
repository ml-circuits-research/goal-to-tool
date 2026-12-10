import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createArithmeticGrounder} from './index.mjs';

const grammarText = await readFile(new URL('./grammar.sop',import.meta.url),'utf8');
const ground = createArithmeticGrounder({grammarText});
const inherited = '@g semantic-goal.query concept="amount" quantity=asked theme=1 theme=2 possessor=$previous\n' +
    '@previous semantic-goal.query concept="1" quantity=1\n';
const query = '@g semantic-goal.query concept="amount" quantity=asked';
const task = '@g semantic-goal.task concept="calculate" agent=assistant';
const suggestion = '@g semantic-goal.suggestion concept="amount" quantity=asked theme=asked';
const transcript = '@x0 syntax.clause form=fragment discourse="but" complement=$x2\n' +
    '@x1 syntax.nominal head="one"\n' +
    '@x2 syntax.coordination conjunction="plus" conjunct=$x1 conjunct=$x3\n' +
    '@x3 syntax.nominal head="two"';
const single = (text,form) => '@r syntax.clause form='+form+' complement=$n\n' +
    '@n syntax.nominal head='+JSON.stringify(text.replace(/[?.!]$/u,''));

test('spell-enabled follow-up syntax uses explicit operands and ignores inherited values', async () => {
    const actual = ground(inherited,{text:'but one plus two?',syntax:[transcript]});
    assert.equal(actual.status,'grounded');
    const session = createThinkingSession();
    const result = await session.submitText(actual.requestText);
    assert.equal(result.status,'solved');
    assert.equal(result.cnlText,'The exact result is 3.');
});

test('cardinal composition, signed operands, fractions and precedence reach the exact evaluator', async () => {
    const rows = [
        ['what is forty two plus eight?',query,'interrogative','50'],
        ['what is twenty-one plus six?',query,'interrogative','27'],
        ['what is twenty - one?',query,'interrogative','19'],
        ['and negative three plus five?',query,'fragment','2'],
        ['and 2 + 3 * 4?',query,'fragment','14'],
        ['what is (two plus three) times four?',query,'interrogative','20'],
        ['what about one divided by two?',suggestion,'fragment','1/2'],
        ['but what is two million one hundred and twelve thousand thirty plus six?',query,'interrogative','2112036'],
        ['subtract nineteen from twenty-five',task,'imperative','6'],
        ['add one hundred and two',task,'imperative','102'],
        ['calculate 9007199254740993 plus one',task,'imperative','9007199254740994'],
    ];
    const session = createThinkingSession();
    for (const [text,goal,form,value] of rows) {
        const plan = ground(goal,{text,syntax:[single(text,form)]});
        assert.equal(plan.status,'grounded',text);
        const result = await session.submitText(plan.requestText);
        assert.equal(result.status,'solved',text);
        assert.equal(result.cnlText,'The exact result is '+value+'.',text);
    }
});

test('arithmetic requires a single complete expression with matched syntax evidence', () => {
    for (const text of [
        'but two?', 'and three and four?', 'but plus two?', 'but one plus two dollars?',
        'but one plus two and open the file?', 'one plus two then open a file',
        'what is 2.5 plus one?', 'but one and a half plus two?',
        'but one thousand million plus two?', 'but twenty-one-hundred plus two?',
        'what about one plus it?', 'what about -(two)?', 'compare those first',
    ]) {
        assert.equal(ground(inherited,{text,syntax:[single(text,'fragment')]}).status,'unmatched',text);
    }
    assert.equal(ground(inherited,{text:'but one plus two?',syntax:[transcript.replace('head="two"','head="three"')]}).status,'unmatched');
    assert.equal(ground(inherited,{text:'but one plus one?',syntax:[transcript]}).status,'unmatched');
    assert.equal(ground(inherited,{
        text:'but one plus two?',syntax:[transcript+'\n@extra syntax.nominal head="one"'],
    }).status,'unmatched');
    assert.equal(ground('@f semantic-goal.info concept="amount" quantity=2',{
        text:'but one plus two?',syntax:[transcript],
    }).status,'unmatched');
    assert.equal(ground('@g semantic-goal.query concept="amount" polarity=negative',{
        text:'but one plus two?',syntax:[transcript],
    }).status,'unmatched');
});

test('a complete spoken expression can recover an absent goal without inheriting an operand', () => {
    const syntax = ['@x syntax.nominal head="three"\n@y syntax.nominal head="five"\n' +
        '@sum syntax.coordination conjunction="plus" conjunct=$x conjunct=$y\n@clause syntax.clause form=fragment complement=$sum'];
    const input = {text:'three plus five?', syntax, goals:[], unread:[]};
    const plan = ground.recover(input);
    assert.equal(plan.status, 'grounded');
    assert.equal(plan.tool, 'math.rational.evaluate');
    assert.equal(ground.recover({...input,text:'three plus five and clear the notes'}).status, 'unmatched');
    assert.equal(ground.recover({...input,unread:['another part']}).status, 'unmatched');
    assert.equal(ground.recover({...input,goals:[{sop:'@s semantic-goal.info concept="amount"'}]}).status, 'unmatched');
});
