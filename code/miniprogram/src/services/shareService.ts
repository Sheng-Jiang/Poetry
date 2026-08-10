import Taro from '@tarojs/taro';

/**
 * Formats a poem into a copyable text card for WeChat Moments.
 */
export function getPoetShareText(poetName: string, poem: string, prompt: string): string {
  const cleanPoem = poem.trim();
  const cleanPrompt = prompt.trim();
  return `【${poetName} 吟作】
意境：${cleanPrompt}

${cleanPoem}

—— 来自《声律华章·诗人大比拼》`;
}

/**
 * Copies the formatted poem to the system clipboard and alerts the user.
 */
export function copyPoemToClipboard(poetName: string, poem: string, prompt: string): void {
  const text = getPoetShareText(poetName, poem, prompt);
  Taro.setClipboardData({
    data: text,
    success: () => {
      Taro.showToast({
        title: '诗作已复制，可前往朋友圈分享',
        icon: 'none',
        duration: 2000,
      });
    },
    fail: () => {
      Taro.showToast({
        title: '复制失败，请手动选择复制',
        icon: 'none',
      });
    }
  });
}

/**
 * Returns custom share configuration for WeChat Chat Forwarding.
 */
export function getWeChatShareConfig(
  poetName?: string,
  poem?: string,
  prompt?: string,
  imageUrl?: string
): { title: string; path: string; imageUrl?: string } {
  // imageUrl 省略时微信会用页面截图作卡片图；传入已生成的海报会好看得多。
  // 微信按 5:4 裁切，海报是竖长图，只会露出顶部——可接受，顶部正是标题区。
  const image = imageUrl ? { imageUrl } : {};

  if (poetName && poem && prompt) {
    const snippet = poem.split('\n')[0] || '';
    return {
      title: `「${poetName}」为我的意境吟得一首佳作：“${snippet}”`,
      path: `/pages/index/index?prompt=${encodeURIComponent(prompt)}&poet=${encodeURIComponent(poetName)}`,
      ...image,
    };
  }

  return {
    title: '声律华章 · 诗人大比拼',
    path: '/pages/index/index',
    ...image,
  };
}

/**
 * Returns custom share configuration for WeChat Moments (朋友圈).
 * Unlike chat forwarding, Moments shares carry a `query` (no leading-slash `path`) and
 * WeChat displays the image at a 1:1 ratio.
 */
export function getWeChatTimelineConfig(
  poetName?: string,
  poem?: string,
  prompt?: string,
  imageUrl?: string
): { title: string; query: string; imageUrl?: string } {
  const image = imageUrl ? { imageUrl } : {};

  if (poetName && poem && prompt) {
    const snippet = poem.split('\n')[0] || '';
    return {
      title: `「${poetName}」为我的意境吟得一首佳作：“${snippet}”`,
      query: `prompt=${encodeURIComponent(prompt)}&poet=${encodeURIComponent(poetName)}`,
      ...image,
    };
  }

  return {
    title: '声律华章 · 诗人大比拼',
    query: '',
    ...image,
  };
}
