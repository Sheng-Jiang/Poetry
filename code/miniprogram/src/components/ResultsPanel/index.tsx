import { View, Text } from '@tarojs/components'
import type { CheckResult } from '@poetry/core'
import PoemRenderer from '../PoemRenderer'
import './index.css'

interface ResultsPanelProps {
  result: CheckResult
}

export default function ResultsPanel({ result }: ResultsPanelProps) {
  return (
    <View className='results-card'>
      <View className='card-title'>
        <Text>校验报告</Text>
        <Text className={result.isValid ? 'badge-valid' : 'badge-invalid'}>
          {result.isValid ? '● 格律合格' : '▲ 尚存出律'}
        </Text>
      </View>

      <View className='rhyme-info-panel'>
        <Text>识别款式：{result.title}</Text>
        <Text>所押韵部：{result.rhymeGroup}</Text>
      </View>

      <PoemRenderer result={result} />

      {result.errors.length > 0 ? (
        <View className='error-list'>
          {result.errors.map((err, i) => (
            <Text key={i} className='error-item'>⚠️ {err}</Text>
          ))}
        </View>
      ) : (
        <Text className='all-clear'>🎉 妙哉！整首诗声律工整，押韵和谐，符合近体诗格律规范。</Text>
      )}
    </View>
  )
}
