import { PropsWithChildren } from 'react'
import Taro, { useLaunch } from '@tarojs/taro'

import './app.css'

function App({ children }: PropsWithChildren<any>) {
  useLaunch(() => {
    console.log('App launched.')
    Taro.cloud.init({
      env: 'poetry-d1gtn4dqt7cf6c57b',
      traceUser: true
    })
  })

  // children 是将要会渲染的页面
  return children
}
  


export default App
