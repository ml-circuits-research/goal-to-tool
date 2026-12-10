import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,realpath,rm,symlink,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';
import {verifyTool} from '../evidence-qa/ground.mjs';
import {createReadingSource} from '../evidence-qa/reading-source.mjs';
import {createContextualEvidence} from './index.mjs';
import {adaptationPanel} from './adaptation-pilot.mjs';
import {hostPanel} from './host-pilot.mjs';
import {sealed} from './pilot.mjs';

const release = '8f072010702cb685510e8b077152ed4bf8215b3f';
const {values} = parseArgs({options:{host:{type:'string'},output:{type:'string'},phase:{type:'string'}}});
const phase = values.phase ?? 'development';
if (!values.host || !values.output || !['development','sealed'].includes(phase))
    throw Error('Use --host <nlu-demo checkout> --output <json path> [--phase development|sealed]');
const host = await realpath(resolve(values.host));
const git = args => execFileSync('git',['-C',host,...args],{encoding:'utf8'}).trim();
if (git(['rev-parse','HEAD']) !== release || git(['status','--porcelain','--','docs','scripts/node-pipeline.mjs']))
    throw Error('Use the pinned clean host checkout');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const assets = await readFile(join(host,'docs/build/agent/passage-qa-assets.zip'));
const modelSha256 = digest(assets);
if (modelSha256 !== 'b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413')
    throw Error('The host does not contain the frozen model assets');
