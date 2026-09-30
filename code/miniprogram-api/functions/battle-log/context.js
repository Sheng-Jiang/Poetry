/**
 * context.js — 生成时刻的「时令上下文」推导（纯函数，无 IO、无网络）。
 *
 * 为什么单独成文件：这段逻辑**失败是静默的** —— 农历换算或节气判断错一天不会抛错，
 * 只会让以后的分析得出错误结论（"中秋节那天大家想要什么题目"会算错日子）。
 * 所以把纯推导拆出来，由 code/miniprogram-api/scripts/testContext.ts 用已知日期钉死。
 * 这与仓库里 corpusParse.ts 的拆法一致。
 *
 * 设计原则：**只存无损原语**。不预先分桶（晨/昼/昏/夜）、不预计算「季节」——
 * 派生特征以后随时能从 solarDate/hour 算出来，反过来则补不回来。
 *
 * 依赖 lunar-javascript（6tail，MIT，零依赖）：节气与农历节日都现成，
 * 比自己维护农历表安全得多 —— 手搓的表错一天同样是静默的。
 *
 * ⚠️ 已实测确认的语义（别照直觉改，这几条都写进了 testContext.ts）：
 *   - getJieQi() 在**当天不是节气时返回 ''**，不是 null/undefined。
 *   - 清明、冬至这类是**节气**，不出现在 getFestivals() 里。判「是不是清明」要读 solarTerm。
 *   - getFestivals() 只覆盖当天，返回数组，多数日子是 []。
 */

const { Solar } = require('lunar-javascript');

const TZ = 'Asia/Shanghai';

// 显式按北京时间取年月日，不依赖运行时 TZ —— 云函数容器的 TZ 不可假定。
// hourCycle: 'h23' 而非 hour12:false：后者在部分环境会把午夜给成 '24'。
const BEIJING_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

function beijingParts(date) {
  const out = {};
  for (const part of BEIJING_FMT.formatToParts(date)) {
    if (part.type !== 'literal') out[part.type] = part.value;
  }
  return out;
}

/**
 * @param {Date} [now] 生成时刻，默认当前。显式传入是为了让测试能钉死日期。
 * @returns {{solarDate: string, hour: number, lunarDate: string,
 *            solarTerm: string, festivals: string[], tz: string}}
 */
function deriveContext(now = new Date()) {
  const p = beijingParts(now);
  const year = Number(p.year);
  const month = Number(p.month);
  const day = Number(p.day);

  // 用 fromYmd，不用 fromDate：fromDate 按**运行时本地时区**读年月日，
  // 而云函数容器的 TZ 不可假定 —— 那样会在 UTC 容器里把凌晨 8 小时记成前一天。
  // 把已换算好的北京年月日直接传进去，结果与运行时 TZ 无关。
  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();

  return {
    solarDate: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    lunarDate: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
    solarTerm: lunar.getJieQi() || '',
    festivals: [...lunar.getFestivals(), ...solar.getFestivals()],
    tz: TZ,
  };
}

module.exports = { deriveContext, TZ };
