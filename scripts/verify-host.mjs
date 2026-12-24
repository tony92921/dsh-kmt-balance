import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const runtimeDir = 'C:/Users/liangzicong/AppData/Local/Programs/DeepSeek Harness/resources/app.asar/dsh';
const anchor = path.join(runtimeDir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json');
const req = createRequire(anchor);

async function main() {
  try {
    const resolved = req.resolve('@deepseek-ai/dsh-typert-protocol');
    console.log('RESOLVED typert-protocol =>', resolved);
  } catch (e) {
    console.error('RESOLVE FAILED:', e.message);
    process.exitCode = 1;
  }

  const plugin = 'C:/Users/liangzicong/.dsh/profiles/desktop/node_modules/dsh-kmt-balance/lib/index.js';
  try {
    const mod = await import(pathToFileURL(plugin).href);
    console.log('MODULE KEYS:', Object.keys(mod).join(', '));
    console.log('NAME:', mod.name, '| INJECT:', JSON.stringify(mod.inject));
    console.log('APPLY TYPE:', typeof mod.apply);
    console.log('BALANCE_SERVICE:', mod.BALANCE_SERVICE, '| BalanceService:', typeof mod.BalanceService);
  } catch (e) {
    console.error('PLUGIN IMPORT FAILED:', e.stack || e.message);
    process.exitCode = 1;
  }
}

main();
