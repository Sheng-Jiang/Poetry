import { View, Text, Image } from '@tarojs/components'
import type { BattleHistoryPoem } from '../../services/battleService'
import './index.css'

interface HistoryPoemCardProps {
  poem: BattleHistoryPoem
  avatar?: string
  onShare: () => void
}

export default function HistoryPoemCard({ poem, avatar, onShare }: HistoryPoemCardProps) {
  return (
    <View className='history-poem-card'>
      <View className='history-poem-header'>
        {avatar && <Image src={avatar} className='history-poem-avatar' mode='aspectFill' />}
        <Text className='history-poem-poet-name'>{poem.poet}</Text>
        {!poem.isFullyValid && <Text className='history-poem-warning'>未完全合律</Text>}
      </View>
      <View className='history-poem-body'>
        {poem.finalPoem.split('\n').map((line, idx) => (
          <Text key={idx} className='history-poem-line'>{line}</Text>
        ))}
      </View>
      <View className='history-poem-footer' onTap={onShare}>
        <Text className='history-poem-share-text'>分享</Text>
      </View>
    </View>
  )
}
