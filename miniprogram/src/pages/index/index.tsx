import { useState, useEffect } from 'react'
import { View } from '@tarojs/components'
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

  return (
    <View className='app-container'>
      <SmartComposer inputText={inputText} intent={intent} onTextChange={setInputText} />
      {checkResult && <ResultsPanel result={checkResult} />}
    </View>
  )
}
