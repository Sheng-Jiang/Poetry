import { useState } from 'react'
import { View, Text, Textarea, Picker, Button, Canvas } from '@tarojs/components'
import Taro, { useShareAppMessage, useShareTimeline } from '@tarojs/taro'
import { FORM_LABELS } from '@poetry/core'
import type { PoemForm } from '@poetry/core'
import { POETS, assignModels } from '../../services/poets'
import { generateBattleId, runPoetGeneration } from '../../services/battleService'
import type { PoetState } from '../../services/battleService'
import type { ModelId } from '../../services/poets'
import { copyPoemToClipboard, getWeChatShareConfig, getWeChatTimelineConfig } from '../../services/shareService'
import { renderBattleShareCard } from '../../services/shareImage'
import BattleCard from '../../components/BattleCard'
import SharePreviewModal from '../../components/SharePreviewModal'
import './index.css'

interface CardState extends PoetState {
  isFlipped: boolean
  shouldShake: boolean
  model: ModelId | null
}

const INITIAL_STATES: Record<string, CardState> = {
  libai: { poetId: 'libai', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, model: null },
  baijuyi: { poetId: 'baijuyi', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, model: null },
  liqingzhao: { poetId: 'liqingzhao', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, model: null },
  sushi: { poetId: 'sushi', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, model: null },
}

const FORM_OPTIONS = Object.entries(FORM_LABELS).map(([value, label]) => ({
  value: value as PoemForm,
  label: label,
}))

