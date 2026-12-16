import type { TranslationResult } from './types';

export interface CringeSeverity {
  level: 'low' | 'medium' | 'high';
  label: string;
}

/**
 * Map a 0-100 cringe score to its color-coded severity bucket and display label.
 */
export function getCringeSeverity(score: number): CringeSeverity {
  const safeScore = Number.isFinite(score) ? score : 0;
  if (safeScore <= 30) {
    return { level: 'low', label: 'Grounded' };
  }
  if (safeScore <= 65) {
    return { level: 'medium', label: 'Mildly Cringe' };
  }
  return { level: 'high', label: 'Peak Cringe' };
}

/**
 * Format a TranslationResult into a concise plain-text snippet for clipboard sharing.
 */
export function formatRoastForClipboard(result: TranslationResult): string {
  const score = Number.isFinite(result.cringe_score)
    ? Math.max(0, Math.min(100, Math.round(result.cringe_score)))
    : 0;
  const severity = getCringeSeverity(score);
  const plainEnglish =
    typeof result.plain_english === 'string' ? result.plain_english.trim() : '';
  const roast =
    typeof result.one_line_roast === 'string'
      ? result.one_line_roast.trim()
      : '';
  return [
    `Cringe Score: ${score}/100 (${severity.label})`,
    `Plain English: ${plainEnglish}`,
    `One-Line Roast: "${roast}"`,
  ].join('\n');
}

const SEVERITY_PALETTE: Record<
  CringeSeverity['level'],
  {
    accent: string;
    bg: string;
    border: string;
    pillBg: string;
  }
