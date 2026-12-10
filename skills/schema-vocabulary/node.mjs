import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {makeVocabularyReader} from './read.mjs';

export function openNodeSchemaVocabulary(path) {
    const db=new DatabaseSync(path instanceof URL?fileURLToPath(path):path,{readOnly:true});
    try {return makeVocabularyReader(db);}
    catch(error) {db.close();throw error;}
}
