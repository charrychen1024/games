import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
// @ts-ignore 构建插件是纯 JS
import { DEV_ENTRY_RE, stripDevEntry, precacheList, fillServiceWorker, serviceWorker, SW_REGISTER } from '../tools/vite-plugins.mjs';

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const inline = (attr: string) => new RegExp(`<script ${attr}>([\\s\\S]*?)</script>`).exec(html)![1];

describe('C5-1 开发入口跳转只在仓库根目录生效', () => {
  const run = (host: string, pathname: string) => {
    const replace = vi.fn();
    vm.runInNewContext(inline('data-dev-entry'), { location: { hostname: host, pathname, search: '?a', hash: '', replace } });
    return replace.mock.calls[0]?.[0] as string | undefined;
  };
  it('C5-1 GitHub Pages 上的仓库目录跳到 dist/', () => {
    expect(run('charrychen1024.github.io', '/games/nanming/')).toBe('dist/?a');
    expect(run('charrychen1024.github.io', '/games/nanming/index.html')).toBe('dist/?a');
  });
  it('C5-1 本机、局域网开发服务器与自有服务器根目录都不跳', () => {
    expect(run('localhost', '/')).toBeUndefined();
    expect(run('192.168.1.8', '/')).toBeUndefined();
    expect(run('nanming.example.com', '/')).toBeUndefined();
    expect(run('charrychen1024.github.io', '/games/nanming/dist/')).toBeUndefined();
  });
  it('C5-1 构建时整段删去跳转脚本，其余内容不动', () => {
    const plugin = stripDevEntry();
    expect(plugin.apply).toBe('build');
    const out = plugin.transformIndexHtml.handler(html);
    expect(out).not.toMatch(/data-dev-entry|location\.replace/);
    expect(out).toMatch(/id="nm-compat"/);
    expect(html).toMatch(DEV_ENTRY_RE);
  });
});

