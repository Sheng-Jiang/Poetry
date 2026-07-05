import { View, Textarea, Text } from '@tarojs/components'
import type { Intent } from '@poetry/core'
import { PROSE_CHAR_LIMIT } from '@poetry/core'
import './index.css'

interface SmartComposerProps {
  inputText: string
  intent: Intent
  onTextChange: (text: string) => void
}

export default function SmartComposer({ inputText, intent, onTextChange }: SmartComposerProps) {
  return (
    <View className='composer-card'>
      <View className='card-title'>
        <Text>智能诗笺</Text>
      </View>

      <Textarea
        className='composer-textarea'
        placeholder='输入一首诗，如「白日依山尽，黄河入海流……」'
        value={inputText}
        onInput={(e) => onTextChange(e.detail.value)}
      />

      <View className={`intent-banner intent-${intent.kind}`}>
        {intent.kind === 'empty' && (
          <Text className='intent-msg'>✍️ 输入一首诗，我来为你逐字校验格律。</Text>
        )}
        {intent.kind === 'prose' && (
          <Text className='intent-msg'>
            检测到 {intent.charCount} 字自由文本——本页暂只支持整首诗的格律校验（20/28/40/56 字）。
          </Text>
        )}
        {intent.kind === 'poem' && (
          <Text className='intent-msg'>
            ✓ 这看起来是一首 {intent.formInfo.label}（{intent.charCount} 字）——已在下方为你逐字校验格律。
          </Text>
        )}
        {intent.kind === 'too-long' && (
          <Text className='intent-msg intent-warn'>
            ⚠️ 文字偏长（{intent.charCount} 字，上限 {PROSE_CHAR_LIMIT} 字）。
          </Text>
        )}
      </View>
    </View>
  )
}
