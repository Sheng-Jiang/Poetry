import Taro from '@tarojs/taro'
import type { PoetConfig } from './poets'
import { cropPrompt, wrapText } from './shareText'

export interface BattleShareEntry {
  poet: PoetConfig
  poem: string
}

export interface BattleShareInput {
  entries: BattleShareEntry[]
  prompt: string
}

const WIDTH = 750
const MARGIN = 48
const CONTENT_WIDTH = WIDTH - MARGIN * 2

const COLORS = {
  bgTop: '#161a22',
  bgBottom: '#0b0d10',
  gold: '#d4b170',
  textPrimary: '#f1f5f9',
  textSecondary: '#94a3b8',
  textMuted: '#64748b',
  divider: 'rgba(212, 177, 112, 0.35)',
  sealRed: '#a8322d',
  sealText: '#f5efe6',
}

// 小程序未加载自定义字体（无 wx.loadFontFace），"Noto Serif SC" 落空时
// 由 canvas 字体解析自动回退到 serif，与网页版 CSS 的降级方式一致。
const FONT_FAMILY = '"Noto Serif SC", serif'

interface Section {
  height: number
  draw: (ctx: any, top: number) => void | Promise<void>
}

function gapSection(height: number): Section {
  return { height, draw: () => {} }
}

function dividerSection(): Section {
  const height = 33
  return {
    height,
    draw(ctx, top) {
      const y = top + height / 2
      ctx.strokeStyle = COLORS.divider
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(MARGIN, y)
      ctx.lineTo(WIDTH - MARGIN, y)
      ctx.stroke()
    },
  }
}

function headerSection(): Section {
  const height = 30
  return {
    height,
    draw(ctx, top) {
      ctx.fillStyle = COLORS.gold
      ctx.font = `600 22px ${FONT_FAMILY}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillText('声律华章 · 诗人大比拼', WIDTH / 2, top)
    },
  }
}

function loadImage(canvas: any, src: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const img = canvas.createImage()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`头像加载失败: ${src}`))
    img.src = src
  })
}

function drawSeal(ctx: any, left: number, top: number, label: string): number {
  const height = 40
  const paddingX = 10
  const radius = 6
  ctx.font = `700 18px ${FONT_FAMILY}`
  const textWidth = ctx.measureText(label).width
  const width = textWidth + paddingX * 2

  ctx.fillStyle = COLORS.sealRed
  ctx.beginPath()
  ctx.moveTo(left + radius, top)
  ctx.arcTo(left + width, top, left + width, top + height, radius)
  ctx.arcTo(left + width, top + height, left, top + height, radius)
  ctx.arcTo(left, top + height, left, top, radius)
  ctx.arcTo(left, top, left + width, top, radius)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = COLORS.sealText
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, left + paddingX, top + height / 2 + 1)
  return width
}

function avatarNameSection(canvas: any, poet: PoetConfig, size: 'large' | 'compact'): Section {
  if (size === 'large') {
    const avatarDiameter = 176
    const gapBetween = 20
    const nameHeight = 56
    const height = avatarDiameter + gapBetween + nameHeight
    return {
      height,
      async draw(ctx, top) {
        const centerX = WIDTH / 2
        const radius = avatarDiameter / 2
        const img = await loadImage(canvas, poet.avatar)
        ctx.save()
        ctx.beginPath()
        ctx.arc(centerX, top + radius, radius, 0, Math.PI * 2)
        ctx.closePath()
        ctx.clip()
        ctx.drawImage(img, centerX - radius, top, avatarDiameter, avatarDiameter)
        ctx.restore()
        ctx.strokeStyle = COLORS.gold
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(centerX, top + radius, radius, 0, Math.PI * 2)
        ctx.stroke()

        const nameY = top + avatarDiameter + gapBetween
        ctx.font = `700 44px ${FONT_FAMILY}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        ctx.fillStyle = COLORS.gold
        ctx.fillText(poet.name, centerX, nameY)
        const nameWidth = ctx.measureText(poet.name).width
        drawSeal(ctx, centerX + nameWidth / 2 + 20, nameY + 8, poet.sealLabel)
      },
    }
  }

  const avatarDiameter = 96
  return {
    height: avatarDiameter,
    async draw(ctx, top) {
      const avatarLeft = MARGIN
      const radius = avatarDiameter / 2
      const img = await loadImage(canvas, poet.avatar)
      ctx.save()
      ctx.beginPath()
      ctx.arc(avatarLeft + radius, top + radius, radius, 0, Math.PI * 2)
      ctx.closePath()
      ctx.clip()
      ctx.drawImage(img, avatarLeft, top, avatarDiameter, avatarDiameter)
      ctx.restore()
      ctx.strokeStyle = COLORS.gold
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(avatarLeft + radius, top + radius, radius, 0, Math.PI * 2)
      ctx.stroke()

      const nameX = avatarLeft + avatarDiameter + 20
      ctx.font = `700 30px ${FONT_FAMILY}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = COLORS.gold
      ctx.fillText(poet.name, nameX, top + radius)
      const nameWidth = ctx.measureText(poet.name).width
      drawSeal(ctx, nameX + nameWidth + 16, top + radius - 20, poet.sealLabel)
    },
  }
}

function promptSection(measureCtx: any, prompt: string): Section {
  const croppedPrompt = cropPrompt(prompt)
  measureCtx.font = `400 24px ${FONT_FAMILY}`
  const lines = wrapText(measureCtx, croppedPrompt, CONTENT_WIDTH)
  const labelHeight = 30
  const lineHeight = 36
  const height = labelHeight + lines.length * lineHeight

  return {
    height,
    draw(ctx, top) {
      ctx.font = `600 22px ${FONT_FAMILY}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillStyle = COLORS.textMuted
      ctx.fillText('你说：', WIDTH / 2, top)

      ctx.font = `400 24px ${FONT_FAMILY}`
      ctx.fillStyle = COLORS.textSecondary
      let y = top + labelHeight
      for (const line of lines) {
        ctx.fillText(line, WIDTH / 2, y)
        y += lineHeight
      }
    },
  }
}

