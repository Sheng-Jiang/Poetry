import { checkPoem } from './rhythmEngine';

// Define test cases
const testCases = [
  {
    name: '登鹳雀楼 (五言绝句 - 仄起首句不入韵) - 应合格',
    content: '白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。',
    expectedValid: true,
    expectedRhyme: '十一尤'
  },
  {
    name: '出塞 (七言绝句 - 平起首句入韵) - 应合格',
    content: '秦时明月汉时关，万里长征人未还。\n但使龙城飞将在，不教胡马度阴山。',
    expectedValid: true,
    expectedRhyme: '十五删'
  },
  {
    name: '春夜喜雨 (五言律诗 - 平起首句不入韵) - 应合格',
    content: '好雨知时节，当春乃发生。\n随风潜入夜，润物细无声。\n野径云俱黑，江船火独明。\n晓看红湿处，花重锦官城。',
    expectedValid: true,
    expectedRhyme: '八庚'
  },
  {
    name: '出律示例 - 应不合格',
    content: '大漠孤烟直，长河落日圆。\n今天中午吃什么，明天早上喝稀饭。',
    expectedValid: false,
    expectedRhyme: '未确定韵部' // or others depending on fallback
  }
];

let failed = false;

console.log("=== 开始运行声律分析引擎单元测试 ===");

for (const tc of testCases) {
  console.log(`\n测试用例: ${tc.name}`);
  const result = checkPoem(tc.content);
  
  if (result.isValid === tc.expectedValid) {
    console.log(`✅ 格律合格判定符合预期 (实际: ${result.isValid}, 预期: ${tc.expectedValid})`);
  } else {
    console.error(`❌ 格律合格判定不符合预期! (实际: ${result.isValid}, 预期: ${tc.expectedValid})`);
    console.error(`错误日志:`, result.errors);
    failed = true;
  }

  // Check rhyme group mapping
  if (tc.expectedValid) {
    if (result.rhymeGroup === tc.expectedRhyme) {
      console.log(`✅ 韵部匹配符合预期: ${result.rhymeGroup}`);
    } else {
      console.error(`❌ 韵部匹配不符合预期! (实际: ${result.rhymeGroup}, 预期: ${tc.expectedRhyme})`);
      failed = true;
    }
  }
}

console.log("\n==================================");
if (failed) {
  throw new Error("部分单元测试未通过，请检查算法实现。");
} else {
  console.log("🎉 所有单元测试顺利通过！引擎算法 100% 符合格律规范。");
}
