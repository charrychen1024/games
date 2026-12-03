/* 外壳（规格 A3-3）：各面板在档位下是常驻侧栏、抽屉、底部弹层还是全屏，统一在这里决定；面板内容不感知自己放在哪里。
 * 本期只实现侧栏（wide、desk 的现状）；抽屉、弹层、全屏的形态表与挂载接口留给规格 D、E 填写。 */
import type { Tier } from './tier';

export type PanelId = 'city' | 'report' | 'armybar' | 'dock';
export type Form = 'side' | 'drawer' | 'sheet' | 'full';

/** 面板对应的页面元素 */
export const PANEL_EL: Record<PanelId, string> = { city: '#panel', report: '#report', armybar: '#armybar', dock: '#cmddock' };

/** 形态表：D（tablet）、E（phone）改这里。未实现的形态退回侧栏 */
export const FORM_TABLE: Partial<Record<Tier, Partial<Record<PanelId, Form>>>> = {};

/** 形态的挂载接口：给面板元素写 data-form，由样式按形态排布。抽屉、全屏另需开合手势时在此扩展 */
export interface FormImpl { mount(el: HTMLElement): void; unmount?(el: HTMLElement): void }
export const FORMS: Partial<Record<Form, FormImpl>> = {
  side: { mount: el => { el.dataset.form = 'side'; } },
};

export function formOf(panel: PanelId, tier: Tier): Form {
  const f = FORM_TABLE[tier]?.[panel] ?? 'side';
  return FORMS[f] ? f : 'side';
}

/** 按档位给各面板套上形态 */
export function applyShell(tier: Tier, doc: Document = document) {
  for (const id of Object.keys(PANEL_EL) as PanelId[]) {
    const el = doc.querySelector<HTMLElement>(PANEL_EL[id]);
    if (!el) continue;
    const f = formOf(id, tier);
    if (el.dataset.form === f) continue;
    if (el.dataset.form) FORMS[el.dataset.form as Form]?.unmount?.(el);
    FORMS[f]!.mount(el);
  }
}
