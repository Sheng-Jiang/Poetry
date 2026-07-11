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
  prompt?: string
): { title: string; path: string } {
  if (poetName && poem && prompt) {
    const snippet = poem.split('\n')[0] || '';
    return {
      title: `「${poetName}」为我的意境吟得一首佳作：“${snippet}”`,
      path: `/pages/battle/index?prompt=${encodeURIComponent(prompt)}&poet=${encodeURIComponent(poetName)}`,
    };
  }

  return {
    title: '声律华章 · 诗人大比拼',
    path: '/pages/battle/index',
  };
}
