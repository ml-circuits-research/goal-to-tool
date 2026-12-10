import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseSop, validateWires } from '../src/sop.mjs';
import { dialogueSchemas } from '../src/dialogue.mjs';
import { checkSemanticGoal } from '../src/semantic-goal.mjs';

class Element {
  constructor(tag = 'div') { this.tag = tag; this.children = []; this.listeners = new Map(); this.dataset = {}; this.value = ''; this.textContent = ''; this.disabled = false; this.hidden = false; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = [...children]; }
  addEventListener(name, callback) { this.listeners.set(name, callback); }
}
const flatten = element => [element, ...element.children.flatMap(child => child instanceof Element ? flatten(child) : [])];

test('dialogue browser UI executes choice, typo confirmation, corrections, aliases, lookup and typed replies through the real engine', async () => {
  const oldDocument = globalThis.document, oldFetch = globalThis.fetch;
  const html = await readFile(new URL('../browser/dialogue.html', import.meta.url), 'utf8');
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  globalThis.document = { getElementById: id => elements.get(id), createElement: tag => new Element(tag) };
  globalThis.fetch = async url => { try { const source = await readFile(url, 'utf8'); return { ok: true, text: async () => source }; } catch { return { ok: false, text: async () => '' }; } };
  const click = id => elements.get(id).listeners.get('click')();
  const preset = async value => { elements.get('preset').value = value; await elements.get('preset').listeners.get('change')(); };
  try {
    await import('../browser/dialogue-app.mjs?functional-v6');
    assert.equal(elements.get('submit').disabled, false);
    assert.equal(flatten(elements.get('preset')).filter(node => node.tag === 'option').length, 6);

    const ambiguous = await click('submit');
    assert.ok(ambiguous, elements.get('status').textContent);
    assert.equal(ambiguous.status, 'needs_input');
    assert.equal(elements.get('calls').children.length, 0);
    assert.match(elements.get('question').textContent, /Which request do you mean/u);
    assert.equal(elements.get('context').value, '', 'Initial context is consumed once');
    for (const choice of ambiguous.question.choices) assert.equal(checkSemanticGoal(choice.circuit).ok, true);
    const chosen = elements.get('choices').children.find(card => flatten(card).some(node => node.textContent.includes('draft.txt')));
    const button = flatten(chosen).find(node => node.tag === 'button');
    const resolved = await button.listeners.get('click')();
    assert.equal(resolved.status, 'solved');
    assert.equal(elements.get('calls').children.length, 2);
    assert.equal(elements.get('answer').textContent, 'draft.txt contains 2 words.');
    assert.match(elements.get('effective').textContent, /theme="draft.txt"/u);
    assert.match(elements.get('original').textContent, /theme=asked/u);

    await preset('typo');
    const typo = await click('submit');
    assert.equal(typo.status, 'needs_input');
    assert.equal(elements.get('calls').children.length, 0);
    assert.match(elements.get('original').textContent, /count-wrods/u);
    elements.get('reply').value = 'Choose 1.';
    const confirmed = await click('send-reply');
    assert.equal(confirmed.status, 'solved');
    assert.match(elements.get('effective').textContent, /count-words/u);
    assert.match(elements.get('original').textContent, /count-wrods/u);

    await preset('correction');
    assert.equal((await click('submit')).status, 'solved');
    assert.equal(elements.get('answer').textContent, 'notes.txt contains 3 words.');
    await click('prepare-correction');
    assert.match(elements.get('context').value, /semantic-goal.correction/u);
    await click('remember');
    assert.equal(elements.get('context').value, '');
    assert.match(elements.get('memory').textContent, /now there are four/u);
    assert.equal((await click('submit')).status, 'solved');
    assert.equal(elements.get('answer').textContent, 'notes.txt contains 4 words.');
    assert.equal(elements.get('calls').children.length, 4);
    assert.equal(elements.get('history').children.length, 2);
    await click('snapshot');
    assert.deepEqual(validateWires(parseSop(elements.get('snapshot-text').textContent).wires, dialogueSchemas), []);

    await preset('alias');
    const equivalent = await click('submit');
    assert.equal(equivalent.status, 'solved');
    assert.match(elements.get('original').textContent, /word-count/u);
    assert.match(elements.get('effective').textContent, /count-words/u);
    assert.match(elements.get('preferences').textContent, /auto-equivalent/u);

    await preset('lookup');
    const lookedUp = await click('submit');
    assert.equal(lookedUp.status, 'solved');
    assert.deepEqual(lookedUp.result.calls.map(call => call.tool), ['file.lookup', 'words.count', 'answer.count']);
    assert.match(elements.get('memory').textContent, /archive.txt/u);

    await preset('value');
    const missing = await click('submit');
    assert.equal(missing.status, 'needs_input');
    assert.equal(missing.question.kind, 'value');
    elements.get('reply').value = 'Set quantity to "twelve".';
    assert.equal((await click('send-reply')).status, 'needs_input');
    assert.equal(elements.get('calls').children.length, 0);
    elements.get('reply').value = 'Set quantity to 12.';
    assert.equal((await click('send-reply')).status, 'solved');
    assert.match(elements.get('facts').textContent, /total=24/u);
    assert.equal(elements.get('calls').children.length, 1);
  } finally {
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
    globalThis.fetch = oldFetch;
  }
});
