/** Persistent indexed fact repository. Fact bytes and HTTP messages are SOP, not JSON. */
import {DatabaseSync} from 'node:sqlite';
import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {normalizeFact,validateFact} from './contracts.mjs';
import {parseContext,makeObservation,parseObservation} from './observations.mjs';
import {stableKey,isGround,matchRecord} from './terms.mjs';
import {createHash,randomUUID} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
export async function openSqliteFactStore({path,catalog,source='knowledge',clock=()=>Date.now()}){
 if(typeof path!=='string'||!path||typeof source!=='string'||!source||typeof clock!=='function')throw new TypeError('Store path, source and clock are required');
 if(path!==':memory:')await mkdir(dirname(path),{recursive:true});const db=new DatabaseSync(path);let closed=false;
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value INTEGER NOT NULL); INSERT OR IGNORE INTO metadata VALUES (\'generation\',0); CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY, identity TEXT UNIQUE NOT NULL, concept TEXT NOT NULL, sop TEXT NOT NULL, observed_at REAL, source TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_facts_concept ON facts(concept,id); CREATE TABLE IF NOT EXISTS roles (fact_id INTEGER NOT NULL REFERENCES facts(id) ON DELETE CASCADE, role TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(fact_id,role)); CREATE INDEX IF NOT EXISTS idx_roles_lookup ON roles(role,value,fact_id);');
 db.prepare('INSERT OR IGNORE INTO metadata(name,value) VALUES (\'store-id\',?)').run(randomUUID());const storeId=String(db.prepare('SELECT value FROM metadata WHERE name=\'store-id\'').get().value);
 const initialTime=clock();if(!Number.isFinite(initialTime)||initialTime<0){db.close();throw new TypeError('Invalid repository clock');}db.prepare('INSERT OR IGNORE INTO metadata(name,value) VALUES (\'generation-time\',?)').run(initialTime);
 const assertOpen=()=>{if(closed)throw new Error('Fact store is closed');};
 const generation=()=>Number(db.prepare('SELECT value FROM metadata WHERE name=\'generation\'').get().value);
 const identity=fact=>{const definition=catalog.facts.get(fact.concept);return definition.mode!=='receipt'&&definition.keys.length?stableKey([fact.concept,...definition.keys.map(key=>fact[key])]):stableKey(fact);};
 const factText=fact=>makeObservation({operation:'stored_fact',tool:'knowledge.store',outcome:'known',facts:[fact]});
 const decode=row=>{const fact=parseObservation(row.sop).facts[0];validateFact(fact,catalog);return {id:'stored_'+row.id,fact,observedAt:row.observed_at,source:row.source};};
 async function importFacts(facts,{observedAt=null,source:origin=source}={}){
  assertOpen();if(!(observedAt===null||(Number.isFinite(observedAt)&&observedAt>=0))||typeof origin!=='string'||!origin)throw new TypeError('Invalid import metadata');
  const incoming=[...new Map(facts.map(normalizeFact).map(fact=>[stableKey(fact),fact])).values()],identities=new Map();
  for(const fact of incoming){validateFact(fact,catalog);const key=identity(fact),prior=identities.get(key);if(prior!==undefined&&prior!==stableKey(fact))throw new TypeError('Conflicting imported state identities');identities.set(key,stableKey(fact));}
  const upsert=db.prepare('INSERT INTO facts(identity,concept,sop,observed_at,source) VALUES (?,?,?,?,?) ON CONFLICT(identity) DO UPDATE SET concept=excluded.concept,sop=excluded.sop,observed_at=excluded.observed_at,source=excluded.source RETURNING id'),remove=db.prepare('DELETE FROM roles WHERE fact_id=?'),insert=db.prepare('INSERT INTO roles(fact_id,role,value) VALUES (?,?,?)');
  const committedAt=clock();if(!Number.isFinite(committedAt)||committedAt<0)throw new TypeError('Invalid repository clock');db.exec('BEGIN IMMEDIATE');try{
   for(const fact of incoming){const id=upsert.get(identity(fact),fact.concept,factText(fact),observedAt,origin).id;remove.run(id);for(const [role,value]of Object.entries(fact))insert.run(id,role,stableKey(value));}
   if(incoming.length){db.exec('UPDATE metadata SET value=value+1 WHERE name=\'generation\'');db.prepare('UPDATE metadata SET value=? WHERE name=\'generation-time\'').run(committedAt);}db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return {imported:incoming.length,generation:generation(),source};
 }
 function queryParts(pattern){
  const wanted=normalizeFact(pattern);validateFact(wanted,catalog,{partial:true,variablesAllowed:true});
  const filters=['f.concept=?'],params=[wanted.concept];
  const keys=catalog.facts.get(wanted.concept).keys;if(keys.length&&keys.every(key=>Object.hasOwn(wanted,key)&&isGround(wanted[key]))&&catalog.facts.get(wanted.concept).mode!=='receipt'){filters.push('f.identity=?');params.push(identity(wanted));}
  for(const [role,value]of Object.entries(wanted))if(role!=='concept'&&isGround(value)){filters.push('f.id IN (SELECT fact_id FROM roles INDEXED BY idx_roles_lookup WHERE role=? AND value=?)');params.push(role,stableKey(value));}
  return {wanted,where:filters.join(' AND '),params};
 }
 async function query(pattern,{limit=100,cursor=null,snapshot=null}={}){
  assertOpen();if(!Number.isSafeInteger(limit)||limit<1||limit>10000)throw new TypeError('Query page limit must be 1..10000');
  const {wanted,where,params}=queryParts(pattern),signature=hash(stableKey(wanted));db.exec('BEGIN');try{const current=generation(),currentSnapshot=storeId+':'+current;let after=0;
  if(snapshot!==null&&snapshot!==currentSnapshot){const error=new Error('Store snapshot changed');error.code='stale_cursor';throw error;}
  if(cursor!==null){if(typeof cursor!=='string')throw new TypeError('Invalid store cursor');const [owner,version,last,queryKey,...extra]=cursor.split(':');if(extra.length||owner!==storeId||!/^\d+$/.test(version)||!/^\d+$/.test(last)||queryKey!==signature)throw new TypeError('Cursor does not belong to this query');if(Number(version)!==current){const error=new Error('Store changed between query pages');error.code='stale_cursor';throw error;}after=Number(last);if(!Number.isSafeInteger(after))throw new TypeError('Invalid cursor position');}
  // Exact bound-role filters are SQL indexed. Variable equalities are checked by the symbolic matcher.
  const rows=db.prepare('SELECT f.* FROM facts f WHERE '+where+' AND f.id>? ORDER BY f.id').iterate(...params,after),records=[];let last=after,examined=0,hasMore=false;
  for(const row of rows){examined++;const decoded=decode(row);if(!matchRecord(wanted,decoded.fact,new Map())){last=Number(row.id);continue;}if(records.length===limit){hasMore=true;break;}records.push(decoded);last=Number(row.id);}
  const nextCursor=hasMore?storeId+':'+current+':'+last+':'+signature:null,observedAt=Number(db.prepare('SELECT value FROM metadata WHERE name=\'generation-time\'').get().value);db.exec('COMMIT');return {records,generation:current,source,complete:!hasMore,cursor:nextCursor,nextCursor,snapshot:currentSnapshot,observedAt,from:after,examined};
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
 async function explain(pattern){assertOpen();const {where,params}=queryParts(pattern);return db.prepare('EXPLAIN QUERY PLAN SELECT f.id FROM facts f WHERE '+where).all(...params).map(row=>row.detail);}
 return {query,explain,importFacts,importSop:(text,options)=>importFacts(parseContext(text),options),info:async()=>{assertOpen();return {backend:'sqlite',generation:generation(),count:Number(db.prepare('SELECT COUNT(*) AS count FROM facts').get().count),source};},close:async()=>{if(!closed){db.close();closed=true;}}};
}
