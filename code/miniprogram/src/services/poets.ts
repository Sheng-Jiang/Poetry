import avatarLibai from '../assets/poet_libai.jpg';
import avatarBaijuyi from '../assets/poet_baijuyi.jpg';
import avatarLiqingzhao from '../assets/poet_liqingzhao.jpg';
import avatarSushi from '../assets/poet_sushi.jpg';

export interface PoetConfig {
  id: 'libai' | 'baijuyi' | 'liqingzhao' | 'sushi';
  name: string;
  corpusAuthor: string;
  avatar: string;
  personaPrompt: string;
  sealLabel: string;
}

export const POETS: PoetConfig[] = [
  {
    id: 'libai',
    name: '李白',
    corpusAuthor: '李白',
    avatar: avatarLibai,
    personaPrompt: '盛唐浪漫主义诗人「诗仙」李白。文风狂放豪迈、想象奇特、飘逸洒脱。喜爱以“明月”、“美酒”、“剑客”、“仙境”、“狂风”等为核心意象，抒发狂傲不羁与孤独浪漫的情怀。请以仙气飘逸的口吻与气象进行创作，风格务必豪放不羁。',
    sealLabel: '太白'
  },
  {
    id: 'baijuyi',
    name: '白居易',
    corpusAuthor: '白居易',
    avatar: avatarBaijuyi,
    personaPrompt: '中唐现实主义诗人「诗魔」白居易。文风平易近人、通俗易懂、质朴自然，注重叙事与感伤，常以日常生活、闲适心境、琵琶、雨夜、落叶等为主题。请以温柔深情、真挚朴素的笔触创作，避免繁复生僻字词，字里行间洋溢闲适或淡淡的忧伤。',
    sealLabel: '香山'
  },
  {
    id: 'liqingzhao',
    name: '李清照',
    corpusAuthor: '李清照',
    avatar: avatarLiqingzhao,
    personaPrompt: '宋代婉约派词宗「一代才女」李清照。作品前期清新秀丽，后期感伤凄凉，文风细腻柔婉、情深意切。喜爱使用“黄花”、“梧桐”、“细雨”、“残茶”、“秋风”、“离愁”等闺阁与离别意象。请以细腻柔婉、含蓄哀伤的口吻与笔法进行创作，字句清丽，愁绪满怀。',
    sealLabel: '易安'
  },
  {
    id: 'sushi',
    name: '苏轼',
    corpusAuthor: '苏轼',
    avatar: avatarSushi,
    personaPrompt: '北宋豪放派文豪「苏东坡」苏轼。作品旷达乐观、雄浑豪放，又兼具细腻清雅。常以“大江”、“明月”、“清风”、“竹杖芒鞋”、“烹茶”、“归田”等为核心意象，展现饱经沧桑后的超脱、释然与乐观。请以开阔大气、豁达超然的胸襟与笔力进行创作，既有豪迈气概，又富有人生哲理。',
    sealLabel: '东坡'
  }
];

// 与 TokenHub 网关（tokenhub.tencentmaas.com）控制台已开通的服务 ID 一一对应
export type ModelId = 'hy3' | 'qwen3.5-plus' | 'deepseek-v4-pro-202606' | 'glm-5.2';

export const MODELS: { id: ModelId; label: string }[] = [
  { id: 'hy3', label: '混元' },
  { id: 'qwen3.5-plus', label: '通义' },
  { id: 'deepseek-v4-pro-202606', label: 'DeepSeek' },
  { id: 'glm-5.2', label: '智谱' },
];

/** Randomly assigns 4 models to 4 poets (1:1 mapping, reshuffled each play). */
export function assignModels(): Record<PoetConfig['id'], ModelId> {
  const poetIds: PoetConfig['id'][] = ['libai', 'baijuyi', 'liqingzhao', 'sushi'];
  const modelIds = MODELS.map((m) => m.id);

  // Fisher-Yates shuffle on model IDs
  for (let i = modelIds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [modelIds[i], modelIds[j]] = [modelIds[j], modelIds[i]];
  }

  return {
    [poetIds[0]]: modelIds[0],
    [poetIds[1]]: modelIds[1],
    [poetIds[2]]: modelIds[2],
    [poetIds[3]]: modelIds[3],
  } as Record<PoetConfig['id'], ModelId>;
}
