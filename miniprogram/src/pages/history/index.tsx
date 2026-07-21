import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useLoad } from '@tarojs/taro'
import { fetchHistoryList } from '../../services/battleService'
import type { BattleHistorySummary } from '../../services/battleService'
import HistoryCard from '../../components/HistoryCard'
import './index.css'

export default function History() {
  const [battles, setBattles] = useState<BattleHistorySummary[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const load = async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const list = await fetchHistoryList()
      setBattles(list)
    } catch (err: any) {
      setErrorMsg(err.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useLoad(() => {
    load()
  })

  const handleCardTap = (battleId: string) => {
    Taro.navigateTo({ url: `/pages/historyDetail/index?battleId=${encodeURIComponent(battleId)}` })
  }

  return (
    <ScrollView className='history-container' scrollY>
      {loading && <Text className='history-status-text'>加载中…</Text>}
      {!loading && errorMsg && (
        <View className='history-status'>
          <Text className='history-status-text'>{errorMsg}</Text>
          <View className='history-retry-btn' onTap={load}>
            <Text className='history-retry-text'>重试</Text>
          </View>
        </View>
      )}
      {!loading && !errorMsg && battles.length === 0 && (
        <Text className='history-status-text'>还没有历史记录</Text>
      )}
      {!loading && !errorMsg && battles.map((battle) => (
        <HistoryCard key={battle.battleId} battle={battle} onTap={handleCardTap} />
      ))}
    </ScrollView>
  )
}
