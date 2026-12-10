import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {strToU8, zipSync} from 'fflate';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {encodeInterchangeSop} from '../../lib/sop-interchange.mjs';
import {parseCsv} from '../../knowledge/knowledge-package.mjs';
import {loadKnowledgeZip} from '../../knowledge/knowledge-zip.mjs';
import {normalizeKey} from './keys.mjs';

const fields = [
    {attribute: 'capital', label: 'Capital', aliases: ['capital city'], read: row => row[5]},
    {attribute: 'area', label: 'Area', aliases: ['total area', 'surface area'], read: row => row[6], unit: 'km²'},
    {attribute: 'population', label: 'Population', aliases: [], read: row => row[7]},
    {attribute: 'continent', label: 'Continent', aliases: [], read: row => continents.get(row[8])},
    {attribute: 'internet-domain', label: 'Internet domain', aliases: ['top level domain', 'tld'], read: row => row[9]},
    {attribute: 'currency', label: 'Currency', aliases: [], read: row => row[10] && row[11] ? row[11] + ' (' + row[10] + ')' : row[11]},
    {attribute: 'currency-code', label: 'Currency code', aliases: ['iso currency code'], read: row => row[10]},
    {attribute: 'calling-code', label: 'Calling code', aliases: ['phone code', 'dialing code', 'dialling code', 'telephone code'],
        read: row => row[12] && (row[12].startsWith('+') ? row[12] : '+' + row[12])},
    {attribute: 'iso-alpha-2', label: 'ISO alpha-2 code', aliases: ['country code', 'iso alpha 2', 'iso 2'], read: row => row[0]},
    {attribute: 'iso-alpha-3', label: 'ISO alpha-3 code', aliases: ['iso alpha 3', 'iso 3'], read: row => row[1]},
    {attribute: 'iso-numeric', label: 'ISO numeric code', aliases: ['iso numeric'], read: row => row[2]},
];

const elementFields = [
    {attribute: 'atomic-number', label: 'Atomic number', aliases: ['proton number', 'number of protons'], column: 'AtomicNumber'},
    {attribute: 'chemical-symbol', label: 'Chemical symbol', aliases: ['symbol', 'element symbol'], column: 'Symbol'},
    {attribute: 'atomic-weight', label: 'Atomic weight', aliases: [], column: 'AtomicWeight', unit: 'u'},
    {attribute: 'standard-state', label: 'Standard state', aliases: [], column: 'StandardState'},
    {attribute: 'element-group-block', label: 'Element group block', aliases: ['group block'], column: 'GroupBlock'},
];

const continents = new Map(Object.entries({
    AF: 'Africa', AN: 'Antarctica', AS: 'Asia', EU: 'Europe', NA: 'North America', OC: 'Oceania', SA: 'South America',
}));

// Short conventional English names that differ from the snapshot's primary label.
const names = {
    GB: ['UK'], US: ['USA', 'United States of America'], CZ: ['Czechia', 'Czech Republic'],
    CI: ['Côte d’Ivoire', 'Ivory Coast'], CV: ['Cabo Verde', 'Cape Verde'], SZ: ['Eswatini', 'Swaziland'],
    TR: ['Türkiye', 'Turkey'], TL: ['East Timor', 'Timor-Leste'], MM: ['Myanmar', 'Burma'],
    KP: ['North Korea', 'Korea'], KR: ['South Korea', 'Korea'], CD: ['Democratic Republic of the Congo', 'DR Congo', 'Congo'],
    CG: ['Republic of the Congo', 'Congo'], VA: ['Vatican City', 'Holy See'], VN: ['Vietnam', 'Viet Nam'],
    LA: ['Laos', 'Lao People’s Democratic Republic'],
};

