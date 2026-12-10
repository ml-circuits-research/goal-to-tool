import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {defaultTools,buildToolCatalog} from '../tools/default/index.mjs';
import {schemasText,loadCatalog} from '../lib/contracts.mjs';
import {conversationWorkspaceSchemas} from '../tools/default/conversation-workspace.mjs';
import {loadToolBindings} from '../tools/tool-bindings.mjs';

export async function buildDefaultFiles(){
 const root=fileURLToPath(new URL('../',import.meta.url)),compiled=buildToolCatalog(defaultTools),catalog=loadCatalog(compiled.catalogText);
 loadToolBindings(compiled.bindingText,{catalog});
 await mkdir(resolve(root,'catalog/default'),{recursive:true});await mkdir(resolve(root,'docs/default-tools'),{recursive:true});
 for(const [name,text]of Object.entries({tools:compiled.catalogText,bindings:compiled.bindingText,interpretation:compiled.interpretationText,knowledge:compiled.knowledgeText,manifest:compiled.manifestText,schema:compiled.schemaText,'conversation-schema':schemasText(conversationWorkspaceSchemas,'conversation_schema_')}))await writeFile(resolve(root,'catalog/default/'+name+'.sop'),text);
 const groups=new Map();for(const tool of defaultTools){const list=groups.get(tool.family)??[];list.push(tool);groups.set(tool.family,list);}
 let doc='# Catalog of 100 default tools\n\nThis index comes from the tool definitions used at runtime. The [default catalog](../../catalog/default) contains contracts, bindings, and knowledge. The `tools.sop` file defines each argument schema. The tool family guides explain the algorithms and their limits.\n\n';
 doc+='| Family | Tools |\n|---|---:|\n'+[...groups].map(([name,list])=>'| '+name+' | '+list.length+' |').join('\n')+'\n\n';
 for(const [family,list]of groups){doc+='## '+family+'\n\n| Tool | Operation | Prerequisites supplied by other tools |\n|---|---|---|\n';for(const tool of list)doc+='| `'+tool.name+'` | '+tool.description.replaceAll('|',' / ')+' | '+((tool.dependencies??[]).map(dep=>'`'+dep.tool+'`'+(dep.allowPartial?' (accepts partial progress)':'')).join(', ')||'Arguments and declared context')+' |\n';doc+='\n';}
 await writeFile(resolve(root,'docs/default-tools/catalog-index.md'),doc);
 return {tools:catalog.tools.length,catalogBytes:new TextEncoder().encode(compiled.catalogText).length,bindingBytes:new TextEncoder().encode(compiled.bindingText).length};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(await buildDefaultFiles());
