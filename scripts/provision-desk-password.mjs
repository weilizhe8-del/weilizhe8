import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeCredential } from '../worker/password-key.js';

const owner = process.argv[2]?.trim().toLowerCase();
const password = readFileSync(0, 'utf8');
if (!owner || !/^[^\s@]+@[^\s@]+$/.test(owner) || password.length < 12 || password.length > 128 || /[\r\n]/.test(password)) {
  throw new Error('邮箱或密码长度无效');
}
const project = fileURLToPath(new URL('../', import.meta.url));
const cli = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const result = spawnSync(process.execPath, [cli, 'secret', 'put', 'DESK_CREDENTIAL', '--name', 'weilizhe8'], {
  cwd: project, input: JSON.stringify(makeCredential(owner, password)),
  stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true
});
process.exitCode = result.status ?? 1;
