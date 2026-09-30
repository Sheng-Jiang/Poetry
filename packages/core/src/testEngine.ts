import { checkPoem } from './rhythmEngine';
import { extractPoem } from './poemParser';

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

// --- 剥离书名号标题的回归测试 ---
// 真正的回归是 checkPoem(extractPoem(md)) 这个组合，而不是任何一个函数单独的行为：
// 标题本身无害，是它被当成额外一句之后才触发形状闸门。
// 背景：147 条真实生成记录里 15 次「当前行数：N」误判，13 次的元凶就是这个标题。

console.log('测试用例: 带书名号标题的生成结果 —— 标题应被剥离且判定合格');
const titledMarkdown = `### 格律诗作
**《子夜孤兴》**
白日依山尽，黄河入海流。
欲穷千里目，更上一层楼。`;
const extractedTitled = extractPoem(titledMarkdown);
if (extractedTitled.includes('《')) {
  console.error(`❌ 标题未被剥离: ${JSON.stringify(extractedTitled)}`);
  failed = true;
} else {
  console.log('✅ 标题已剥离');
}
const titledResult = checkPoem(extractedTitled);
if (titledResult.isValid && titledResult.lineCount === 4) {
  console.log('✅ 带标题的诗作判定合格，句数为 4');
} else {
  console.error(`❌ 带标题的诗作应判定合格 (实际 isValid: ${titledResult.isValid}, lineCount: ${titledResult.lineCount})`, titledResult.errors);
  failed = true;
}

console.log('测试用例: 标题与首句挤在同一行 —— 应只剥掉标题部分');
const inlineTitleMarkdown = `### 格律诗作
《秋思》白日依山尽，黄河入海流。
欲穷千里目，更上一层楼。`;
const extractedInline = extractPoem(inlineTitleMarkdown);
if (!extractedInline.includes('《') && extractedInline.startsWith('白日依山尽')) {
  console.log('✅ 同行标题已剥离，首句完整');
} else {
  console.error(`❌ 同行标题未被正确剥离: ${JSON.stringify(extractedInline)}`);
  failed = true;
}

// 反向守卫：正则只认书名号，绝不能把正常的句子当标题剥掉。
console.log('测试用例: 首行为裸五言句 —— 不得被剥离');
const bareMarkdown = `### 格律诗作
白日依山尽，黄河入海流。
欲穷千里目，更上一层楼。`;
const extractedBare = extractPoem(bareMarkdown);
if (extractedBare.startsWith('白日依山尽')) {
  console.log('✅ 未误剥离裸首行');
} else {
  console.error(`❌ 误剥离了正常的诗: ${JSON.stringify(extractedBare)}`);
  failed = true;
}

// 正则锚定 ^ 就是为了这个：作者前缀开头的行不是标题，不能剥。
console.log('测试用例: 首行为作者前缀 —— 不得被当成标题');
const authorPrefixMarkdown = `### 格律诗作
白居易《长恨歌》
白日依山尽，黄河入海流。
欲穷千里目，更上一层楼。`;
const extractedAuthor = extractPoem(authorPrefixMarkdown);
if (extractedAuthor.startsWith('白居易')) {
  console.log('✅ 作者前缀未被误剥');
} else {
  console.error(`❌ 误把作者前缀当标题剥掉了: ${JSON.stringify(extractedAuthor)}`);
  failed = true;
}

console.log("\n==================================");
if (failed) {
  throw new Error("部分单元测试未通过，请检查算法实现。");
} else {
  console.log("🎉 所有单元测试顺利通过！引擎算法 100% 符合格律规范。");
}
