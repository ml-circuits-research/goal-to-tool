import {compileProcedures} from './index.mjs';

export const knowledgeRevision = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';
export const libraryRevision = '5384940e54533b8920367fd6bd244c751d76087c';
export const sourceCatalog = 'docs/worlds/index.json';

export async function loadProcedureSources({library, loadText}) {
    const {worlds: catalog, schemas: worldSchemas} = JSON.parse(await loadText(sourceCatalog));
    const source = catalog.find(row => row.id === 'k.procedures');
    const load = path => loadText('docs/worlds/' + path);
    const procedureWorld = {
        id: 'k.procedures',
        schemaText: await load(source.schema),
        shards: await Promise.all(source.shards.map(async shard => ({...shard, text: await load(shard.path)}))),
    };
    const definitions = library.readMethods(library.factStore([procedureWorld]));
    const provenance = new Map();
    const decode = value => value?.startsWith('"') ? JSON.parse(value) : value;
    for (const shard of procedureWorld.shards) {
        const lines = new Map(shard.text.split('\n').flatMap((text, n) => {
            const id = /^@([^\s]+)/u.exec(text)?.[1];
            return id ? [[id, n + 1]] : [];
        }));
        for (const row of library.parse(shard.text)) {
            const name = decode(row.attrs.method?.[0] ?? row.attrs.name?.[0]);
            if (!name || !row.type.startsWith('k.procedures.')) continue;
            if (!provenance.has(name)) provenance.set(name, []);
            provenance.get(name).push({id:row.id, type:row.type, n: Number(row.attrs.n?.[0]) || undefined,
                license:shard.license,
                url:'https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/' +
                    knowledgeRevision + '/docs/worlds/' + shard.path + '#L' + lines.get(row.id)});
        }
    }
    for (const method of definitions) method.provenance = provenance.get(method.name) ?? [];
    const worldNames = new Set(definitions.map(method => method.world).filter(Boolean));
    const worlds = new Map(await Promise.all(worldSchemas.filter(row => worldNames.has(row.id)).map(async row => {
        const text = await load(row.schema);
        return [row.id, {text, source:row.schema, names:row.names}];
    })));
    const schemas = new Map([...worlds].map(([id, {text}]) => {
        const rows = library.parse(text);
        const kinds = new Map(rows.filter(row => row.type === 'std.schema.kind' && row.attrs.acts?.includes('make'))
            .map(row => [row.attrs.of[0], {type:row.attrs.of[0], slots:new Map()}]));
        for (const row of rows.filter(row => row.type === 'core.slot')) {
            const kind = row.attrs.of?.[0], key = row.attrs.key?.[0];
            const slots = kinds.get(kind);
            if (slots && key) slots.slots.set(key, {reference:row.attrs.by?.length ? undefined : row.attrs.type?.[0]});
        }
        for (const [name, descriptor] of [...kinds]) {
            if (name.startsWith(id + '.')) kinds.set(name.slice(id.length + 1), descriptor);
        }
        return [id, kinds];
    }));
    const {compiled, rejected} = compileProcedures({methods:definitions, schemas});
    return {compiled, rejected, worlds, definitions, source:source.shards.map(shard => shard.path)};
}
