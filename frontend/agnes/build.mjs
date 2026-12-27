import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const workbenchUrl = process.env.KERNELBENCH_WORKBENCH_URL || 'http://127.0.0.1:4174/workbench/';
await build({entryPoints:['frontend/agnes/main.jsx'],bundle:true,minify:true,format:'esm',outfile:'agnes/app.js',jsx:'automatic',external:['/_astro/*'],define:{'process.env.NODE_ENV':'"production"',__WORKBENCH_URL__:JSON.stringify(workbenchUrl)}});
const version=createHash('sha256').update(await readFile('agnes/app.js')).update(await readFile('agnes/app.css')).digest('hex').slice(0,12);
const html=(await readFile('agnes/index.html','utf8')).replace(/\/agnes\/app\.(js|css)(?:\?v=[a-f0-9]+)?/g,(_,extension)=>`/agnes/app.${extension}?v=${version}`);
await writeFile('agnes/index.html',html);
