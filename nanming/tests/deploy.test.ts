import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tools', 'deploy.sh');
const run = (env: Record<string, string>, cwdRoot = ROOT) => {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NM_DEPLOY')));
  return spawnSync('bash', [path.join(cwdRoot, 'tools', 'deploy.sh')], { env: { ...clean, ...env }, encoding: 'utf8' });
};
/** 临时目录里放一份脚本与假 dist/，避免碰真正的构建产物 */
function sandbox(indexHtml = '<html></html>') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-deploy-'));
  fs.mkdirSync(path.join(d, 'tools')); fs.mkdirSync(path.join(d, 'dist', 'assets'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(d, 'tools', 'deploy.sh'));
  fs.writeFileSync(path.join(d, 'dist', 'index.html'), indexHtml);
  fs.writeFileSync(path.join(d, 'dist', 'sw.js'), '');
  return d;
}

describe('C5-2 部署脚本', () => {
  it('C5-2 语法正确', () => {
    expect(spawnSync('bash', ['-n', SCRIPT]).status).toBe(0);
  });

  it('C5-2 服务器地址与目录必须从环境变量给出，缺了立即退出、不构建', () => {
    const r = run({});
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/NM_DEPLOY_HOST/);
    const r2 = run({ NM_DEPLOY_HOST: 'u@h' });
    expect(r2.status).not.toBe(0);
    expect(r2.stderr).toMatch(/NM_DEPLOY_PATH/);
  });

  it('C5-2 先传带哈希的 assets，再传入口页；默认不删旧资源', () => {
    const d = sandbox();
    const r = run({ NM_DEPLOY_HOST: 'u@h', NM_DEPLOY_PATH: '/srv/nm/', NM_SKIP_BUILD: '1', NM_DEPLOY_DRY_RUN: '1' }, d);
    expect(r.status, r.stderr).toBe(0);
    const lines = r.stdout.split('\n').map(l => l.trim()).filter(l => l.startsWith('rsync'));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/dist\/assets\/ u@h:\/srv\/nm\/assets\//);
    expect(lines[1]).toMatch(/dist\/ u@h:\/srv\/nm\/$/);
    expect(r.stdout).not.toMatch(/--delete/);
    expect(run({ NM_DEPLOY_HOST: 'u@h', NM_DEPLOY_PATH: '/srv/nm', NM_SKIP_BUILD: '1', NM_DEPLOY_DRY_RUN: '1', NM_DEPLOY_PRUNE: '1' }, d).stdout).toMatch(/--delete-after/);
    fs.rmSync(d, { recursive: true, force: true });
  });

  it('C5-1 产物仍带开发跳转时拒绝上传', () => {
    const d = sandbox('<script data-dev-entry>location.replace("dist/")</script>');
    const r = run({ NM_DEPLOY_HOST: 'u@h', NM_DEPLOY_PATH: '/srv/nm', NM_SKIP_BUILD: '1', NM_DEPLOY_DRY_RUN: '1' }, d);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/开发跳转/);
    fs.rmSync(d, { recursive: true, force: true });
  });
});

describe('C5-3 nginx 示例', () => {
  const conf = fs.readFileSync(path.join(ROOT, 'Docs', '上线改造', 'nginx.conf.example'), 'utf8');
  it('C5-3 gzip 与 brotli、HTTP/2、只走 HTTPS', () => {
    expect(conf).toMatch(/gzip on;/);
    expect(conf).toMatch(/brotli on;/);
    expect(conf).toMatch(/listen 443 ssl;/);
    expect(conf).toMatch(/http2 on;/);
    expect(conf).toMatch(/return 301 https:\/\//);
  });
  it('C5-3 assets 一年且不可变；index.html 与 sw.js 不缓存', () => {
    expect(conf).toMatch(/location [^{]*assets\/[^{]*\{[^}]*max-age=31536000, immutable/);
    expect(conf).toMatch(/location = \/sw\.js[^{]*\{[^}]*no-cache/);
    expect(conf).toMatch(/index\.html[^{]*\{[^}]*no-cache/);
    expect(conf).toMatch(/application\/manifest\+json/);
  });
});
