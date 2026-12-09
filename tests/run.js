/**
 * 纯逻辑测试：编译 src/bookkeeping 下的 .ts（不含 .tsx），在 Node 里跑断言。
 *
 *   npm test
 *
 * 不依赖浏览器、不依赖正在运行的服务、不碰 data/ 里的真实数据。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const buildDir = path.join(__dirname, '.build');

fs.rmSync(buildDir, { recursive: true, force: true });

console.log('› 编译 src/bookkeeping …');
// 直接用项目内的 tsc，避开 npx / shell，跨平台也干净
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const compile = spawnSync(process.execPath, [tsc, '-p', path.join(__dirname, 'tsconfig.json')], {
  cwd: root,
  stdio: 'inherit',
});
if (compile.status !== 0) {
  console.error('✗ 编译失败');
  process.exit(1);
}

const { runAll } = require('./logic.test.cjs');
const failures = runAll(path.join(buildDir, 'bookkeeping'));

if (failures > 0) {
  console.error(`\n✗ ${failures} 项失败`);
  process.exit(1);
}
console.log('\n✓ 全部通过');
