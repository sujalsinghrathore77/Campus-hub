import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
await build({entryPoints:['server/jobs/run-local.ts'],outfile:'.local-data/reminder-job.mjs',bundle:true,platform:'node',format:'esm'});
await import(pathToFileURL(process.cwd()+'/.local-data/reminder-job.mjs'));
