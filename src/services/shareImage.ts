import type { PoetConfig } from './poets';
import { cropPrompt, wrapText } from './shareText';

export interface PoetShareInput {
  poet: PoetConfig;
  prompt: string;
  poem: string;
}

export interface BattleShareEntry {
  poet: PoetConfig;
  poem: string;
}

export interface BattleShareInput {
  entries: BattleShareEntry[];
  prompt: string;
}

const WIDTH = 750;
const SCALE = 2;
const MARGIN = 48;
const CONTENT_WIDTH = WIDTH - MARGIN * 2;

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
};

// Weight 700 is requested to mirror the existing bold-heading convention used
// elsewhere in the app (e.g. `.poet-back-name { font-weight: 700; }`); the
// Noto Serif SC family only ships 300/400/600/900 faces, so the browser's
// standard CSS font-matching resolves 700 to the nearest available face
// (600 or 900) automatically, same as it already does in the DOM UI.
const FONT_SPECS = [
  '400 24px "Noto Serif SC"',
  '600 22px "Noto Serif SC"',
  '700 44px "Noto Serif SC"',
  '700 40px "Noto Serif SC"',
  '700 30px "Noto Serif SC"',
  '700 26px "Noto Serif SC"',
  '700 18px "Noto Serif SC"',
];

export async function ensureFontsLoaded(): Promise<void> {
  await Promise.all(FONT_SPECS.map((spec) => document.fonts.load(spec)));
}

interface Section {
  height: number;
  draw: (ctx: CanvasRenderingContext2D, top: number) => void | Promise<void>;
}

function gapSection(height: number): Section {
  return { height, draw: () => {} };
}

function dividerSection(): Section {
  const height = 33;
  return {
    height,
    draw(ctx, top) {
      const y = top + height / 2;
      ctx.strokeStyle = COLORS.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGIN, y);
      ctx.lineTo(WIDTH - MARGIN, y);
      ctx.stroke();
    },
  };
}

function headerSection(): Section {
  const height = 30;
  return {
    height,
    draw(ctx, top) {
      ctx.fillStyle = COLORS.gold;
      ctx.font = '600 22px "Noto Serif SC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('声律华章 · 诗人大比拼', WIDTH / 2, top);
    },
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`头像加载失败: ${src}`));
    img.src = src;
  });
}

function drawSeal(ctx: CanvasRenderingContext2D, left: number, top: number, label: string): number {
  const height = 40;
  const paddingX = 10;
  const radius = 6;
  ctx.font = '700 18px "Noto Serif SC"';
  const textWidth = ctx.measureText(label).width;
  const width = textWidth + paddingX * 2;

  ctx.fillStyle = COLORS.sealRed;
  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.arcTo(left + width, top, left + width, top + height, radius);
  ctx.arcTo(left + width, top + height, left, top + height, radius);
  ctx.arcTo(left, top + height, left, top, radius);
  ctx.arcTo(left, top, left + width, top, radius);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = COLORS.sealText;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + paddingX, top + height / 2 + 1);
  return width;
}

function avatarNameSection(poet: PoetConfig, size: 'large' | 'compact'): Section {
  if (size === 'large') {
    const avatarDiameter = 176;
    const gapBetween = 20;
    const nameHeight = 56;
    const height = avatarDiameter + gapBetween + nameHeight;
    return {
      height,
      async draw(ctx, top) {
        const centerX = WIDTH / 2;
        const radius = avatarDiameter / 2;
        const img = await loadImage(poet.avatar);
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, top + radius, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, centerX - radius, top, avatarDiameter, avatarDiameter);
        ctx.restore();
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(centerX, top + radius, radius, 0, Math.PI * 2);
        ctx.stroke();

        const nameY = top + avatarDiameter + gapBetween;
        ctx.font = '700 44px "Noto Serif SC"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = COLORS.gold;
        ctx.fillText(poet.name, centerX, nameY);
        const nameWidth = ctx.measureText(poet.name).width;
        drawSeal(ctx, centerX + nameWidth / 2 + 20, nameY + 8, poet.sealLabel);
      },
    };
  }

  const avatarDiameter = 96;
  return {
    height: avatarDiameter,
    async draw(ctx, top) {
      const avatarLeft = MARGIN;
      const radius = avatarDiameter / 2;
      const img = await loadImage(poet.avatar);
      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarLeft + radius, top + radius, radius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, avatarLeft, top, avatarDiameter, avatarDiameter);
      ctx.restore();
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(avatarLeft + radius, top + radius, radius, 0, Math.PI * 2);
      ctx.stroke();

      const nameX = avatarLeft + avatarDiameter + 20;
      ctx.font = '700 30px "Noto Serif SC"';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(poet.name, nameX, top + radius);
      const nameWidth = ctx.measureText(poet.name).width;
      drawSeal(ctx, nameX + nameWidth + 16, top + radius - 20, poet.sealLabel);
    },
  };
}

