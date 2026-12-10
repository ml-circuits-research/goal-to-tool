import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {openCatalogFactStore} from './store.mjs';

export function openNodeCatalogFacts(path,source) {
    const db=new DatabaseSync(path instanceof URL?fileURLToPath(path):path,{readOnly:true});
    try {return openCatalogFactStore(db,source);}
    catch(error) {db.close();throw error;}
}
