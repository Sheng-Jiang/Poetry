import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import type { CheckResult, CharDetails } from '@poetry/core'
import './index.css'

interface PoemRendererProps {
  result: CheckResult
}

export default function PoemRenderer({ result }: PoemRendererProps) {
  const [selected, setSelected] = useState<CharDetails | null>(null)

  return (
    <View className='poem-rendering'>
      {result.lines.map((line, rIdx) => (
        <View key={rIdx} className='poem-line'>
          {line.chars.map((charCell, cIdx) => (
            <View
              key={cIdx}
              className={`char-box status-${charCell.status}`}
              onClick={() => setSelected(charCell)}
            >
              <Text className='char-literal'>{charCell.char}</Text>
              <Text className={`char-indicator ind-${charCell.pingshuiTones.includes('平') ? 'ping' : 'ze'}`}>
                {charCell.pingshuiTones.length > 0 ? charCell.pingshuiTones.join('/') : '通'}
              </Text>
            </View>
          ))}
          <Text className='line-punctuation'>{rIdx % 2 === 0 ? '，' : '。'}</Text>
        </View>
      ))}

      {selected && (
        <View className='char-detail'>
          <Text className='char-detail-title'>字：{selected.char}</Text>
          <Text>期望声律：{selected.expected}</Text>
          <Text>平水韵声：{selected.pingshuiTones.join('/') || '未收录 (通)'}</Text>
          <Text>古音属性：{selected.actualTones.join('/') || '无'}</Text>
          {selected.message && <Text className='char-detail-message'>{selected.message}</Text>}
        </View>
      )}
    </View>
  )
}
