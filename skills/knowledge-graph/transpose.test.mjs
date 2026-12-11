import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import test from 'node:test';
import {buildGraphDatabase} from './build.mjs';
import {openGraphStore} from './store.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createGraphCompositionalStrategy} from './compositional.mjs';
import {createCompositionalStrategy} from '../compositional-query/strategy.mjs';
import {compileQueryRoles,readCompositionalQuery} from '../compositional-query/index.mjs';

const compositionFile=name=>readFile(new URL('../compositional-query/'+name,import.meta.url),'utf8');
const sourceFile=name=>readFile(new URL(name,import.meta.url),'utf8');
const [rolesText,identityText,nativeText,describedText,sourceText,contractText]=await Promise.all([
    ...['roles.sop','identity-goals.sop','native-goals.sop','described-goals.sop'].map(compositionFile),
    ...['compositional-source.sop','compositional-contract.sop'].map(sourceFile),
]);
const strategy=createCompositionalStrategy({rolesText,identityText,nativeText,describedText});
const roles=compileQueryRoles(rolesText);

test('one semantic frame transposes complete roles in independent named and relative query shapes',()=>{
    const variants=[
        ['@e semantic-goal.query concept="write" agent=asked theme="Obsidian"', 'theme', 'agent'],
        ['@e semantic-goal.query concept="write" agent="Rook" theme=asked', 'agent', 'theme'],
        ['@g semantic-goal.query concept="editor" property=$e\n@e semantic-goal.query concept="write" theme="Obsidian"', 'theme', 'agent'],
        ['@g semantic-goal.query concept="book" property=$e\n@e semantic-goal.query concept="write" agent="Rook"', 'agent', 'theme'],
    ];
    for(const [sop,anchorRole,answerRole] of variants){
        const [root]=readCompositionalQuery(sop,{roles}).nodes;
        assert.equal(root.operation,'described');
        assert.equal(root.criterion.anchorRole,anchorRole);
        assert.equal(root.criterion.answerRole,answerRole);
        assert.equal(root.criterion.className, sop.includes('concept="editor"')?'editor':sop.includes('concept="book"')?'book':undefined);
    }
    const positive=readCompositionalQuery('@e semantic-goal.query concept="write" tense=past polarity=negative agent=asked theme="Obsidian" time=1810',{roles});
    assert.deepEqual(positive.nodes[0].criterion.frameSlots.filter(slot=>slot.state==='pending').map(slot=>slot.role),
        ['tense','polarity','time']);
    for(const sop of [
        '@g semantic-goal.query concept="write" agent="asked" theme="Obsidian"',
        '@g semantic-goal.query concept="write" agent=asked theme=asked',
        '@g semantic-goal.query concept="write" agent="Rook" theme="Obsidian" time=asked',
        '@g semantic-goal.query concept="write" polarity=asked agent="Rook" theme="Obsidian"',
    ])assert.notEqual(readCompositionalQuery(sop,{roles})?.nodes[0].operation,'described',sop);
});