const workspace = await mkdtemp(join(tmpdir(),'context-shadow-'));
const localDocs = join(workspace,'docs'), localScripts = join(workspace,'scripts');
const resources = {readers:new Map()};
const compiled = buildToolCatalog(evidenceTools);
const assetBase = pathToFileURL(join(host,'docs/build')+'/').href;
globalThis.fetch = async request => {
    const href = request instanceof Request ? request.url : String(request);
    if (!href.startsWith(assetBase)) throw Error('Unexpected nonrelease asset: '+href);
    try {return new Response(await readFile(fileURLToPath(href)));}
    catch (error) {if (error.code === 'ENOENT') return new Response(null,{status:404}); throw error;}
};
const instrument = (source,needle,addition) => {
    if (source.split(needle).length !== 2) throw Error('Unexpected host instrumentation point');
    return source.replace(needle,needle+'\n'+addition);
};
function textFor(row) {
    if (!row.verb) return 'And '+row.wh+'?';
    const subject = row.wh === 'who' && !row.subject ? [] : ['did',row.subject];
    const body = [row.wh,...subject,row.verb,row.tail].filter(Boolean).join(' ');
    return body[0].toUpperCase()+body.slice(1)+'?';
}
const oldPanel = sealed.map(item => [item.id,item.story,textFor(item.first),textFor(item.next),item.next.answer,item.control]);
function score(expected,actual) {
    const words = text => (text??'').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(word=>!['a','an','the'].includes(word))??[];
    const a = words(expected), b = words(actual), rest = [...a];
    let matches = 0;
    for (const word of b) {
        const at = rest.indexOf(word);
        if (at !== -1) {matches++; rest.splice(at,1);}
    }
    return {exact:Number(a.join(' ') === b.join(' ')),f1:a.length+b.length ? 2*matches/(a.length+b.length) : 1};
}
function evaluate(rows,field) {
    const positive = rows.filter(row=>row.expected), controls = rows.filter(row=>!row.expected);
    return {positive:positive.length,positiveExact:positive.reduce((n,row)=>n+score(row.expected,row[field]).exact,0),
        positiveF1:positive.reduce((n,row)=>n+score(row.expected,row[field]).f1,0)/positive.length,
        controls:controls.length,controlsAbstained:controls.filter(row=>!row[field]).length,
        wrong:rows.filter(row=>row[field] && !score(row.expected,row[field]).exact).length,
        abstained:rows.filter(row=>!row[field]).length};
}
function verified(event,passage) {
    const observation = event?.response?.observation;
    const span = observation?.value?.citations?.[0];
    const answer = observation?.value?.answer;
    return event?.plan?.tool === verifyTool && event.response.status === 'solved' &&
        observation.tool === verifyTool && observation.usable === true && observation.status === 'ok' &&
        observation.complete === true && observation.epistemic === 'observed' &&
        span?.id === passage.id && span.sourceType === 'user' && span.text === passage.text &&
        Number.isSafeInteger(span.start) && Number.isSafeInteger(span.end) &&
        span.start >= 0 && span.end > span.start && span.end <= passage.text.length &&
        passage.text.slice(span.start,span.end) === answer ? answer : '';
}
try {
    await mkdir(localDocs);
    await mkdir(localScripts);
    for (const name of await readdir(join(host,'docs'))) {
        if (name === 'pipeline.mjs') continue;
        const originalPath = join(host,'docs',name), newPath = join(localDocs,name);
        if (name.endsWith('.mjs')) await writeFile(newPath,await readFile(originalPath));
        else await symlink(originalPath,newPath);
    }
    const original = await readFile(join(host,'docs/pipeline.mjs'),'utf8');
    const captured = instrument(instrument(instrument(original,
        '  history = []',',\n  shadowObserve = () => {}'),
        '      agent.observe({plan, response, turn: turn.order, selectionEligible});',
        '      shadowObserve({kind:"response", turn:turn.order, plan, response, selectionEligible});'),
        '      const {goals, error, syntax, unread} = await language.read(clean);',
        '      shadowObserve({kind:"reading", turn:turn.order, text:clean, goals, error, syntax, unread});');
    await writeFile(join(localDocs,'pipeline.mjs'),captured);
    await writeFile(join(localScripts,'node-pipeline.mjs'),await readFile(join(host,'scripts/node-pipeline.mjs')));
    const {createNodePipeline} = await import(pathToFileURL(join(localScripts,'node-pipeline.mjs')));
    const {openPassageQA} = await import(pathToFileURL(join(host,'docs/build/agent/passage-qa.mjs')));
    const reader = {async answer(input,options) {
        resources.passageQA ??= await openPassageQA({assets});
        return resources.passageQA.answer(input,options);
    }};
    async function run([id,story,first,next,expected,control]) {
        const readingSource = createReadingSource();
        await readingSource.set(story);
        const checkers = Object.fromEntries(['original','revised'].map(mode=>[mode,createContextualEvidence({readingSource,reader})]));
        const events = [];
        const begin = readingText => createNodePipeline({resources,readingText,shadowObserve:event=>events.push(event)});
        let pipeline = begin(story);
        const answer = (id,text) => pipeline.handleTurn({id,text,reader:'brainvss',spell:true},event=>{
            if (event.failed) throw Error('Host error: '+event.answer);
        });
        try {
            await answer(1,first);
            const previous = events.filter(event=>event.kind === 'response').at(-1);
            const initial = Boolean(verified(previous,readingSource.current()));
            for (const checker of Object.values(checkers)) {
                checker.observe({turn:1,response:previous?.response,selectionEligible:previous?.selectionEligible});
            }
            if (control === 'changed-source') {
                const changed = 'Mina Ortiz packed the tools at West Depot on Sunday.';
                await pipeline.close();
                await readingSource.set(changed);
                pipeline = begin(changed);
            }
            if (control === 'stale-turn') await answer(2,'Thank you.');
            events.length = 0;
            await answer(3,next);
            const passage = readingSource.current(), reading = events.find(event=>event.kind === 'reading');
            const outcome = events.filter(event=>event.kind === 'response').at(-1);
            const baseline = verified(outcome,passage);
            const turn = control === 'stale-turn' ? 3 : 2;
            const eligible = reading && !reading.error && reading.syntax.length === 1 && !reading.unread?.length;
            const variants = {};
            for (const [mode,checker] of Object.entries(checkers)) {
                const allowedGoalCount = reading?.goals.length === 1 || mode === 'revised' && reading?.goals.length === 0;
                const plan = eligible && allowedGoalCount
                    ? checker.ground(reading.goals[0]?.sop,{...reading,turn,unread:reading.unread??[],sourceId:passage.id})
                    : {status:'unmatched',reason:'nlu-ineligible'};
                let proposal = '', state = plan.reason ?? plan.status;
                if (plan.status === 'grounded') {
                    const session = createThinkingSession({compiled,definitions:evidenceTools,
                        context:{readingSource,passageQA:()=>({answer:checker.answer})}});
                    const response = await session.submitText(plan.requestText);
                    state = response.status;
                    if (checker.validate({turn,plan,response})) proposal = response.observation.value.answer;
                }
                variants[mode] = {proposal,state,eligible:Boolean(eligible && allowedGoalCount)};
            }
            return {id,expected,initial,baseline,variants};
        } finally {await pipeline.close();}
    }
    const panels = {};
    const selectedPanels = phase === 'sealed' ? [['sealed',adaptationPanel]] : [['previous',oldPanel],['new',hostPanel]];
    for (const [name,panel] of selectedPanels) {
        const rows = [];
        for (const sample of panel) rows.push(await run(sample));
        const strategies = {};
        for (const mode of ['original','revised']) {
            const scenarios = rows.map(row=>({...row,...row.variants[mode],combined:row.variants[mode].proposal||row.baseline}));
            const improved = row => row.expected && score(row.expected,row.combined).exact > score(row.expected,row.baseline).exact;
            const regressed = row => row.expected && score(row.expected,row.combined).exact < score(row.expected,row.baseline).exact;
            const newlyAcceptedControl = row => !row.expected && !row.baseline && Boolean(row.combined);
            strategies[mode] = {eligibleReadings:scenarios.filter(row=>row.eligible).length,
                stateCounts:Object.fromEntries([...new Set(scenarios.map(row=>row.state))].sort()
                    .map(state=>[state,scenarios.filter(row=>row.state===state).length])),
                contextualOnly:evaluate(scenarios,'proposal'),combined:evaluate(scenarios,'combined'),
                extraCorrect:scenarios.filter(improved).length,lostCorrect:scenarios.filter(regressed).length,
                newlyAcceptedControls:scenarios.filter(newlyAcceptedControl).length};
        }
        panels[name] = {cases:rows.length,initialVerified:rows.filter(row=>row.initial).length,
            baseline:evaluate(rows,'baseline'),strategies};
    }
    const output = JSON.stringify({release,modelSha256,phase,panels},null,2)+'\n';
    await writeFile(values.output,output);
    process.stdout.write(output);
} finally {
    await resources.passageQA?.close();
    await resources.spellChecker?.close();
    await resources.factualStore?.close();
    for (const item of resources.readers.values()) await item.close?.();
    await rm(workspace,{recursive:true,force:true});
}
