import type { SubtitleCue, SubtitleOptions } from '../src/types/clipper.ts';

function formatAssTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const centis = Math.round((clamped - Math.floor(clamped)) * 100);
  const adjustedCentis = centis >= 100 ? 99 : centis;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(adjustedCentis).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

export function wrapSubtitleLines(text: string, maxCharsPerLine = 26): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }

  return lines.join('\\N');
}

export function generateAssContent(
  cues: SubtitleCue[],
  options: SubtitleOptions
): string {
  const fontSizeMap = {
    small: 48,
    medium: 60,
    large: 74,
  } as const;

  const alignmentMap = {
    bottom: 2, // Bottom-center
    middle: 5, // Middle-center
    top: 8,    // Top-center
  } as const;

  const marginVMap = {
    bottom: 300, // Above TikTok/Reels & player bottom controls safe zone
    middle: 0,
    top: 200,
  } as const;

  const fontSize = fontSizeMap[options.size] ?? 60;
  const alignment = alignmentMap[options.position] ?? 2;
  const marginV = marginVMap[options.position] ?? 220;
  const maxChars = options.size === 'large' ? 20 : options.size === 'small' ? 30 : 25;

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Noto Sans,${fontSize},&H00FFFFFF,&H000000FF,&H00121622,&H880B132B,-1,0,0,0,100,100,0,0,1,4.5,1.5,${alignment},70,70,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = cues
    .filter((c) => c.endTime > c.startTime && c.text.trim().length > 0)
    .map((cue) => {
      const start = formatAssTimestamp(cue.startTime);
      const end = formatAssTimestamp(cue.endTime);
      const wrapped = wrapSubtitleLines(escapeAssText(cue.text), maxChars);
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,${wrapped}`;
    });

  return `${header.join('\n')}\n${events.join('\n')}\n`;
}