> = {
  low: {
    accent: '#34d399',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.38)',
    pillBg: 'rgba(16, 185, 129, 0.18)',
  },
  medium: {
    accent: '#fbbf24',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.42)',
    pillBg: 'rgba(245, 158, 11, 0.18)',
  },
  high: {
    accent: '#f87171',
    bg: 'rgba(239, 68, 68, 0.13)',
    border: 'rgba(239, 68, 68, 0.42)',
    pillBg: 'rgba(239, 68, 68, 0.2)',
  },
};

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, Helvetica, Arial, sans-serif";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      continue;
    }

    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
        }
        // Handle single ultra-long token gracefully
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const char of word) {
            if (ctx.measureText(chunk + char).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

interface PillLayoutItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function layoutBuzzwordPills(
  ctx: CanvasRenderingContext2D,
  words: string[],
  startX: number,
  startY: number,
  maxWidth: number,
): { items: PillLayoutItem[]; totalHeight: number } {
  const pillHeight = 26;
  const padX = 11;
  const gapX = 8;
  const gapY = 8;

  const items: PillLayoutItem[] = [];
  let cursorX = startX;
  let cursorY = startY;

  for (const rawWord of words) {
    const label = `#${rawWord.replace(/\s+/g, '')}`;
    const textWidth = ctx.measureText(label).width;
    const pillWidth = Math.min(maxWidth, Math.ceil(textWidth + padX * 2));

    if (cursorX > startX && cursorX + pillWidth > startX + maxWidth) {
      cursorX = startX;
      cursorY += pillHeight + gapY;
    }

    items.push({
      text: label,
      x: cursorX,
      y: cursorY,
      width: pillWidth,
      height: pillHeight,
    });

    cursorX += pillWidth + gapX;
  }

  const totalHeight =
    items.length > 0 ? cursorY - startY + pillHeight : 0;

  return { items, totalHeight };
}

function formatReceiptTimestamp(date: Date): string {
  try {
    const datePart = date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const timePart = date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${datePart} · ${timePart}`;
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/**
 * Render a 600px-wide (2x retina / 1200px physical) dark-mode Reality Receipt PNG
 * using an offscreen HTML5 <canvas> and return it as a Blob.
 */
export async function generateRealityReceiptBlob(
  result: TranslationResult,
): Promise<Blob> {
  const LOGICAL_WIDTH = 600;
  const SCALE = 2;
  const OUTER_MARGIN = 24;
  const CARD_X = OUTER_MARGIN;
  const CARD_Y = OUTER_MARGIN;
  const CARD_WIDTH = LOGICAL_WIDTH - OUTER_MARGIN * 2;
  const CARD_PAD_X = 24;
  const CONTENT_X = CARD_X + CARD_PAD_X;
  const CONTENT_WIDTH = CARD_WIDTH - CARD_PAD_X * 2;

  const severity = getCringeSeverity(result.cringe_score);
  const palette = SEVERITY_PALETTE[severity.level];
  const timestamp = formatReceiptTimestamp(new Date());

  if (typeof document === 'undefined') {
    throw new Error('Document is unavailable for receipt rendering.');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  const safePlainEnglish =
    typeof result.plain_english === 'string' && result.plain_english.trim()
      ? result.plain_english.trim()
      : 'No translation available.';
  const safeRoast =
    typeof result.one_line_roast === 'string' && result.one_line_roast.trim()
      ? result.one_line_roast.trim()
      : 'No roast available.';

  // --- Measure pass ---
  ctx.font = `400 15px ${FONT_STACK}`;
  const translationLineHeight = 23;
  const translationLines = wrapText(ctx, safePlainEnglish, CONTENT_WIDTH);

  const roastPadX = 16;
  const roastPadY = 13;
  const roastContentWidth = CONTENT_WIDTH - roastPadX * 2 - 4;
  ctx.font = `500 14px ${FONT_STACK}`;
  const roastLineHeight = 21;
  const roastLines = wrapText(
    ctx,
    `\u201C${safeRoast}\u201D`,
    roastContentWidth,
  );
  const roastBoxHeight =
    roastPadY + 18 + roastLines.length * roastLineHeight + roastPadY - 2;

  ctx.font = `500 12px ${FONT_STACK}`;
  const buzzwords = Array.isArray(result.buzzwords_detected)
    ? result.buzzwords_detected
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .slice(0, 6)
    : [];
  const buzzwordLayout = layoutBuzzwordPills(
    ctx,
    buzzwords,
    CONTENT_X,
    0,
    CONTENT_WIDTH,
  );

  // Vertical layout calculation
  const HEADER_TOP = CARD_Y + 24;
  const HEADER_HEIGHT = 24;
  const DIVIDER_1_Y = HEADER_TOP + HEADER_HEIGHT + 14;
  const SCORE_BOX_Y = DIVIDER_1_Y + 18;
  const SCORE_BOX_HEIGHT = 68;
  const TRANSLATION_LABEL_Y = SCORE_BOX_Y + SCORE_BOX_HEIGHT + 22;
  const TRANSLATION_TEXT_Y = TRANSLATION_LABEL_Y + 18;
  const ROAST_BOX_Y =
    TRANSLATION_TEXT_Y + translationLines.length * translationLineHeight + 18;

  let nextSectionY = ROAST_BOX_Y + roastBoxHeight + 20;
  const BUZZWORDS_LABEL_Y = nextSectionY;
  const BUZZWORDS_PILLS_Y = BUZZWORDS_LABEL_Y + 16;

  if (buzzwords.length > 0) {
    nextSectionY = BUZZWORDS_PILLS_Y + buzzwordLayout.totalHeight + 22;
  }

  const FOOTER_DIVIDER_Y = nextSectionY;
  const FOOTER_TEXT_Y = FOOTER_DIVIDER_Y + 22;
  const CARD_BOTTOM = FOOTER_TEXT_Y + 20;
  const CARD_HEIGHT = CARD_BOTTOM - CARD_Y;
  const LOGICAL_HEIGHT = CARD_BOTTOM + OUTER_MARGIN;

  // --- Configure 2x Retina backing store ---
  canvas.width = LOGICAL_WIDTH * SCALE;
  canvas.height = LOGICAL_HEIGHT * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'top';

  // Outer dark backdrop
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  // Main receipt card
  drawRoundedRect(ctx, CARD_X, CARD_Y, CARD_WIDTH, CARD_HEIGHT, 16);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#1e293b';
  ctx.stroke();

  // Subtle top accent strip clipped to card rounded corners
  ctx.save();
  drawRoundedRect(ctx, CARD_X, CARD_Y, CARD_WIDTH, CARD_HEIGHT, 16);
  ctx.clip();
  ctx.fillStyle = palette.accent;
  ctx.fillRect(CARD_X, CARD_Y, CARD_WIDTH, 4);
  ctx.restore();

  // Header: title + timestamp
  ctx.font = `700 13.5px ${FONT_STACK}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.fillText('LINKEDIN REALITY RECEIPT', CONTENT_X, HEADER_TOP + 3);

  ctx.font = `500 11.5px ${FONT_STACK}`;
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText(timestamp, CONTENT_X + CONTENT_WIDTH, HEADER_TOP + 5);
  ctx.textAlign = 'left';

  // Header divider
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(CONTENT_X, DIVIDER_1_Y);
  ctx.lineTo(CONTENT_X + CONTENT_WIDTH, DIVIDER_1_Y);
  ctx.stroke();

  // Prominent color-coded Cringe Score badge
  drawRoundedRect(
    ctx,
    CONTENT_X,
    SCORE_BOX_Y,
    CONTENT_WIDTH,
    SCORE_BOX_HEIGHT,
    12,
  );
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.font = `700 10.5px ${FONT_STACK}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('CRINGE SCORE', CONTENT_X + 16, SCORE_BOX_Y + 12);

  ctx.font = `800 26px ${FONT_STACK}`;
  ctx.fillStyle = palette.accent;
  const scoreText = `${result.cringe_score}`;
  ctx.fillText(scoreText, CONTENT_X + 16, SCORE_BOX_Y + 29);

  const scoreWidth = ctx.measureText(scoreText).width;
  ctx.font = `600 16px ${FONT_STACK}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(' / 100', CONTENT_X + 16 + scoreWidth, SCORE_BOX_Y + 37);

  // Severity label pill on right side of score box
  ctx.font = `700 12px ${FONT_STACK}`;
  const labelWidth = ctx.measureText(severity.label).width;
  const pillW = Math.ceil(labelWidth + 24);
  const pillH = 28;
  const pillX = CONTENT_X + CONTENT_WIDTH - pillW - 16;
  const pillY = SCORE_BOX_Y + Math.round((SCORE_BOX_HEIGHT - pillH) / 2);

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 999);
  ctx.fillStyle = palette.pillBg;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = palette.accent;
  ctx.textAlign = 'center';
  ctx.fillText(severity.label, pillX + pillW / 2, pillY + 7);
  ctx.textAlign = 'left';

  // Plain-English Translation section
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('PLAIN ENGLISH', CONTENT_X, TRANSLATION_LABEL_Y);

  ctx.font = `400 15px ${FONT_STACK}`;
  ctx.fillStyle = '#f1f5f9';
  translationLines.forEach((line, index) => {
    ctx.fillText(line, CONTENT_X, TRANSLATION_TEXT_Y + index * translationLineHeight);
  });

  // Highlighted One-Line Roast callout box
  drawRoundedRect(ctx, CONTENT_X, ROAST_BOX_Y, CONTENT_WIDTH, roastBoxHeight, 10);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.fill();

  // Left accent bar inside callout box
  ctx.save();
  drawRoundedRect(ctx, CONTENT_X, ROAST_BOX_Y, CONTENT_WIDTH, roastBoxHeight, 10);
  ctx.clip();
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(CONTENT_X, ROAST_BOX_Y, 4, roastBoxHeight);
  ctx.restore();

  ctx.font = `700 10.5px ${FONT_STACK}`;
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('REAL INTENT', CONTENT_X + roastPadX + 2, ROAST_BOX_Y + roastPadY);

  ctx.font = `500 14px ${FONT_STACK}`;
  ctx.fillStyle = '#e0f2fe';
  roastLines.forEach((line, index) => {
    ctx.fillText(
      line,
      CONTENT_X + roastPadX + 2,
      ROAST_BOX_Y + roastPadY + 18 + index * roastLineHeight,
    );
  });

  // Detected Buzzword Tags as pill badges
  if (buzzwords.length > 0) {
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('BUZZWORDS DETECTED', CONTENT_X, BUZZWORDS_LABEL_Y);

    ctx.font = `500 12px ${FONT_STACK}`;
    const finalPills = layoutBuzzwordPills(
      ctx,
      buzzwords,
      CONTENT_X,
      BUZZWORDS_PILLS_Y,
      CONTENT_WIDTH,
    );

    for (const pill of finalPills.items) {
      drawRoundedRect(ctx, pill.x, pill.y, pill.width, pill.height, 999);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#334155';
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(pill.text, pill.x + 11, pill.y + 6);
    }
  }

  // Footer watermark
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(CONTENT_X, FOOTER_DIVIDER_Y);
  ctx.lineTo(CONTENT_X + CONTENT_WIDTH, FOOTER_DIVIDER_Y);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = `600 11.5px ${FONT_STACK}`;
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'center';
  ctx.fillText(
    'Decoded by LinkedIn Jargon Translator',
    LOGICAL_WIDTH / 2,
    FOOTER_TEXT_Y,
  );
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to export receipt image.'));
      }
    }, 'image/png');
  });
}

/**
 * Generate a 2x Retina Reality Receipt PNG and trigger a local browser download.
 */
export async function downloadRealityReceiptPng(
  result: TranslationResult,
): Promise<void> {
  const blob = await generateRealityReceiptBlob(result);
  const url = URL.createObjectURL(blob);
  const score = Number.isFinite(result.cringe_score)
    ? Math.max(0, Math.min(100, Math.round(result.cringe_score)))
    : 0;
  const filename = `reality-receipt-${score}.png`;

  try {
    const mountTarget = document.body ?? document.documentElement;
    if (!mountTarget) {
      throw new Error('Document root is unavailable for download.');
    }

    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    mountTarget.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}
