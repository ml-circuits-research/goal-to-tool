import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {defaultTools,buildToolCatalog} from '../src/default-tools/index.mjs';
import {schemasText,loadCatalog} from '../src/contracts.mjs';
import {conversationWorkspaceSchemas} from '../src/default-tools/conversation-workspace.mjs';
import {loadToolBindings} from '../src/tool-bindings.mjs';

export async function buildDefaultFiles(){
 const root=fileURLToPath(new URL('../',import.meta.url)),compiled=buildToolCatalog(defaultTools),catalog=loadCatalog(compiled.catalogText);
 loadToolBindings(compiled.bindingText,{catalog});
 await mkdir(resolve(root,'catalog/default'),{recursive:true});await mkdir(resolve(root,'docs/default-tools'),{recursive:true});
 for(const [name,text]of Object.entries({tools:compiled.catalogText,bindings:compiled.bindingText,interpretation:compiled.interpretationText,knowledge:compiled.knowledgeText,manifest:compiled.manifestText,schema:compiled.schemaText,'conversation-schema':schemasText(conversationWorkspaceSchemas,'conversation_schema_')}))await writeFile(resolve(root,'catalog/default/'+name+'.sop'),text);
 const groups=new Map();for(const tool of defaultTools){const list=groups.get(tool.family)??[];list.push(tool);groups.set(tool.family,list);}
 let doc='# Catalogul celor 100 de tooluri\n\nAcest index este generat din descrierile executate. Contractele, bindingurile și cunoașterea sunt în [catalog/default](../../catalog/default). Schemele fiecărui argument sunt în tools.sop; sensul algoritmilor și limitele sunt în ghidurile familiei.\n\n';
 doc+='| Familie | Tooluri |\n|---|---:|\n'+[...groups].map(([name,list])=>'| '+name+' | '+list.length+' |').join('\n')+'\n\n';
 for(const [family,list]of groups){doc+='## '+family+'\n\n| Tool | Operație | Premise produse de alte tooluri |\n|---|---|---|\n';for(const tool of list)doc+='| `'+tool.name+'` | '+tool.description.replaceAll('|',' / ')+' | '+((tool.dependencies??[]).map(dep=>'`'+dep.tool+'`'+(dep.allowPartial?' (acceptă progres parțial)':'')).join(', ')||'Argumente și context declarat')+' |\n';doc+='\n';}
 await writeFile(resolve(root,'docs/default-tools/catalog-index.md'),doc);
 return {tools:catalog.tools.length,catalogBytes:new TextEncoder().encode(compiled.catalogText).length,bindingBytes:new TextEncoder().encode(compiled.bindingText).length};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(await buildDefaultFiles());
