#!/usr/bin/env node
import {spawn, execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const repo = fileURLToPath(new URL('..', import.meta.url));
const [originalArg = 'f031fe2', currentArg = 'HEAD', output] = process.argv.slice(2);
const git = (...args) => execFileSync('git', ['-C', repo, ...args], {encoding: 'utf8'}).trimEnd();
const sha256 = text => createHash('sha256').update(text).digest('hex');
const original = git('rev-parse', originalArg + '^{commit}');
const current = git('rev-parse', currentArg + '^{commit}');
const dependencyDirectory = resolve(process.env.MVP_AUDIT_NODE_MODULES ?? join(repo, 'node_modules'));
const temp = await mkdtemp(join(tmpdir(), 'mvp-audit-'));
const dates = revision => git('show', '-s', '--date=iso-strict', '--format=%aI %cI', revision).split(' ');
const normalizeLocations = text => text
    .replace(/\.\.\/src\/default-tools\//gu, '../@module/default/')
    .replace(/\.\.\/tools\/default\//gu, '../@module/default/')
    .replace(/\.\.\/(?:src|lib|knowledge|tools)\//gu, '../@module/');
const scenarioIdentity = test => /^end-to-end ([0-9]+_[a-z_]+): /u.exec(test.name)?.[1];
const flags = /\b(?:test|it|describe)\.(?:skip|todo|only)\b|\b(?:skip|todo|only)\s*:/gu;

function command(child, label) {
    return new Promise((ok, fail) => {
        child.once('error', fail);
        child.once('close', code => code === 0 ? ok() : fail(Error(label + ' exited ' + code)));
    });
}

async function archive(revision, directory) {
    const source = spawn('git', ['-C', repo, 'archive', revision], {stdio: ['ignore', 'pipe', 'inherit']});
    const tar = spawn('tar', ['-x', '-C', directory], {stdio: ['pipe', 'ignore', 'inherit']});
    source.stdout.pipe(tar.stdin);
    await Promise.all([command(source, 'git archive'), command(tar, 'tar')]);
}

async function runSuite(root, reporter, files) {
    const started = new Date().toISOString();
    const params = ['--test', '--test-concurrency=2', '--test-reporter=' + reporter, ...files];
    const child = spawn(process.execPath, params, {cwd: root, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    const exitCode = await new Promise((ok, fail) => {
        child.once('error', fail);
        child.once('close', ok);
    });
    const events = stdout.trim().split('\n').map(line => JSON.parse(line));
    const cases = new Map(), failures = [];
    for (const {type, data} of events) {
        if (!['test:pass', 'test:fail'].includes(type) || data.details?.type === 'suite') continue;
        const file = basename(data.file ?? '');
        const local = cases.get(file) ?? [];
        const entry = {name: data.name, depth: data.nesting, line: data.line, result: data.skip ? 'skip' :
            data.todo ? 'todo' : type === 'test:pass' ? 'pass' : 'fail'};
        local.push(entry);
        cases.set(file, local);
        if (entry.result === 'fail') failures.push({file, ...entry, error: data.details?.error});
    }
    const summary = events.findLast(({type, data}) => type === 'test:summary' && !data.file)?.data;
    if (!summary?.counts) throw Error('Test reporter did not provide a root summary: ' + stderr);
    return {started, ended: new Date().toISOString(), exitCode, summary, failures, stderr, cases};
}

try {
    const originalTree = await mkdtemp(join(temp, 'original-'));
    const currentTree = await mkdtemp(join(temp, 'current-'));
    await Promise.all([archive(original, originalTree), archive(current, currentTree)]);
    const originalRoot = join(originalTree, 'MVP');
    await Promise.all([
        symlink(dependencyDirectory, join(originalRoot, 'node_modules')),
        symlink(dependencyDirectory, join(currentTree, 'node_modules')),
    ]);
    const files = git('ls-tree', '-r', '--name-only', original, '--', 'MVP/tests')
        .split('\n').filter(Boolean).map(file => file.slice(4));
    if (!files.length) throw Error('No original test files');
    const cohort = files.filter(file => file.endsWith('.test.mjs'));
    const reporter = join(temp, 'reporter.mjs');
    await writeFile(reporter, `export default async function* (stream) {
        for await (const event of stream)
            if (['test:pass','test:fail','test:summary'].includes(event.type))
                yield JSON.stringify(event, (_, value) => value instanceof Error
                    ? {...value, message:value.message, stack:value.stack} : value)+'\\n';
    }\n`);
    const before = await runSuite(originalRoot, reporter, cohort);
    const after = await runSuite(currentTree, reporter, cohort);
    const mappings = await Promise.all(files.map(async file => {
        const [source, target] = await Promise.all([
            readFile(join(originalRoot, file), 'utf8'), readFile(join(currentTree, file), 'utf8'),
        ]);
        const expected = before.cases.get(basename(file)) ?? [];
        const actual = after.cases.get(basename(file)) ?? [];
        // Complete per-file ordered keys preserve even repeated titles and nested cases.
        const key = test => [
            file === 'tests/scenarios.test.mjs' ? scenarioIdentity(test) ?? test.name : test.name,
            test.depth,
        ];
        const exactTitles = expected.length === actual.length &&
            expected.every((test, index) => test.name === actual[index].name);
        const sameCases = JSON.stringify(expected.map(key)) === JSON.stringify(actual.map(key));
        return {
            from: 'MVP/' + file, to: file, sourceSha256: sha256(source), targetSha256: sha256(target),
            sourceClass: source === target ? 'identical' :
                normalizeLocations(source) === normalizeLocations(target) ? 'relocated-modules' : 'other-change',
            skipFlags: [source.match(flags) ?? [], target.match(flags) ?? []],
            sameCases, exactTitles,
            cases: sameCases ? expected.map((test, index) => ({
                title: test.name, ...(test.name !== actual[index].name && {currentTitle: actual[index].name}),
                depth: test.depth, beforeLine: test.line, afterLine: actual[index].line,
                before: test.result, after: actual[index].result,
            })) : {expected, actual},
        };
    }));
    const pair = (revision, {cases: ignored, ...run}) => ({revision, dates: dates(revision), ...run});
    const dependencyVersions = Object.fromEntries(await Promise.all(['fflate','sql.js','esbuild'].map(async name => [
        name, JSON.parse(await readFile(join(dependencyDirectory, name, 'package.json'), 'utf8')).version,
    ])));
    const currentOnly = git('ls-tree', '-r', '--name-only', current, '--', 'tests').split('\n')
        .filter(file => file && !files.includes(file));
    const caseIdentities = mappings.map(({from,to,cases,sameCases}) => [from,to,sameCases
        ? cases.map(({title,currentTitle,depth,beforeLine,afterLine}) =>
            [title,currentTitle??null,depth,beforeLine,afterLine])
        : cases]);
    const report = {node: process.version, platform: process.platform, architecture: process.arch,
        dependencyVersions, original: pair(original, before), current: pair(current, after), currentOnly,
        identityDigest: sha256(JSON.stringify(caseIdentities)), mappings};
    const json = JSON.stringify(report, null, 2) + '\n';
    if (output) await writeFile(output, json);
    else process.stdout.write(json);
    if (after.exitCode || mappings.some(file => !file.sameCases)) process.exitCode = 1;
} finally {
    await rm(temp, {recursive: true, force: true});
}
