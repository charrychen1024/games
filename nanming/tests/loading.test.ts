import { describe, it, expect } from 'vitest';
import { loadProgress } from '../src/ui/screens/loading';

describe('C3-3 标题页加载进度', () => {
  it('C3-3 程序与存档到了才有标题页；之后依次等字体、海岸、地形', () => {
    expect(loadProgress({ fonts: false, land: false, relief: false })).toEqual({ done: 2, total: 5, next: '字体' });
    expect(loadProgress({ fonts: true, land: false, relief: true })).toEqual({ done: 4, total: 5, next: '海岸' });
    expect(loadProgress({ fonts: true, land: true, relief: true })).toEqual({ done: 5, total: 5, next: null });
  });
});

describe('C3-2 高程图用无损 WebP', () => {
  it('首屏取的是 relief.webp，且比 PNG 小一成以上', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const png = fs.statSync('src/assets/relief.png').size, webp = fs.statSync('src/assets/relief.webp').size;
    expect(webp).toBeLessThan(png * 0.9);
    expect(fs.readFileSync('src/render/map.ts', 'utf8')).toContain("assets/relief.webp?url");
  });
});
