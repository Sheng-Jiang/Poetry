import { useState } from 'react'
import { View, Text, Textarea, Picker, Button } from '@tarojs/components'
import Taro, { useShareAppMessage } from '@tarojs/taro'
import { FORM_LABELS } from '@poetry/core'
import type { PoemForm } from '@poetry/core'
import { POETS, assignModels } from '../../services/poets'
import { runPoetGeneration } from '../../services/battleService'
import type { PoetState } from '../../services/battleService'
import type { ModelId } from '../../services/poets'
import { copyPoemToClipboard, getWeChatShareConfig } from '../../services/shareService'
import BattleCard from '../../components/BattleCard'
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

export default function BattlePage() {
  const [inputText, setInputText] = useState('')
  const [formIndex, setFormIndex] = useState(1) // Defaults to 7-jueju
  const [cards, setCards] = useState<Record<string, CardState>>(INITIAL_STATES)
  const [isFighting, setIsFighting] = useState(false)

  const selectedForm = FORM_OPTIONS[formIndex].value

  const handleStartBattle = async () => {
    if (!inputText.trim()) return

    setIsFighting(true)
    const modelAssignments = assignModels()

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
        } catch {
          // Failed
          setCards((prev) => ({
            ...prev,
            [poetId]: {
              ...prev[poetId],
              status: 'failed',
              message: '此诗人今日灵感全无',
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
      return getWeChatShareConfig(poetConfig?.name, finishedPoet.poem, inputText)
    }
    return getWeChatShareConfig()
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

  const navigateToComposer = () => {
    Taro.redirectTo({ url: '/pages/index/index' })
  }

  return (
    <View className='battle-container'>
      <View className='view-toggle-bar'>
        <Button className='toggle-btn' onTap={navigateToComposer}>格律写诗</Button>
        <Button className='toggle-btn active'>诗人大比拼</Button>
      </View>
      <View className='battle-intro'>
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

      <View className='ai-label-footer'>
        <Text className='ai-label-text'>内容由 AI 生成 • 仅供参考与娱乐</Text>
      </View>
    </View>
  )
}
