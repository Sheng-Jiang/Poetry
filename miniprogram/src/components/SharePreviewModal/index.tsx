import { useState } from 'react'
import Taro from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import './index.css'

interface SharePreviewModalProps {
  imagePath: string
  onClose: () => void
}

export default function SharePreviewModal({ imagePath, onClose }: SharePreviewModalProps) {
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      await Taro.saveImageToPhotosAlbum({ filePath: imagePath })
      Taro.showToast({ title: '已保存到相册', icon: 'success' })
    } catch (err: any) {
      const errMsg = err?.errMsg || ''
      if (errMsg.includes('auth deny') || errMsg.includes('authorize')) {
        Taro.showToast({ title: '请在设置中开启相册权限', icon: 'none' })
      } else {
        Taro.showToast({ title: '保存失败，可长按图片手动保存', icon: 'none' })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <View className='share-preview-overlay' onTap={onClose}>
      <View className='share-preview-modal' onTap={(e) => e.stopPropagation()}>
        <Image
          src={imagePath}
          mode='widthFix'
          className='share-preview-image'
          showMenuByLongpress
        />
        <Text className='share-preview-hint'>长按图片保存，然后分享到微信/朋友圈</Text>
        <View className='share-preview-actions'>
          <View className='share-preview-save' onTap={handleSave}>
            <Text>{saving ? '保存中…' : '保存到相册'}</Text>
          </View>
          <View className='share-preview-close' onTap={onClose}>
            <Text>关闭</Text>
          </View>
        </View>
      </View>
    </View>
  )
}
