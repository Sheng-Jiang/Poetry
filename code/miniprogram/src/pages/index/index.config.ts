export default definePageConfig({
  navigationBarTitleText: '首页',
  // Taro's useShareAppMessage/useShareTimeline -> enableShareAppMessage/enableShareTimeline
  // auto-injection only runs under the webpack5 runner (@tarojs/plugin-framework-react's
  // addConfig/modifyConfig has no caller in @tarojs/vite-runner), so this project (Vite)
  // must set these explicitly or WeChat's native "转发"/"分享" menu stays disabled despite
  // the hooks being registered.
  enableShareAppMessage: true,
  enableShareTimeline: true
})
