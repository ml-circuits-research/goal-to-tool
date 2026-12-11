import {openReadonlySqliteDriver} from '../../skills/schema-vocabulary/browser.mjs';
import {readPropertyVocabulary} from './read.mjs';

export async function openBrowserPropertyVocabulary({expectedRelease,...options}={}){
    const db=await openReadonlySqliteDriver({...options,maxDatabaseBytes:options.maxDatabaseBytes??128*1024*1024});
    try{return readPropertyVocabulary(db,{expectedRelease});}
    catch(error){db.close();throw error;}
}
