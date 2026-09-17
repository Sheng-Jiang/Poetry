import assert from 'node:assert/strict';
import { getAllowedDeployments, resolveDeployment } from '../src/lib/azure-openai.js';

console.log('=== 运行 Azure 部署白名单与防探测安全校验测试 ===');

// 1. 默认允许的部署
const allowed = getAllowedDeployments();
console.log('当前允许的部署集合:', Array.from(allowed));
assert.ok(allowed.has('gpt-4o'), '应包含默认别名 gpt-4o');
assert.ok(allowed.has('gpt-4.1-mini'), '应包含默认别名 gpt-4.1-mini');

// 2. 解析有效部署与缺省回退
assert.equal(resolveDeployment('gpt-4o'), process.env.AZURE_POET_GPT4O_DEPLOYMENT || process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o');
assert.equal(resolveDeployment('gpt-4.1-mini'), process.env.AZURE_POET_GPT41_MINI_DEPLOYMENT || 'gpt-4.1-mini');
assert.equal(resolveDeployment(undefined), process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o');
assert.equal(resolveDeployment(null), process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o');

// 3. 拒绝任意探测与未授权的部署名
const maliciousDeployments = [
  'internal-gpt-secret',
  'dall-e-3',
  'gpt-35-turbo-dev',
  'text-davinci-003',
  '../../../etc/passwd',
  'corp-admin-model',
];

for (const dep of maliciousDeployments) {
  const resolved = resolveDeployment(dep);
  assert.equal(resolved, null, `必须拒绝未授权的任意部署名探测: ${dep}`);
}

// 4. 拒绝非字符串畸形输入（防止 JSON 传入数字、对象等引发 500）
const malformedTypeInputs: unknown[] = [
  123,
  0,
  true,
  false,
  {},
  { deployment: 'gpt-4o' },
  [],
  ['gpt-4o'],
  () => {},
];

for (const input of malformedTypeInputs) {
  const resolved = resolveDeployment(input);
  assert.equal(resolved, null, `必须拒绝非字符串畸形输入: ${JSON.stringify(input)}`);
}

// 5. 拒绝空白字符串与超长部署名
const edgeCaseInputs = [
  '',
  '   ',
  '\t\n\r',
  'a'.repeat(65),
  'gpt-4o'.padEnd(100, 'x'),
];

for (const input of edgeCaseInputs) {
  const resolved = resolveDeployment(input);
  assert.equal(resolved, null, `必须拒绝空白或超长部署名: ${JSON.stringify(input)}`);
}

console.log('🎉 部署白名单与防探测安全校验 100% 通过！畸形类型、空白、超长及未授权部署全部被严格拦截。');