export default function Index() {
  const [inputText, setInputText] = useState('')
  const [formIndex, setFormIndex] = useState(1) // Defaults to 7-jueju
  const [cards, setCards] = useState<Record<string, CardState>>(INITIAL_STATES)
  const [isFighting, setIsFighting] = useState(false)
  const [shareAllImage, setShareAllImage] = useState<string | null>(null)
  const [generatingShareAll, setGeneratingShareAll] = useState(false)

  const selectedForm = FORM_OPTIONS[formIndex].value

  const handleStartBattle = async () => {
    if (!inputText.trim()) return

    setIsFighting(true)
    const modelAssignments = assignModels()
    const battleId = generateBattleId()

    // Reset card states
    const newStates: Record<string, CardState> = {}
    Object.keys(INITIAL_STATES).forEach((key) => {
      newStates[key] = {
        ...INITIAL_STATES[key],
        status: 'retrieving',
        message: '准备就绪…',
        model: modelAssignments[key as keyof typeof modelAssignments],
      }
    })
    setCards(newStates)

    const poetsList = Object.keys(INITIAL_STATES) as Array<'libai' | 'baijuyi' | 'liqingzhao' | 'sushi'>

    await Promise.all(
      poetsList.map(async (poetId) => {
        try {
          await runPoetGeneration(
            inputText,
            poetId,
            modelAssignments[poetId],
            selectedForm,
            battleId,
            (progress: PoetState) => {
              setCards((prev) => ({
                ...prev,
                [poetId]: {
                  ...prev[poetId],
                  status: progress.status,
                  message: progress.message,
                  poem: progress.poem,
                  isFullyValid: progress.isFullyValid,
                  errors: progress.errors,
                  rounds: progress.rounds,
                },
              }))
            }
          )

          // Success: Shake card and complete
          setCards((prev) => ({
            ...prev,
            [poetId]: {
              ...prev[poetId],
              status: 'done',
              shouldShake: true,
            },
          }))

          setTimeout(() => {
            setCards((prev) => ({
              ...prev,
              [poetId]: {
                ...prev[poetId],
                shouldShake: false,
              },
            }))
          }, 800)
        } catch (err: any) {
          // Failed - expose exact error message for debugging
          const errMsg = err.message || '此诗人今日灵感全无'
          setCards((prev) => ({
            ...prev,
            [poetId]: {
              ...prev[poetId],
              status: 'failed',
              message: errMsg,
              shouldShake: true,
            },
          }))

          setTimeout(() => {
            setCards((prev) => ({
              ...prev,
              [poetId]: {
                ...prev[poetId],
                shouldShake: false,
              },
            }))
          }, 800)
        }
      })
    )

    setIsFighting(false)
  }

  const handleCardClick = (poetId: string) => {
    const card = cards[poetId]
    if (card.status !== 'done' && card.status !== 'failed') return
    if (card.status === 'failed') return

    setCards((prev) => ({
      ...prev,
      [poetId]: {
        ...prev[poetId],
        isFlipped: !prev[poetId].isFlipped,
      },
    }))
  }

  useShareAppMessage(() => {
    const finishedPoet = Object.values(cards).find((c) => c.status === 'done')
    if (finishedPoet) {
      const poetConfig = POETS.find((p) => p.id === finishedPoet.poetId)
      // 海报已生成时用它作卡片图，否则微信退回页面截图
      return getWeChatShareConfig(
        poetConfig?.name,
        finishedPoet.poem,
        inputText,
        shareAllImage ?? undefined
      )
    }
    return getWeChatShareConfig(undefined, undefined, undefined, shareAllImage ?? undefined)
  })

  useShareTimeline(() => {
    const finishedPoet = Object.values(cards).find((c) => c.status === 'done')
    if (finishedPoet) {
      const poetConfig = POETS.find((p) => p.id === finishedPoet.poetId)
      return getWeChatTimelineConfig(
        poetConfig?.name,
        finishedPoet.poem,
        inputText,
        shareAllImage ?? undefined
      )
    }
    return getWeChatTimelineConfig(undefined, undefined, undefined, shareAllImage ?? undefined)
  })

  const handleShareClick = (poetId: string) => {
    const card = cards[poetId]
    if (card.status === 'done') {
      const poetConfig = POETS.find((p) => p.id === poetId)
      if (poetConfig) {
        copyPoemToClipboard(poetConfig.name, card.poem, inputText)
      }
    }
  }

  const hasFinishedPoet = Object.values(cards).some((c) => c.status === 'done')

  const handleShareAll = async () => {
    const entries = POETS
      .filter((p) => cards[p.id].status === 'done')
      .map((p) => ({ poet: p, poem: cards[p.id].poem }))
    if (entries.length === 0) return

    setGeneratingShareAll(true)
    try {
      const tempFilePath = await renderBattleShareCard({ entries, prompt: inputText })
      setShareAllImage(tempFilePath)
    } catch {
      Taro.showToast({ title: '生成分享图失败，请重试', icon: 'none' })
    } finally {
      setGeneratingShareAll(false)
    }
  }

  return (
    <View className='battle-container'>
      <View className='battle-intro'>
        <View className='history-entry' onTap={() => Taro.navigateTo({ url: '/pages/history/index' })}>
          <Text className='history-entry-text'>我的诗 ›</Text>
        </View>
        <Text className='battle-title'>诗人大比拼</Text>
        <Text className='battle-subtitle'>
          拟景绘意，群贤共竞。输入意境或画面，四位历史大诗人将齐聚一堂，在后台由 混元、通义、DeepSeek、智谱 各自驱策进行同场竞技与声律校正。
        </Text>
      </View>

      <View className='battle-input-panel'>
        <View className='input-group'>
          <Text className='input-label'>意境景致 (200字以内):</Text>
          <Textarea
            className='battle-textarea'
            placeholder='例如：夜深了，窗外下着小雨，我想起了远方的家人。'
            maxlength={200}
            value={inputText}
            onInput={(e) => setInputText(e.detail.value)}
            disabled={isFighting}
          />
          <Text className='char-counter'>{inputText.length}/200</Text>
        </View>

        <View className='input-row'>
          <View className='input-group flex-1'>
            <Text className='input-label'>比拼诗体:</Text>
            <Picker
              mode='selector'
              range={FORM_OPTIONS.map((o) => o.label)}
              value={formIndex}
              onChange={(e) => setFormIndex(Number(e.detail.value))}
              disabled={isFighting}
            >
              <View className='battle-picker-value'>
                {FORM_OPTIONS[formIndex].label}
              </View>
            </Picker>
          </View>

          <Button
            className='battle-btn'
            onTap={handleStartBattle}
            disabled={isFighting || !inputText.trim()}
          >
            {isFighting ? '切磋中…' : '群贤挥毫'}
          </Button>
        </View>
      </View>

      <View className='battle-grid'>
        {POETS.map((poet) => (
          <BattleCard
            key={poet.id}
            poet={poet}
            card={cards[poet.id]}
            onCardClick={handleCardClick}
            onShareClick={handleShareClick}
          />
        ))}
      </View>

      {hasFinishedPoet && (
        <View className='battle-share-all'>
          <Button
            className='share-all-btn'
            onTap={handleShareAll}
            disabled={generatingShareAll}
          >
            {generatingShareAll ? '生成中…' : '分享全部'}
          </Button>
        </View>
      )}

      {/* 离屏绘图画布：用于生成"分享全部"长图，视觉上移出屏幕外，尺寸在 shareImage.ts 内动态设置 */}
      <Canvas type='2d' id='share-canvas' className='share-canvas-offscreen' />

      {shareAllImage && (
        <SharePreviewModal
          imagePath={shareAllImage}
          onClose={() => setShareAllImage(null)}
        />
      )}

      <View className='ai-label-footer'>
        <Text className='ai-label-text'>内容由 AI 生成 • 仅供参考与娱乐</Text>
      </View>
    </View>
  )
}