function poemSection(poem: string, size: 'large' | 'compact'): Section {
  const lines = poem.split('\n').map((l) => l.trim()).filter(Boolean)
  const font = size === 'large' ? `700 40px ${FONT_FAMILY}` : `700 26px ${FONT_FAMILY}`
  const lineHeight = size === 'large' ? 64 : 42
  const height = lines.length * lineHeight

  return {
    height,
    draw(ctx, top) {
      ctx.font = font
      ctx.fillStyle = COLORS.textPrimary
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      let y = top
      for (const line of lines) {
        ctx.fillText(line, WIDTH / 2, y)
        y += lineHeight
      }
    },
  }
}

function footerSection(): Section {
  const height = 26
  return {
    height,
    draw(ctx, top) {
      ctx.font = `400 22px ${FONT_FAMILY}`
      ctx.fillStyle = COLORS.textMuted
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillText('声律华章 · 诗人大比拼', WIDTH / 2, top)
    },
  }
}

function getCanvasNode(selector: string): Promise<any> {
  return new Promise((resolve, reject) => {
    Taro.createSelectorQuery()
      .select(selector)
      .node((res) => {
        if (res && res.node) resolve(res.node)
        else reject(new Error('未找到画布节点，请稍后重试'))
      })
      .exec()
  })
}

async function renderSections(canvas: any, ctx: any, sections: Section[]): Promise<string> {
  const totalHeight = sections.reduce((sum, s) => sum + s.height, 0) + MARGIN * 2
  const dpr = Taro.getSystemInfoSync().pixelRatio || 2
  canvas.width = WIDTH * dpr
  canvas.height = totalHeight * dpr
  ctx.scale(dpr, dpr)

  const bg = ctx.createLinearGradient(0, 0, 0, totalHeight)
  bg.addColorStop(0, COLORS.bgTop)
  bg.addColorStop(1, COLORS.bgBottom)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, WIDTH, totalHeight)

  let top = MARGIN
  for (const section of sections) {
    await section.draw(ctx, top)
    top += section.height
  }

  return new Promise((resolve, reject) => {
    Taro.canvasToTempFilePath({
      canvas,
      success: (res) => resolve(res.tempFilePath),
      fail: (err) => reject(new Error(err.errMsg || '图片生成失败')),
    })
  })
}

/** 画布节点必须已挂载在页面 WXML 中（可视觉隐藏），selector 指向它的 id。 */
export async function renderBattleShareCard(
  { entries, prompt }: BattleShareInput,
  canvasSelector = '#share-canvas'
): Promise<string> {
  const canvas = await getCanvasNode(canvasSelector)
  const ctx = canvas.getContext('2d')

  const sections: Section[] = [
    headerSection(),
    gapSection(24),
    promptSection(ctx, prompt),
    gapSection(24),
    dividerSection(),
  ]

  entries.forEach(({ poet, poem }, index) => {
    sections.push(gapSection(24))
    sections.push(avatarNameSection(canvas, poet, 'compact'))
    sections.push(gapSection(20))
    sections.push(poemSection(poem, 'compact'))
    sections.push(gapSection(24))
    if (index < entries.length - 1) {
      sections.push(dividerSection())
    }
  })

  sections.push(gapSection(8))
  sections.push(dividerSection())
  sections.push(gapSection(24))
  sections.push(footerSection())

  return renderSections(canvas, ctx, sections)
}
