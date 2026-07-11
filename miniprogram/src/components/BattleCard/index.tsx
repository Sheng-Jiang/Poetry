import { View, Text, Image } from '@tarojs/components'
import type { PoetConfig, ModelId } from '../../services/poets'
import { MODELS } from '../../services/poets'
import './index.css'

interface CardState {
  status: 'idle' | 'retrieving' | 'generating' | 'verifying' | 'fixing' | 'done' | 'failed'
  message: string
  poem: string
  isFlipped: boolean
  shouldShake: boolean
  model: ModelId | null
}

interface BattleCardProps {
  poet: PoetConfig
  card: CardState
  onCardClick: (poetId: string) => void
  onShareClick?: (poetId: string, e: any) => void
}

export default function BattleCard({ poet, card, onCardClick, onShareClick }: BattleCardProps) {
  const isDone = card.status === 'done'
  const isFailed = card.status === 'failed'
  const isLoading = !isDone && !isFailed && card.status !== 'idle'

  const modelLabel = card.model ? MODELS.find((m) => m.id === card.model)?.label : ''

  const handleFlip = () => {
    if (isDone) {
      onCardClick(poet.id)
    }
  }

  const handleShare = (e: any) => {
    e.stopPropagation()
    if (onShareClick) {
      onShareClick(poet.id, e)
    }
  }

  return (
    <View
      className={`battle-card ${card.isFlipped ? 'flipped' : ''} ${card.shouldShake ? 'shake' : ''} status-${card.status}`}
      onTap={handleFlip}
    >
      <View className='card-inner'>
        {/* Front Side */}
        <View className='card-front'>
          <View className='poet-avatar-wrapper'>
            <Image src={poet.avatar} className='poet-avatar' mode='aspectFill' />
            {isLoading && <View className='card-loader-overlay' />}
          </View>
          <View className='card-info'>
            <View className='poet-header'>
              <Text className='poet-name'>{poet.name}</Text>
              {card.model && (
                <Text className={`model-badge model-${card.model}`}>
                  {modelLabel}
                </Text>
              )}
            </View>
            <Text className='poet-status-msg'>{card.message}</Text>
            {isLoading && (
              <View className='progress-bar-container'>
                <View className={`progress-bar-fill progress-${card.status}`} />
              </View>
            )}
          </View>
        </View>

        {/* Back Side */}
        <View className='card-back'>
          <View className='card-back-header'>
            <Text className='poet-back-name'>{poet.name} 吟作</Text>
            {card.model && (
              <Text className={`model-badge model-${card.model}`}>
                {modelLabel}
              </Text>
            )}
          </View>

          <View className='card-back-body'>
            <View className='revealed-poem'>
              {card.poem.split('\n').map((line, idx) => (
                <Text key={idx} className='revealed-line'>{line}</Text>
              ))}
            </View>
          </View>

          <View className='card-back-footer'>
            <Text className='footer-tip'>点击卡片翻回</Text>
            <View className='share-btn-wrap' onTap={handleShare}>
              <Text className='share-btn-text'>分享</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}
