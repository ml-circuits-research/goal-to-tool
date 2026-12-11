// The compact dictionary retains original RDF identity without repeating prefixes.
import {createHash} from 'node:crypto';

export const dictionarySchema=`
    CREATE TABLE atom(id INTEGER PRIMARY KEY,value TEXT NOT NULL UNIQUE);
    CREATE TABLE term(id INTEGER PRIMARY KEY,kind INTEGER NOT NULL,a INTEGER,b INTEGER,c INTEGER,lexical TEXT);
    CREATE TABLE term_key(digest BLOB NOT NULL,term INTEGER NOT NULL,PRIMARY KEY(digest,term)) WITHOUT ROWID;
`;

const shortHash=value=>createHash('sha256').update(value).digest().subarray(0,16);
const cacheSize=65536;
export const losslessText=value=>value.includes('\0')?Buffer.from(value):value;

export function createRdfDictionary(db,source){
    const getAtom=db.prepare('SELECT id FROM atom WHERE value=?');
    const putAtom=db.prepare('INSERT INTO atom(value) VALUES(?)');
    const atomValue=db.prepare('SELECT value FROM atom WHERE id=?');
    const getTerm=db.prepare('SELECT kind,a,b,c,lexical FROM term WHERE id=?');
    const matchTerm=db.prepare(`SELECT t.id FROM term_key k JOIN term t ON t.id=k.term WHERE k.digest=?
        AND t.kind=? AND t.a IS ? AND t.b IS ? AND t.c IS ? AND t.lexical IS ?`);
    const putTerm=db.prepare('INSERT INTO term(kind,a,b,c,lexical) VALUES(?,?,?,?,?)');
    const putKey=db.prepare('INSERT INTO term_key VALUES(?,?)');
    const memo=new Map(), atoms=new Map();
    let terms=0;
    function atom(value,add){
        let id=atoms.get(value);
        if(id!==undefined)return id;
        id=getAtom.get(value)?.id;
        if(id===undefined&&!add)return undefined;
        id??=Number(putAtom.run(value).lastInsertRowid);
        if(atoms.size<cacheSize)atoms.set(value,id);
        return id;
    }

    function resolve(term,add){
        let packed;
        switch(term[0]){
            case 'iri':{
                const value=term[1], cut=Math.max(value.lastIndexOf('/'),value.lastIndexOf('#'),value.lastIndexOf(':'))+1;
                const prefix=atom(value.slice(0,cut),add);
                if(prefix===undefined)return undefined;
                packed=[1,prefix,null,null,value.slice(cut)];
                break;
            }
            case 'blank':
                if(term.length===3&&term[1]!==source.identity)return undefined;
                packed=[2,null,null,null,term.at(-1)];
                break;
            case 'literal':{
                const datatype=resolve(['iri',term[2]],add);
                const language=term[3]?atom(term[3],add):null;
                if(datatype===undefined||language===undefined)return undefined;
                packed=[3,datatype,language,null,losslessText(term[1])];
                break;
            }
            case 'quoted':{
                const parts=term.slice(1).map(value=>resolve(value,add));
                if(parts.some(value=>value===undefined))return undefined;
                packed=[4,...parts,null];
                break;
            }
            default: throw Error('Invalid stored RDF term');
        }
        const key=JSON.stringify(packed);
        if(memo.has(key))return memo.get(key);
        const digest=shortHash(key);
        // Hash equality only selects a bucket. Native SQL verifies all identity
        // columns, preserving even a genuine digest collision as another term.
        let id=matchTerm.get(digest,...packed)?.id;
        if(id===undefined&&!add)return undefined;
        if(id===undefined){
            id=Number(putTerm.run(...packed).lastInsertRowid);
            putKey.run(digest,id);
            terms++;
        }
        memo.set(key,id);
        if(memo.size>cacheSize)memo.delete(memo.keys().next().value);
        return id;
    }

    function unpack(id){
        if(!Number.isSafeInteger(id)||id<1)throw Error('Invalid RDF term index');
        const row=getTerm.get(id);
        if(!row)throw Error('Missing RDF term index');
        const {kind,a,b,c,lexical}=row;
        switch(kind){
            case 1:return ['iri',atomValue.get(a).value+lexical];
            case 2:return ['blank',source.identity,lexical];
            case 3:{
                const language=b===null?'':atomValue.get(b).value;
                return ['literal',typeof lexical==='string'?lexical:Buffer.from(lexical).toString('utf8'),unpack(a)[1],language,language];
            }
            case 4:return ['quoted',unpack(a),unpack(b),unpack(c)];
            default:throw Error('Invalid RDF term kind');
        }
    }

    return {
        intern:term=>resolve(term,true),
        find:term=>resolve(term,false),
        unpack,
        get terms(){return terms;}
    };
}
