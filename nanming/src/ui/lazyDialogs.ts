/* 按需加载的分包：各类表单与外交、人物弹窗（由 app.ts 经 deferred.ts 动态导入，首屏不含） */
export { cityForms } from './forms/city';
export { peopleForms } from './forms/people';
export { envoyForms } from './forms/envoy';
export { armyForms } from './forms/army';
export { diplomacyDialog } from './dialogs/diplomacy';
export { peopleDialog } from './dialogs/people';
