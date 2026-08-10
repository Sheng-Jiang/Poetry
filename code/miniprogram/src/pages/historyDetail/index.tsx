import { useEffect, useState } from 'react'
import { View, Text, Canvas, Button } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { fetchHistoryDetail, deleteHistoryBattle } from '../../services/battleService'
import type { BattleHistoryDetail } from '../../services/battleService'
import { POETS } from '../../services/poets'
import { copyPoemToClipboard } from '../../services/shareService'
import { renderBattleShareCard } from '../../services/shareImage'
import SharePreviewModal from '../../components/SharePreviewModal'
import HistoryPoemCard from '../../components/HistoryPoemCard'
import './index.css'

export default function HistoryDetail() {
  const router = useRouter()
  const battleId = router.params.battleId ? decodeURIComponent(router.params.battleId) : ''

  const [detail, setDetail] = useState<BattleHistoryDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [shareAllImage, setShareAllImage] = useState<string | null>(null)
  const [generatingShareAll, setGeneratingShareAll] = useState(false)

  const load = async () => {
    if (!battleId) {
      setErrorMsg('缺少记录标识')
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const data = await fetchHistoryDetail(battleId)
      setDetail(data)
    } catch (err: any) {
      setErrorMsg(err.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleDelete = () => {
    Taro.showModal({
      title: '删除记录',
      content: '删除后无法恢复，确定要删除这次记录吗？',
      success: async (res) => {
        if (!res.confirm) return
        setDeleting(true)
        try {
          await deleteHistoryBattle(battleId)
          Taro.showToast({ title: '已删除', icon: 'success' })
          setTimeout(() => Taro.navigateBack(), 600)
        } catch (err: any) {
          Taro.showToast({ title: err.message || '删除失败', icon: 'none' })
        } finally {
          setDeleting(false)
        }
      },
    })
  }

  const handleShareAll = async () => {
    if (!detail) return
    const entries = detail.poets
      .map((p) => {
        const poetConfig = POETS.find((poet) => poet.name === p.poet)
        return poetConfig ? { poet: poetConfig, poem: p.finalPoem } : null
      })
      .filter((e): e is { poet: (typeof POETS)[number]; poem: string } => e !== null)
    if (entries.length === 0) return

    setGeneratingShareAll(true)
    try {
      const tempFilePath = await renderBattleShareCard({ entries, prompt: detail.inputText })
      setShareAllImage(tempFilePath)
    } catch {
      Taro.showToast({ title: '生成分享图失败，请重试', icon: 'none' })
    } finally {
      setGeneratingShareAll(false)
    }
  }

  if (loading) {
    return (
      <View className='history-detail-container'>
        <Text className='history-status-text'>加载中…</Text>
      </View>
    )
  }

  if (errorMsg || !detail) {
    return (
      <View className='history-detail-container'>
        <Text className='history-status-text'>{errorMsg || '未找到该记录'}</Text>
        <View className='history-retry-btn' onTap={load}>
          <Text className='history-retry-text'>重试</Text>
        </View>
      </View>
    )
  }

  return (
    <View className='history-detail-container'>
      <Text className='history-detail-prompt'>{detail.inputText}</Text>

      {detail.poets.map((poem) => {
        const poetConfig = POETS.find((p) => p.name === poem.poet)
        return (
          <HistoryPoemCard
            key={poem.poet}
            poem={poem}
            avatar={poetConfig?.avatar}
            onShare={() => copyPoemToClipboard(poem.poet, poem.finalPoem, detail.inputText)}
          />
        )
      })}

      <View className='history-detail-actions'>
        <Button className='history-share-all-btn' onTap={handleShareAll} disabled={generatingShareAll}>
          {generatingShareAll ? '生成中…' : '分享全部'}
        </Button>
        <Button className='history-delete-btn' onTap={handleDelete} disabled={deleting}>
          {deleting ? '删除中…' : '删除记录'}
        </Button>
      </View>

      <Canvas type='2d' id='share-canvas' className='share-canvas-offscreen' />

      {shareAllImage && (
        <SharePreviewModal
          imagePath={shareAllImage}
          onClose={() => setShareAllImage(null)}
        />
      )}
    </View>
  )
}
