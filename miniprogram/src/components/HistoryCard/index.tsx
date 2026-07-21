import { View, Text } from '@tarojs/components'
import type { BattleHistorySummary } from '../../services/battleService'
import './index.css'

interface HistoryCardProps {
  battle: BattleHistorySummary
  onTap: (battleId: string) => void
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function HistoryCard({ battle, onTap }: HistoryCardProps) {
  return (
    <View className='history-card' onTap={() => onTap(battle.battleId)}>
      <Text className='history-card-prompt'>{battle.inputText || '（无描述）'}</Text>
      <View className='history-card-meta'>
        <Text className='history-card-date'>{formatDate(battle.createdAt)}</Text>
        <Text className='history-card-count'>{battle.poets.length}/4位诗人</Text>
      </View>
    </View>
  )
}
