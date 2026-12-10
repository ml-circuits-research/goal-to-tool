import {sha256} from '../../knowledge/sha256.mjs';
import {isRecord} from '../../tools/default/reasoning-common.mjs';

const sources = new WeakSet();
const token = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}$/u.test(value);
const label = value => typeof value === 'string' && value.trim() && value.length <= 160 &&
    !/[\u0000-\u001f\u007f]/u.test(value);
export const name = value => value.normalize('NFC').trim().toLowerCase();

export function accepts(type, value) {
    if (type === 'integer') return Number.isSafeInteger(value);
    if (type === 'boolean') return typeof value === 'boolean';
    return label(value) && (type === 'text' || validDate(value));
}

function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
    const date = new Date(value+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

export async function createTableSource({id,title,record,identity,columns,rows}={}) {
    if (!token(id)||!label(title)||!label(record)||!Array.isArray(columns)||!columns.length||
        columns.length>24||!Array.isArray(rows)||rows.length>256)
        throw new TypeError('Invalid or unbounded table source');
    const columnIds=new Set(), owners=new Map();
    const schema=columns.map(({id,label:heading,type,terms=[],access='public',bind=false,clarify=false})=>{
        if (!token(id)||!label(heading)||!['text','integer','date','boolean'].includes(type)||
            !Array.isArray(terms)||terms.length>8||!terms.every(label)||columnIds.has(id)||
            !['public','private'].includes(access)||typeof bind!=='boolean'||typeof clarify!=='boolean'||
            access==='private'&&(bind||clarify))
            throw new TypeError('Invalid table column');
        columnIds.add(id);
        const aliases=[...new Set([heading,...terms].map(name))];
        for(const alias of aliases) {
            if(owners.has(alias)) throw new TypeError('Ambiguous column name '+alias);
            owners.set(alias,id);
        }
        return Object.freeze({id,label:heading,type,aliases:Object.freeze(aliases),access,bind,clarify});
    });
    if (!schema.some(column=>column.id===identity&&column.type==='text'&&column.access==='public'))
        throw new TypeError('An explicit text identity column is required');
    const rowIds=new Set();
    const records=rows.map(({id,cells})=>{
        if (!token(id)||rowIds.has(id)||!isRecord(cells)||Object.keys(cells).length!==schema.length||
            schema.some(col=>!Object.hasOwn(cells,col.id)||!accepts(col.type,cells[col.id])))
            throw new TypeError('Invalid or incomplete table row');
        rowIds.add(id);
        return Object.freeze({id,cells:Object.freeze(Object.fromEntries(schema.map(col=>[col.id,cells[col.id]])))});
    });
    const body={id,title,record:name(record),identity,schema:Object.freeze(schema),rows:Object.freeze(records)};
    const version=await sha256(JSON.stringify(body));
    const table=Object.freeze({...body,version});
    sources.add(table);
    return table;
}

export const selectedTable = table => sources.has(table) ? table : null;