function promptSection(measureCtx: CanvasRenderingContext2D, prompt: string): Section {
  const croppedPrompt = cropPrompt(prompt);
  measureCtx.font = '400 24px "Noto Serif SC"';
  const lines = wrapText(measureCtx, croppedPrompt, CONTENT_WIDTH);
  const labelHeight = 30;
  const lineHeight = 36;
  const height = labelHeight + lines.length * lineHeight;

  return {
    height,
    draw(ctx, top) {
      ctx.font = '600 22px "Noto Serif SC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLORS.textMuted;
      ctx.fillText('你说：', WIDTH / 2, top);

      ctx.font = '400 24px "Noto Serif SC"';
      ctx.fillStyle = COLORS.textSecondary;
      let y = top + labelHeight;
      for (const line of lines) {
        ctx.fillText(line, WIDTH / 2, y);
        y += lineHeight;
      }
    },
  };
}

function poemSection(poem: string, size: 'large' | 'compact'): Section {
  const lines = poem.split('\n').map((l) => l.trim()).filter(Boolean);
  const font = size === 'large' ? '700 40px "Noto Serif SC"' : '700 26px "Noto Serif SC"';
  const lineHeight = size === 'large' ? 64 : 42;
  const height = lines.length * lineHeight;

  return {
    height,
    draw(ctx, top) {
      ctx.font = font;
      ctx.fillStyle = COLORS.textPrimary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let y = top;
      for (const line of lines) {
        ctx.fillText(line, WIDTH / 2, y);
        y += lineHeight;
      }
    },
  };
}

function footerSection(): Section {
  const height = 26;
  return {
    height,
    draw(ctx, top) {
      ctx.font = '400 22px "Noto Serif SC"';
      ctx.fillStyle = COLORS.textMuted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('声律华章 · poetry.thekingfilter.com', WIDTH / 2, top);
    },
  };
}

async function renderSections(sections: Section[]): Promise<Blob> {
  const totalHeight = sections.reduce((sum, s) => sum + s.height, 0) + MARGIN * 2;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE;
  canvas.height = totalHeight * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.scale(SCALE, SCALE);

  const bg = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bg.addColorStop(0, COLORS.bgTop);
  bg.addColorStop(1, COLORS.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, totalHeight);

  let top = MARGIN;
  for (const section of sections) {
    await section.draw(ctx, top);
    top += section.height;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('图片生成失败'));
    }, 'image/png');
  });
}

export async function renderPoetShareCard({ poet, prompt, poem }: PoetShareInput): Promise<Blob> {
  await ensureFontsLoaded();
  const measureCtx = document.createElement('canvas').getContext('2d')!;

  const sections: Section[] = [
    headerSection(),
    gapSection(32),
    avatarNameSection(poet, 'large'),
    gapSection(32),
    dividerSection(),
    gapSection(24),
    promptSection(measureCtx, prompt),
    gapSection(24),
    dividerSection(),
    gapSection(32),
    poemSection(poem, 'large'),
    gapSection(32),
    dividerSection(),
    gapSection(24),
    footerSection(),
  ];

  return renderSections(sections);
}

export async function renderBattleShareCard({ entries, prompt }: BattleShareInput): Promise<Blob> {
  await ensureFontsLoaded();
  const measureCtx = document.createElement('canvas').getContext('2d')!;

  const sections: Section[] = [
    headerSection(),
    gapSection(24),
    promptSection(measureCtx, prompt),
    gapSection(24),
    dividerSection(),
  ];

  entries.forEach(({ poet, poem }, index) => {
    sections.push(gapSection(24));
    sections.push(avatarNameSection(poet, 'compact'));
    sections.push(gapSection(20));
    sections.push(poemSection(poem, 'compact'));
    sections.push(gapSection(24));
    if (index < entries.length - 1) {
      sections.push(dividerSection());
    }
  });

  sections.push(gapSection(8));
  sections.push(dividerSection());
  sections.push(gapSection(24));
  sections.push(footerSection());

  return renderSections(sections);
}
