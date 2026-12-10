import {openReadonlySqliteDriver} from '../schema-vocabulary/browser.mjs';
import {openCatalogFactStore} from './store.mjs';

export async function openBrowserCatalogFacts(options,source) {
    const driver=await openReadonlySqliteDriver({...options,maxDatabaseBytes:32*1024*1024});
    try {return openCatalogFactStore(driver,source);}
    catch(error) {driver.close();throw error;}
}
export {catalogFactSources} from './sources.mjs';
