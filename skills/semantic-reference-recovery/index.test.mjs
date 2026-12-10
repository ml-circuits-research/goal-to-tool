import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {emitSemantic} from '../../lib/values.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {createSemanticReferenceRecovery} from './index.mjs';

const source=(await Promise.all([
    '../source-dialogue-grammar/grammar/pronouns.sop','../catalog-read/reference-forms.sop'
].map(path=>readFile(new URL(path,import.meta.url),'utf8')))).join('\n');
const recovery=createSemanticReferenceRecovery(source);
const original='@g semantic-goal.query concept="collect" tense=past agent=$person theme=asked location="school"\n'+
    '@person semantic-goal.query quantity=1 animacy=human';
const mention={name:'Alina Perez',turn:1,epistemic:'user-attested'};
const options={text:'What did she collect at school?',mentions:[mention],role:'agent',kind:'human'};

test('a candidate proposal preserves its original and all unaffected semantic roles',()=>{
    const proposed=recovery.propose(original,options);
    assert.equal(proposed.status,'proposed');
    assert.equal(proposed.original,original);
    const {wires}=parseSop(proposed.sop);
    assert.deepEqual(wires[0],parseSop(original).wires[0]);
    assert.equal(wires[1].animacy,'human');
    assert.equal(wires[1].quantity,1);
    assert.deepEqual(wires[1].name,['Alina','Perez']);
    assert.equal(proposed.evidence.reference.role,'agent');
    assert.deepEqual(proposed.evidence.mention,mention);
});

test('an inherited owner qualifier remains unresolved and strict mode bypasses all proposals',()=>{
    const [root,owner]=parseSop(original).wires;
    const qualified=emitSemantic([root,{id:owner.id,type:owner.type,name:['Alina','Perez'],location:'school'}]);
    const proposal=recovery.propose(qualified,options);
    assert.equal(proposal.status,'unmatched');
    assert.equal(proposal.original,qualified);
    assert.equal(proposal.sop,undefined);
    for(const disabled of [{mode:'strict'},{enabled:false}]) {
        assert.deepEqual(recovery.propose(original,{...options,...disabled}),
            {status:'disabled',original,references:[]});
    }
});

test('competing mentions remain distinct and a named reading cannot silently change identity',()=>{
    const ambiguous=recovery.propose(original,{...options,mentions:[mention,{name:'Serena Lee',turn:2}]});
    assert.equal(ambiguous.status,'ambiguous');
    assert.equal(ambiguous.evidence.candidates.length,2);
    assert.equal(ambiguous.sop,undefined);
    const mismatchedKind=recovery.propose(original,{...options,mentions:[{...mention,kind:'nonhuman'}]});
    assert.equal(mismatchedKind.status,'missing');
    assert.equal(mismatchedKind.sop,undefined);
    const named=original.replace('quantity=1 animacy=human','name="Serena" name="Lee"');
    assert.equal(recovery.propose(named,options).status,'conflict');
});
