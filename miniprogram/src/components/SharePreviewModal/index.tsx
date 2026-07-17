import { useState } from 'react'
import Taro from '@tarojs/taro'
import { View, Text, Image, Button } from '@tarojs/components'
import './index.css'

interface SharePreviewModalProps {
  imagePath: string
  onClose: () => void
}

interface WxShareApi {
  showShareImageMenu?: (opts: {
    path: string
    success?: () => void
    fail?: (err: { errMsg?: string }) => void
  }) => void
}

// Taro 4.2 未在 weapp 侧暴露 showShareImageMenu，故直接取 wx 全局。
// 该接口唤起微信原生图片分享面板：发送给朋友/群、保存、收藏都在其中；
// 朋友圈入口需基础库 3.8.2+，且要求图片不含二维码（本海报只有文字与头像，不受限）。
// 低版本客户端没有此接口，降级回 saveImageToPhotosAlbum。
function wxShare(): WxShareApi['showShareImageMenu'] {
  return (globalThis as unknown as { wx?: WxShareApi }).wx?.showShareImageMenu
}

export default function SharePreviewModal({ imagePath, onClose }: SharePreviewModalProps) {
  const [busy, setBusy] = useState(false)
  const canShareImage = typeof wxShare() === 'function'

  const handleShareImage = () => {
    const api = wxShare()
    if (!api) return
    setBusy(true)
    api({
      path: imagePath,
      success: () => setBusy(false),
      fail: (err) => {
        setBusy(false)
        // 用户在面板里点取消同样走 fail，不应弹错误打扰
        const errMsg = err?.errMsg || ''
        if (!errMsg.includes('cancel')) {
          Taro.showToast({ title: '分享失败，可长按图片保存后手动分享', icon: 'none' })
        }
      },
    })
  }

  const handleSave = async () => {
    setBusy(true)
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
      setBusy(false)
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
        <Text className='share-preview-hint'>
          {canShareImage
            ? '分享图片可发给好友、微信群或朋友圈'
            : '长按图片保存，然后分享到微信/朋友圈'}
        </Text>
        <View className='share-preview-actions'>
          {canShareImage ? (
            <View className='share-preview-save' onTap={handleShareImage}>
              <Text>{busy ? '打开中…' : '分享图片'}</Text>
            </View>
          ) : (
            <View className='share-preview-save' onTap={handleSave}>
              <Text>{busy ? '保存中…' : '保存到相册'}</Text>
            </View>
          )}
          {/* open-type='share' 触发页面的 useShareAppMessage：转发的是可点击的小程序卡片，
              与上面的"分享图片"是两条不同的路径（卡片能点进来，图片不能）。 */}
          <Button className='share-preview-card' openType='share' plain>
            转发小程序
          </Button>
          <View className='share-preview-close' onTap={onClose}>
            <Text>关闭</Text>
          </View>
        </View>
      </View>
    </View>
  )
}
