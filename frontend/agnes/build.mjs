import {build} from 'esbuild';
await build({entryPoints:['frontend/agnes/main.jsx'],bundle:true,minify:true,format:'esm',outfile:'agnes/app.js',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