test('native role inversion reads the same real source triple in both directions',async t=>{
    const folder=await mkdtemp(join(tmpdir(),'transpose-graph-'));
    t.after(()=>rm(folder,{recursive:true,force:true}));
    const graph=join(folder,'source.gz'),archive=join(folder,'alias.tar.gz'),destination=join(folder,'snapshot.sqlite');
    await Promise.all([
        writeFile(graph,gzipSync('Q1\tP50\tQ2\nQ3\tP50\tQ4\nQ1\tP31\tQ5\n')),
        writeFile(join(folder,'wikidata5m_entity.txt'),'Q1\tObsidian\nQ2\tRook\nQ3\tBeryl\nQ4\tCalyx\nQ5\tBook\n'),
        writeFile(join(folder,'wikidata5m_relation.txt'),'P50\tauthor\nP31\tinstance of\n')
    ]);
    execFileSync('tar',['-czf',archive,'-C',folder,'wikidata5m_entity.txt','wikidata5m_relation.txt']);
    const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
    await buildGraphDatabase({graph,archive,destination,
        expectedGraph:sha(await readFile(graph)),expectedAliases:sha(await readFile(archive))});
    const graphStore=openGraphStore(destination);
    t.after(()=>graphStore.close());
    const provider=createGraphCompositionalStrategy({rolesText,sourceText,contractText});
    const built=buildToolCatalog(provider.tools);
    const compiled={...built,catalogText:[built.catalogText,identityText,nativeText,describedText,provider.catalogText].join('\n')};
    for(const [agent,theme,value,edge] of [
        ['asked','"Obsidian"','Q2',['Q1','P50','Q2']],
        ['"Rook"','asked','Q1',['Q1','P50','Q2']],
        ['"Calyx"','asked','Q3',['Q3','P50','Q4']],
    ]){
        const session=createThinkingSession({definitions:provider.tools,compiled,context:{graphStore}});
        const sop=`@event semantic-goal.query concept="write" agent=${agent} theme=${theme}`;
        const catalog=session.registered.catalog;
        const lowered=strategy.project(sop,{catalog});
        const response=await session.submit({requestText:lowered.requestText});
        assert.equal(response.status,'solved',response.cnlText);
        const final=strategy.present(response,{catalog}).observation;
        assert.equal(final.value.values[0].identity.id,value);
        assert.ok(final.value.citations.some(row=>[row.subject,row.predicate,row.object].join('|')===edge.join('|')));
        const temporal=sop.replace('concept="write"','concept="write" tense=past')+' time=1876';
        const pending=await session.submit({requestText:strategy.project(temporal,{catalog}).requestText});
        assert.notEqual(pending.status,'solved');
        const partial=strategy.present(pending,{catalog});
        assert.equal(partial.openGoal,true);
        assert.match(partial.presentation,/date|time/u);
    }
    const typed=(author,tail=' identity=asked')=>
        '@event semantic-goal.query concept="write" agent="'+author+'" theme=$wanted\n'+
        '@wanted semantic-goal.query concept="book"'+tail;
    const fixed=typed('Rook');
    const authored=strategy.project(fixed,{catalog:createThinkingSession({
        definitions:provider.tools,compiled,context:{graphStore}
    }).registered.catalog});
    assert.equal(authored.evidence.originalSemanticGoal,fixed);
    const node=authored.evidence.queryGraph.nodes[0];
    assert.equal(node.criterion.className,'book');
    assert.deepEqual(node.criterion.requestedTarget.reference,{$ref:'wanted'});
    for(const reverse of [false,true]){
        const original=provider.tools;
        const replacements=reverse?original.map((tool,index)=>({...tool,name:'alternate.asked-source-'+index})):original;
        const suffix=name=>name.replaceAll(/[^A-Za-z0-9_]/gu,'_');
        const contract=original.reduce((text,tool,index)=>text.replaceAll('$tool_'+suffix(tool.name),
            '$tool_'+suffix(replacements[index].name)),provider.catalogText);
        const tools=reverse?replacements.reverse():replacements;
        const compiled=buildToolCatalog(tools);
        compiled.catalogText+=[identityText,nativeText,describedText,contract].join('\n');
        const session=createThinkingSession({definitions:tools,compiled,context:{graphStore}});
        const catalog=session.registered.catalog;
        const result=await session.submitText(authored.requestText);
        assert.equal(result.status,'solved');
        assert.ok(strategy.present(result,{catalog}).observation.evidence.some(row=>row.predicate==='P31'&&row.object==='Q5'));
        const missing=strategy.project(typed('Calyx'),{catalog});
        const unproved=await session.submitText(missing.requestText);
        assert.notEqual(unproved.status,'solved');
        assert.match(strategy.present(unproved,{catalog}).presentation,/class/u);
        const modified=strategy.project(typed('Rook',' identity=asked time=1902'),{catalog});
        const scoped=await session.submitText(modified.requestText);
        assert.notEqual(scoped.status,'solved');
        assert.match(strategy.present(scoped,{catalog}).presentation,/time/u);
        assert.equal(strategy.project(typed('Rook',''),{catalog}),null);
    }

});
