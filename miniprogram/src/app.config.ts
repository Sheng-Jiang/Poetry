export default defineAppConfig({
  pages: [
    'pages/index/index'
  ],
  subpackages: [
    {
      root: 'pages/battle',
      pages: [
        'index'
      ]
    }
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#161a22',
    navigationBarTitleText: '声律华章',
    navigationBarTextStyle: 'white'
  }
})
