import { spawn } from 'node:child_process';
import electron from 'electron';
import { fileURLToPath } from 'node:url';

const child = spawn(electron, [...process.argv.slice(2), fileURLToPath(new URL('./build/app', import.meta.url))], { stdio: 'inherit' });
child.once('exit', code => { process.exitCode = code ?? 1; });
