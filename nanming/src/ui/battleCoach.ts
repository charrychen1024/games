/* 首次战斗的非模态短引导：选一营 → 点目标 → 看懂兵力与军心。
 * 不替玩家下令，不暂停战局；委任部将、完成或跳过后不再打扰。 */
import { h } from './dom';
import { battleGuideSeen, markBattleGuide } from './onboard';

export interface BattleCoach {
  select(): void;
  ordered(): void;
  render(phase: 'deploy' | 'fight' | 'end', autoMe: boolean): void;
  stop(): void;
}

export function battleCoach(root: HTMLElement, chooseFirst: () => void): BattleCoach {
  let step = battleGuideSeen() ? -1 : 0, el: HTMLElement | null = null, last = '';
  const stop = () => { el?.remove(); el = null; last = ''; };
  const finish = () => { step = -1; markBattleGuide(); stop(); };
  const render: BattleCoach['render'] = (phase, autoMe) => {
    if (step < 0) return;
    if (autoMe) { finish(); return; }
    if (phase === 'end') step = 3;
    const key = `${phase}:${step}`;
    if (el && key === last) return;
    stop();
    const body = step === 0 ? ['第一次指挥 · 先选一营', '点营卡或场上兵阵选中一营，再点敌营、城段或地面下令。'] :
      step === 1 ? ['再给这一营一个目标', '点敌营、城段或地面下令；也可点「全军进攻」，按兵种给各营一齐下令。'] :
      step === 2 ? ['命令已下，看懂战局', '兵力是现存人数，军心决定崩退风险。可暂停细看，也可交部将代打；战机来时仍会问你。'] :
      ['战果与城权分开看', '野战失利不等于城池易主；陷城、献城、归附、反正等结算才会改变城池控制权。'];
    const primary = step === 0 ? h('button', { class: 'coach-go', type: 'button', onclick: () => { chooseFirst(); } }, '选一营') :
      step === 2 ? h('button', { class: 'coach-go', type: 'button', onclick: finish }, '继续战斗') :
      step === 3 ? h('button', { class: 'coach-go', type: 'button', onclick: finish }, '明白了') : null;
    el = h('aside', { class: 'battle-coach', role: 'note', 'aria-live': 'polite' },
      h('div', null, h('b', null, body[0]), h('p', null, body[1])), primary,
      h('button', { class: 'coach-x', type: 'button', 'aria-label': '不再提示', onclick: finish }, '×'));
    root.append(el);
    last = key;
  };
  return {
    select() { if (step === 0) step = 1; },
    ordered() { if (step >= 0 && step < 2) step = 2; },
    render,
    stop,
  };
}
