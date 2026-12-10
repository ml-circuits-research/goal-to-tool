import {writeFile} from 'node:fs/promises';
import {makeCorpus} from './corpus.mjs';
import {relationFeatures} from './features.mjs';
import {relations, words} from './language.mjs';

const output=process.argv[2];
if(!output)throw Error('Expected a path for synthetic training data');
const rows=[];
for(const world of makeCorpus('train'))for(const fact of world.facts){
  const predicate=words(fact.predicate).filter(word=>word!=='not'&&word!=='never').join(' ');
  rows.push({label:relations.indexOf(fact.relation),features:Array.from(relationFeatures(predicate))});
}
await writeFile(output,JSON.stringify(rows)+'\n');
console.log('Prepared '+rows.length+' masked relation records from 720 synthetic source groups.');
