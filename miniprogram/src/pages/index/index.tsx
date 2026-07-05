import { useState } from 'react'
import { View } from '@tarojs/components'
import { detectIntent } from '@poetry/core'
import SmartComposer from '../../components/SmartComposer'
import './index.css'

const DEFAULT_POEM = '白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。'

export default function Index() {
  const [inputText, setInputText] = useState(DEFAULT_POEM)
  const intent = detectIntent(inputText)

  return (
    <View className='app-container'>
      <SmartComposer inputText={inputText} intent={intent} onTextChange={setInputText} />
    </View>
  )
}
