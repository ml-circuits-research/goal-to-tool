import {DatabaseSync} from 'node:sqlite';
import {propertyId} from './wires.mjs';

import {predicates,normalize,readPropertyVocabulary} from './read.mjs';
export {releaseFormat,predicates,normalize} from './read.mjs';

const lexicalRoles=new Map([[predicates.label,'label'],[predicates.alias,'alias'],[predicates.description,'description']]);
export function projectBindings(source,binding){
    if(source==='vocabulary'){
        if(binding.predicate?.type!=='uri'||!binding.object)throw Error('Incomplete vocabulary triple');
        return [[binding.predicate.value,binding.object]];
    }
    if(source==='direct-claims'){
        if(binding.directClaim?.type!=='uri')throw Error('Invalid source directClaim');
        return [[predicates.directClaim,binding.directClaim]];
    }
    if(source!=='properties'||binding.datatype?.type!=='uri')throw Error('Invalid property description binding');
    return Object.entries(binding).filter(([role])=>role!=='property').map(([role,term])=>{
        if(!Object.hasOwn(predicates,role)||!['label','description','datatype','equivalent'].includes(role))
            throw Error('Unexpected property description column '+role);
        return [predicates[role],term];
    });
}

export function prepareIndex(db){
    db.exec(`PRAGMA foreign_keys=ON;
        CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE sources(id INTEGER PRIMARY KEY, descriptor TEXT NOT NULL);
        CREATE TABLE properties(id INTEGER PRIMARY KEY, iri TEXT NOT NULL UNIQUE, short TEXT NOT NULL UNIQUE);
        CREATE TABLE bindings(source INTEGER NOT NULL REFERENCES sources, ordinal INTEGER NOT NULL,
            property INTEGER NOT NULL REFERENCES properties, binding TEXT NOT NULL, PRIMARY KEY(source,ordinal)) WITHOUT ROWID;
        CREATE INDEX binding_by_property ON bindings(property,source,ordinal);
        CREATE TABLE statements(property INTEGER NOT NULL REFERENCES properties, predicate TEXT NOT NULL,
            value TEXT NOT NULL, kind TEXT NOT NULL, language TEXT, datatype TEXT,
            source INTEGER NOT NULL, ordinal INTEGER NOT NULL, FOREIGN KEY(source,ordinal) REFERENCES bindings(source,ordinal));
        CREATE INDEX forward_statement ON statements(property,predicate,source,ordinal);
        CREATE INDEX reverse_statement ON statements(predicate,value,kind,property);
        CREATE TABLE lexical(id INTEGER PRIMARY KEY, property INTEGER NOT NULL REFERENCES properties,
            role TEXT NOT NULL, term TEXT NOT NULL, key TEXT NOT NULL, source INTEGER NOT NULL, ordinal INTEGER NOT NULL,
            UNIQUE(property,role,term), FOREIGN KEY(source,ordinal) REFERENCES bindings(source,ordinal));
        CREATE INDEX lexical_exact ON lexical(key,role,property);
        CREATE TABLE tokens(token TEXT NOT NULL, role TEXT NOT NULL, property INTEGER NOT NULL REFERENCES properties,
            lexical INTEGER NOT NULL REFERENCES lexical, PRIMARY KEY(token,role,property)) WITHOUT ROWID;`);
    const saveSource=db.prepare('INSERT INTO sources VALUES (?,?)');
    const saveProperty=db.prepare('INSERT OR IGNORE INTO properties(iri,short) VALUES (?,?)');
    const findProperty=db.prepare('SELECT id FROM properties WHERE iri=?');
    const saveBinding=db.prepare('INSERT INTO bindings VALUES (?,?,?,?)');
    const saveStatement=db.prepare('INSERT INTO statements VALUES (?,?,?,?,?,?,?,?)');
    const saveLexical=db.prepare('INSERT OR IGNORE INTO lexical(property,role,term,key,source,ordinal) VALUES (?,?,?,?,?,?) RETURNING id');
    const saveToken=db.prepare('INSERT OR IGNORE INTO tokens VALUES (?,?,?,?)');
    function insert(sourceId,source,ordinal,binding){
        const iri=binding.property.value;
        if(!propertyId(iri))throw Error('Unverified property IRI');
        saveProperty.run(iri,iri.split('/').at(-1));
        const {id}=findProperty.get(iri);
        saveBinding.run(sourceId,ordinal,id,JSON.stringify(binding));
        for(const [predicate,term] of projectBindings(source,binding)){
            saveStatement.run(id,predicate,term.value,term.type,term['xml:lang']??null,term.datatype??null,sourceId,ordinal);
            const role=lexicalRoles.get(predicate);
            if(!role||term.type!=='literal'||term['xml:lang']&&term['xml:lang']!=='en')continue;
            const normalized=normalize(term.value);
            if(!normalized)continue;
            const saved=saveLexical.get(id,role,term.value,normalized,sourceId,ordinal);
            if(saved)for(const token of new Set(normalized.split(' ')))saveToken.run(token,role,id,saved.id);
        }
    }
    return {insert,addSource:(id,descriptor)=>saveSource.run(id,JSON.stringify(descriptor))};
}

export function openPropertyVocabulary(path,options){
    const db=new DatabaseSync(path,{readOnly:true});
    try{return readPropertyVocabulary(db,options);}
    catch(error){db.close();throw error;}
}
