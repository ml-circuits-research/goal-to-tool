/** Read-only local static server for the browser demonstration. */
import {createServer} from 'node:http';
import {readFile,realpath,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
const port=Number(process.argv[2]??8080);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Port must be between 1 and 65535');
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.sop':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8'};
createServer(async(request,response)=>{
 try{
  if(request.method!=='GET'&&request.method!=='HEAD'){response.writeHead(405,{Allow:'GET, HEAD'});response.end();return;}
  const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
  if(pathname==='/'){response.writeHead(302,{Location:'/browser/index.html'});response.end();return;}
  let target=resolve(root,'.'+pathname);
  if(!target.startsWith(root+sep))throw Error('Outside project');
  if((await stat(target)).isDirectory())target=resolve(target,'index.html');
  target=await realpath(target);if(!target.startsWith(root+sep))throw Error('Outside project');
  const data=await readFile(target);
  response.writeHead(200,{'Content-Type':types[extname(target)]??'application/octet-stream','Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  response.end(request.method==='HEAD'?undefined:data);
 }catch{response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});response.end('Not found');}
}).listen(port,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+port+'/browser/index.html'));
