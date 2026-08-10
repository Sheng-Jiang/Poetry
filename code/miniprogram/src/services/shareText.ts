interface MeasurableContext {
  measureText: (text: string) => { width: number }
}

export function cropPrompt(text: string, maxChars = 20): string {
  const trimmed = text.trim()
  const chars = Array.from(trimmed)
  if (chars.length <= maxChars) return trimmed
  return `${chars.slice(0, maxChars).join('')}…`
}

export function wrapText(ctx: MeasurableContext, text: string, maxWidth: number): string[] {
  const chars = Array.from(text)
  const lines: string[] = []
  let current = ''
  for (const char of chars) {
    const candidate = current + char
    if (current !== '' && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current)
      current = char
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines
}