describe('C3-4 Service Worker', () => {
  it('C3-4 预取清单含入口页与带哈希资源，不含 sourcemap、sw.js 自身', () => {
    const list = precacheList('/nonexistent', ['index.html', 'assets/index-abc123.js', 'assets/index-abc123.js.map', 'assets/relief-NE0OJHYO.png', 'sw.js']);
    expect(list).toEqual(['./', 'assets/index-abc123.js', 'assets/relief-NE0OJHYO.png']);
  });
  it('C3-4 构建后填入清单与版本号；资源变了版本号跟着变', () => {
    const src = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
    expect(src).toMatch(/'__NM_VERSION__'/);
    const a = fillServiceWorker(src, ['./', 'assets/a-111111.js'], '<html>');
    const b = fillServiceWorker(src, ['./', 'assets/a-222222.js'], '<html>');
    expect(a).toMatch(/const PRECACHE = \["\.\/","assets\/a-111111\.js"\]/);
    expect(a).not.toMatch(/__NM_VERSION__/);
    expect(/const VERSION = "(\w+)"/.exec(a)![1]).not.toBe(/const VERSION = "(\w+)"/.exec(b)![1]);
  });
  it('C3-4 新版装好后不自行接管，等页面发 SKIP_WAITING', () => {
    const src = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
    const install = /addEventListener\('install'[\s\S]*?\n\}\);/.exec(src)![0];
    expect(install).not.toMatch(/skipWaiting/);
    expect(src).toMatch(/SKIP_WAITING[\s\S]*skipWaiting\(\)/);
  });
  it('C3-4 注册脚本只在构建时内联注入，不进首屏 JS，开发入口与 main.ts 都不注册', () => {
    const plugin = serviceWorker();
    expect(plugin.apply).toBe('build');
    expect(plugin.transformIndexHtml.handler('<body></body>')).toMatch(/id="nm-sw"[\s\S]*register\('\.\/sw\.js'/);
    expect(html).not.toMatch(/serviceWorker/);
    expect(fs.readFileSync(path.join(ROOT, 'src', 'main.ts'), 'utf8')).not.toMatch(/pwa|serviceWorker/);
  });

  it('C3-4 已有控制者时新装好的 SW 触发“有新版本”，首次安装不提示；pwa 封装能收到', async () => {
    const win = new EventTarget() as any, listeners: Record<string, () => void> = {};
    const mkSw = () => { const w: any = { state: 'installing', addEventListener: (_: string, f: () => void) => { w.onchange = f; }, postMessage: vi.fn() }; return w; };
    const boot = async (controller: unknown) => {
      const sw = mkSw();
      const reg: any = { waiting: null, installing: sw, addEventListener: vi.fn(), update: vi.fn(async () => {}) };
      const nav = { serviceWorker: { controller, register: vi.fn(async () => reg), addEventListener: vi.fn() } };
      win.addEventListener = ((orig) => (t: string, f: any) => { if (t === 'load') listeners.load = f; else orig.call(win, t, f); })(EventTarget.prototype.addEventListener);
      vm.runInNewContext(/<script id="nm-sw">([\s\S]*)<\/script>/.exec(SW_REGISTER)![1], { window: win, navigator: nav, location: { protocol: 'https:', reload: vi.fn() }, document: { addEventListener: vi.fn() }, Event, setTimeout });
      listeners.load(); await new Promise(r => setTimeout(r, 0));
      sw.state = 'installed'; sw.onchange();
      return win.NM_SW;
    };
    expect((await boot(null)).waiting).toBeNull();
    vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
    vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
    const { onUpdateReady } = await import('../src/ui/pwa');
    let fired = 0;
    onUpdateReady(() => fired++);
    const st = await boot({});
    expect(st.waiting).toBeTruthy();
    expect(fired).toBe(1);
    st.apply();
    expect(st.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    vi.stubGlobal('NM_SW', st);
    const { updateReady } = await import('../src/ui/pwa');
    expect(updateReady()).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('C3-5 Web App Manifest', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.webmanifest'), 'utf8'));
  it('C3-5 名称、横屏、深色主题、全屏', () => {
    expect(m.name).toMatch(/南明/);
    expect(m.short_name).toBe('南明');
    expect(m.orientation).toBe('landscape');
    expect(m.display).toBe('fullscreen');
    expect(m.theme_color).toBe('#0f0c09');
    expect(m.start_url).toBe('./');
  });
  it('C3-5 192 与 512 像素图标都在，尺寸与声明一致', () => {
    for (const ic of m.icons) {
      const buf = fs.readFileSync(path.join(ROOT, 'public', ic.src));
      const [w, h] = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
      expect(`${w}x${h}`, ic.src).toBe(ic.sizes);
    }
    expect(m.icons.map((i: any) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(html).toMatch(/rel="manifest"/);
    expect(html).toMatch(/rel="apple-touch-icon"/);
  });
});

describe('C4-6 不支持的浏览器显示说明卡', () => {
  const run = (win: Record<string, unknown>) => {
    let out = '';
    const doc = { createElement: () => ({ noModule: false }), body: { insertAdjacentHTML: (_: string, s: string) => { out += s; } }, addEventListener: vi.fn() };
    const w: any = { Promise, fetch: () => {}, structuredClone: () => {}, CanvasRenderingContext2D: function () {}, ...win };
    vm.runInNewContext(inline('id="nm-compat"'), { window: w, document: doc, Array, Object });
    return { out, w };
  };
  it('C4-6 接口齐全时什么也不显示', () => {
    expect(run({}).out).toBe('');
  });
  it('C4-6 缺接口时显示推荐浏览器，并写明缺什么', () => {
    const { out, w } = run({ structuredClone: undefined });
    expect(out).toMatch(/推荐/);
    expect(out).toMatch(/Safari 16\.4/);
    expect(out).toMatch(/微信/);
    expect(out).toMatch(/structuredClone/);
    expect(w.NM_UNSUPPORTED).toEqual(['structuredClone']);
  });
});
