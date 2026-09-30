/**
 * context.js 的时令推导测试。
 *
 * 为什么要单独测：农历换算与节气判断**错一天不会报错**。写进 battle_poems 的
 * context 是以后做「按天气与时令推荐题目」的唯一依据，它错了，结论就是错的，
 * 而且没有任何运行时信号会提示。所以这里用已实测过的已知日期把它钉死。
 *
 * 期望值不是凭空写的：是拿 lunar-javascript@1.7.7 实跑 2026/2027 的这些日子核出来的。
 *
 * 另外特意测**时区**：云函数容器 TZ 不可假定，而「今天」必须是北京时间的今天。
 * 下面用同一天的两个 UTC 时刻夹出边界，两个方向都验。
 *
 * 运行：npm run test
 */

import { deriveContext } from '../functions/battle-log/context.js';

let failed = 0;

function eq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}\n      期望 ${b}\n      实际 ${a}`);
  }
}

/** 北京时间某日中午（= 当天 04:00Z），避开一切边界，专测换算本身。 */
function beijingNoon(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d, 4, 0, 0));
}

console.log('1. 普通日子 —— 无节气、无节日时必须是空串/空数组，而不是 undefined');
{
  const c = deriveContext(beijingNoon(2026, 9, 29));
  eq(c.solarDate, '2026-09-29', 'solarDate');
  eq(c.lunarDate, '八月十九', 'lunarDate');
  eq(c.solarTerm, '', "solarTerm 无节气时为 ''（库返回的也是 ''，不是 null）");
  eq(c.festivals, [], 'festivals 无节日时为 []');
  eq(c.hour, 12, 'hour');
  eq(c.tz, 'Asia/Shanghai', 'tz');
  eq(
    Object.keys(c).sort(),
    ['festivals', 'hour', 'lunarDate', 'solarDate', 'solarTerm', 'tz'],
    '字段集合固定 —— 这是写进 battle_poems 的 schema 契约'
  );
}

console.log('\n2. 农历节日 —— 中秋 / 重阳 / 除夕');
{
  eq(deriveContext(beijingNoon(2026, 9, 25)).festivals, ['中秋节'], '2026 中秋');
  eq(deriveContext(beijingNoon(2026, 10, 18)).festivals, ['重阳节'], '2026 重阳');
  eq(deriveContext(beijingNoon(2027, 2, 5)).festivals, ['除夕'], '2027 除夕');
}

console.log('\n3. 节气 —— 立秋边界（前一天/当天/次日）');
{
  eq(deriveContext(beijingNoon(2026, 8, 6)).solarTerm, '', '立秋前一天');
  eq(deriveContext(beijingNoon(2026, 8, 7)).solarTerm, '立秋', '立秋当天');
  eq(deriveContext(beijingNoon(2026, 8, 8)).solarTerm, '', '立秋次日');
}

console.log('\n4. 清明是**节气**不是农历节日 —— 这条最容易搞错');
{
  const c = deriveContext(beijingNoon(2026, 4, 5));
  eq(c.solarTerm, '清明', '清明走 solarTerm');
  eq(c.festivals, [], "清明**不在** festivals 里 —— 判「是不是清明」不能只看 festivals");
}

console.log('\n5. 时区 —— 「今天」必须是北京时间的今天，两个方向都验');
{
  // 2026-09-24 20:00Z = 2026-09-25 04:00 北京 → 已是中秋当天
  const late = deriveContext(new Date('2026-09-24T20:00:00Z'));
  eq(late.solarDate, '2026-09-25', 'UTC 还是 24 日，北京已跨到 25 日');
  eq(late.festivals, ['中秋节'], '跨日后应当认出中秋');

  // 2026-09-25 16:00Z = 2026-09-26 00:00 北京 → 中秋已过
  const early = deriveContext(new Date('2026-09-25T16:00:00Z'));
  eq(early.solarDate, '2026-09-26', 'UTC 还是 25 日，北京已跨到 26 日');
  eq(early.festivals, [], '北京已是 26 日，不应再算中秋');

  // 午夜小时不得给成 24（hour12:false 的经典坑，故用 hourCycle:'h23'）
  eq(deriveContext(new Date('2026-09-25T16:00:00Z')).hour, 0, '北京午夜 hour=0 而非 24');
}

if (failed > 0) {
  throw new Error(`testContext: ${failed} 项断言失败`);
}
console.log('\n✓ context 时令推导全部通过');
