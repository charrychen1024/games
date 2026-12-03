/* 版本号（规格 C6-4）：构建时由 vite.config.ts 注入；“关于”里显示，并写进存档 */
declare const __NM_VERSION__: string, __NM_COMMIT__: string, __NM_BUILT__: string, __NM_MOVED_TO__: string;
export const VERSION = typeof __NM_VERSION__ === 'string' ? __NM_VERSION__ : '0.0.0';
export const COMMIT = typeof __NM_COMMIT__ === 'string' ? __NM_COMMIT__ : 'dev';
export const BUILT_AT = typeof __NM_BUILT__ === 'string' ? __NM_BUILT__ : '';
export const versionLabel = () => `${VERSION}+${COMMIT}`;
/** 旧站迁移公告的新网址（规格 C2-6）：构建参数 NM_MOVED_TO；页面上的 NM_MOVED_TO 变量可覆盖（测试用） */
export const movedTo = (): string => (globalThis as { NM_MOVED_TO?: string }).NM_MOVED_TO ?? (typeof __NM_MOVED_TO__ === 'string' ? __NM_MOVED_TO__ : '');
