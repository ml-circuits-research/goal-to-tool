import {openReadonlySqliteDriver} from '../schema-vocabulary/browser.mjs';
import {openCatalogFactStore} from './store.mjs';

export async function openBrowserCatalogFacts(options,source) {
    const driver=await openReadonlySqliteDriver(options);
    try {return openCatalogFactStore(driver,source);}
    catch(error) {driver.close();throw error;}
}
export {catalogFactSources} from './sources.mjs';