function aliases(concept, field, id, label, forms) {
    const keys = new Set(forms.map(normalizeKey).filter(Boolean));
    return [...keys].map(alias => ({concept, alias, [field]: id, label}));
}
function parseCountries(text) {
    const source = text.split(/\r?\n/u).filter(line => line && !line.startsWith('#'));
    const countries = [];
    for (const line of source) {
        const row = line.split('\t');
        const [code, alpha3, , , label] = row;
        if (!/^[A-Z]{2}$/u.test(code) || !/^[A-Z]{3}$/u.test(alpha3) || !label || row.length < 13)
            throw Error('Invalid GeoNames country row for ' + code);
        if (['AN', 'CS'].includes(code)) continue; // Historic entries listed in the source notes.
        countries.push({code, alpha3, label, entity: 'geonames:' + code, row});
    }
    return countries;
}

function elementFacts(text) {
    const {header, rows} = parseCsv(text);
    const index = new Map(header.map((column, i) => [column, i]));
    const facts = [];
    for (const row of rows) {
        const element = row[index.get('Name')], symbol = row[index.get('Symbol')], number = row[index.get('AtomicNumber')];
        if (!element || !/^[A-Z][a-z]?$/u.test(symbol) || !/^[1-9][0-9]{0,2}$/u.test(number))
            throw Error('Invalid PubChem element row');
        const entity = 'pubchem:element:' + number;
        facts.push(...aliases('world-entity-alias', 'entity', entity, element, [element, symbol]));
        for (const {attribute, column, unit} of elementFields) {
            const value = row[index.get(column)];
            if (value) facts.push({concept: 'world-attribute', entity, attribute, value, ...(unit && {unit})});
        }
    }
    return {items: rows.length, facts};
}

export async function buildFactualKnowledge(output = 'dist/factual-knowledge.zip') {
    const read = file => readFile(new URL(file, import.meta.url), 'utf8');
    const [manifest, catalog, countrySource, elementSource] = await Promise.all([
        read('manifest.sop'), read('catalog.sop'), read('source/countryInfo.tsv'), read('source/elements.csv')
    ]);
    const countries = parseCountries(countrySource), elements = elementFacts(elementSource);
    const asserted = [], vocabulary = [];
    for (const {code, alpha3, label, entity, row} of countries) {
        const base = [label, code, alpha3];
        asserted.push(...aliases('world-entity-alias', 'entity', entity, label, base));
        vocabulary.push(...aliases('world-entity-alias', 'entity', entity, label, names[code] ?? [])
            .filter(fact => !base.map(normalizeKey).includes(fact.alias)));
        for (const {attribute, read, unit} of fields) {
            const value = read(row);
            if (value) asserted.push({concept: 'world-attribute', entity, attribute, value, ...(unit && {unit})});
        }
    }
    for (const {attribute, label, aliases: forms} of [...fields, ...elementFields]) {
        vocabulary.push(...aliases('world-attribute-alias', 'attribute', attribute, label, [attribute, label, ...forms]));
    }
    const files = {'manifest.sop': encodeInterchangeSop(manifest, 'knowledge'), 'catalog.sop': encodeInterchangeSop(catalog, 'catalog'),
        'countries.sop': encodeInterchangeSop(serializeNativeFacts(asserted), 'knowledge'),
        'elements.sop': encodeInterchangeSop(serializeNativeFacts(elements.facts), 'knowledge'),
        'aliases.sop': encodeInterchangeSop(serializeNativeFacts(vocabulary), 'knowledge')};
    const archive = zipSync(Object.fromEntries(Object.entries(files).map(([file, text]) => [file, strToU8(text)])),
        {level: 9, mtime: new Date('2000-01-01T00:00:00Z')});
    const knowledge = await loadKnowledgeZip(archive);
    await mkdir(dirname(resolve(output)), {recursive: true});
    await writeFile(output, archive);
    return {output, countries: countries.length, elements: elements.items, facts: knowledge.entries.length, bytes: archive.length};
}

if (process.argv[1] === import.meta.filename)
    console.log(await buildFactualKnowledge(process.argv[2]));
