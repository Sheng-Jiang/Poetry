import { View, Text } from '@tarojs/components'
import { checkPoem } from '@poetry/core'
import './index.css'

export default function Index() {
  const result = checkPoem('白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。')
  return (
    <View className='index'>
      <Text>{result.isValid ? `格律合格：${result.title}` : '未合格'}</Text>
    </View>
  )
}
