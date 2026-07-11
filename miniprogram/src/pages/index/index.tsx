import { useState, useEffect } from 'react'
import { View, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { checkPoem, detectIntent } from '@poetry/core'
import type { CheckResult } from '@poetry/core'
import SmartComposer from '../../components/SmartComposer'
import ResultsPanel from '../../components/ResultsPanel'
import './index.css'

const DEFAULT_POEM = '白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。'

export default function Index() {
  const [inputText, setInputText] = useState(DEFAULT_POEM)
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null)
  const intent = detectIntent(inputText)

  useEffect(() => {
    setCheckResult(intent.kind === 'poem' ? checkPoem(inputText) : null)
  }, [inputText, intent.kind])

  const navigateToBattle = () => {
    Taro.redirectTo({ url: '/pages/battle/index' })
  }

  return (
    <View className='app-container'>
      <View className='view-toggle-bar'>
        <Button className='toggle-btn active'>格律写诗</Button>
        <Button className='toggle-btn' onTap={navigateToBattle}>诗人大比拼</Button>
      </View>
      <SmartComposer inputText={inputText} intent={intent} onTextChange={setInputText} />
      {checkResult && <ResultsPanel result={checkResult} />}
    </View>
  )
}
