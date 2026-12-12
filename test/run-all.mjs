// Runs the engine, season and end-to-end tests (no browser needed).
import { spawn } from 'node:child_process';
const runs = [['test/engine-stats.mjs'], ['test/season-sim.mjs', '1'], ['test/integration.mjs']];
let failed = 0;
for (const args of runs) {
  const code = await new Promise(res => { const ch = spawn('node', args, { stdio: 'inherit' }); ch.on('close', res); });
  console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${args.join(' ')}`);
  if (code !== 0) failed++;
}
process.exit(failed ? 1 : 0);
