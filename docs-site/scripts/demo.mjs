import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';

const root = new URL('../',import.meta.url);
loadEnvFile(fileURLToPath(new URL('.env.demo',root)));
const executable = fileURLToPath(new URL('node_modules/next/dist/bin/next',root));
const server = spawn(process.execPath,[executable,'dev','--hostname','127.0.0.1','--port','3002'],{
  cwd:fileURLToPath(root),stdio:'inherit',
});
server.once('exit',code=>{process.exitCode=code ?? 1;});
