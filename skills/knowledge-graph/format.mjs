export const publisher='https://deepgraphlearning.github.io/project/wikidata5m';
export const graphUrl='https://dl.dropboxusercontent.com/s/563omb11cxaqr83/wikidata5m_all_triplet.txt.gz';
export const aliasRevision='6b2b09672129e280c0c9da97ab58154e9d535e6b';
export const format='wikidata5m-local-1';
export const aliases=[['Q','wikidata5m_entity.txt'],['P','wikidata5m_relation.txt']];
const keyPattern=/^[QP][1-9]\d{0,14}$/u;

export function graphNumber(id,kind) {
    if(typeof id!=='string'||id[0]!==kind||!keyPattern.test(id))return null;
    return Number(id.slice(1));
}

export function parseTriple(line,row) {
    const fields=line.split('\t');
    const values=fields.map((id,index)=>graphNumber(id,index===1?'P':'Q'));
    if(fields.length!==3||values.some(value=>value===null))throw Error('Invalid graph triple at row '+row);
    return values;
}

export function parseAliases(line,row,kind) {
    const [owner,...labels]=line.split('\t');
    const id=graphNumber(owner,kind);
    if(id===null)throw Error('Invalid '+kind+' alias row '+row);
    return {id,labels};
}

export const normalizeAlias=value=>value.normalize('NFC').trim().toLowerCase().replace(/[’‘]/gu,"'").replace(/\s+/gu,' ');
