/* 战场上的短文案：营伍在做什么、当前状态。从 rtBattle 抽出，只为把界面文件压回 800 行以内（A-V3）。 */
import type { SOrder } from '../core/siege';
import { segName } from '../core/siege';

export const SIEGE_ORDER_TEXT = (o: SOrder): string => {
  switch (o.t) {
    case 'hold': return '待命'; case 'move': return '移阵'; case 'assault': return `登${segName(o.seg)}`; case 'ram': return '撞城门';
    case 'bombard': return `炮击${segName(o.seg)}`; case 'cover': return `压制${segName(o.seg)}`; case 'enter': return '入城'; case 'retreat': return '撤退';
    case 'man': return `守${segName(o.seg)}`; case 'reserve': return '城内预备'; case 'repair': return `修${segName(o.seg)}`; case 'sortie': return '出城突击';
  }
};
export const STATE_TEXT: Record<string, string> = { idle: '列阵', move: '行进', bombard: '炮击中', shoot: '射击中', climb: '攀城中', ram: '撞门中', wall: '在城头', inside: '城中', sortie: '出击中', rout: '溃散', gone: '离场', melee: '接战' };
