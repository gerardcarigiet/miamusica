'use client';

export interface ExtractedColors {
  primary: string;     // e.g. "#ff007f" or "rgb(220, 38, 38)"
  secondary: string;   // e.g. "#00f0ff" or "rgb(14, 165, 233)"
  glowBg: string;      // e.g. "rgba(220, 38, 38, 0.35)"
}

const DEFAULT_COLORS: ExtractedColors = {
  primary: '#ff007f',
  secondary: '#00f0ff',
  glowBg: 'rgba(255, 0, 127, 0.35)',
};

export function extractCoverColors(coverUrl: string | null | undefined): Promise<ExtractedColors> {
  return new Promise((resolve) => {
    if (!coverUrl || typeof window === 'undefined') {
      resolve(DEFAULT_COLORS);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.src = coverUrl;

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_COLORS);
          return;
        }

        canvas.width = 40;
        canvas.height = 40;
        ctx.drawImage(img, 0, 0, 40, 40);

        const imgData = ctx.getImageData(0, 0, 40, 40).data;
        const colorCounts: { [rgb: string]: number } = {};

        for (let i = 0; i < imgData.length; i += 16) { // sample every 4th pixel
          const r = imgData[i];
          const g = imgData[i + 1];
          const b = imgData[i + 2];
          const a = imgData[i + 3];

          if (a < 128) continue; // skip transparent

          // Skip near black, near white, or pure dull gray
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max - min;

          if (max < 30 || min > 230) continue;
          if (sat < 20 && max > 60 && min < 200) continue;

          // Quantize color to 16 step bins
          const qR = Math.floor(r / 24) * 24;
          const qG = Math.floor(g / 24) * 24;
          const qB = Math.floor(b / 24) * 24;

          const key = `${qR},${qG},${qB}`;
          colorCounts[key] = (colorCounts[key] || 0) + 1;
        }

        const sortedColors = Object.keys(colorCounts).sort((a, b) => colorCounts[b] - colorCounts[a]);

        if (sortedColors.length === 0) {
          resolve(DEFAULT_COLORS);
          return;

        }

        const [r1, g1, b1] = sortedColors[0].split(',').map(Number);
        const primary = `rgb(${r1}, ${g1}, ${b1})`;
        const glowBg = `rgba(${r1}, ${g1}, ${b1}, 0.35)`;

        // Find distinct secondary color
        let secondary = '#00f0ff';
        if (sortedColors.length > 1) {
          for (let i = 1; i < sortedColors.length; i++) {
            const [r2, g2, b2] = sortedColors[i].split(',').map(Number);
            const dist = Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
            if (dist > 60) {
              secondary = `rgb(${r2}, ${g2}, ${b2})`;
              break;
            }
          }
        }

        resolve({ primary, secondary, glowBg });
      } catch (err) {
        console.warn('Canvas color extraction fallback:', err);
        resolve(DEFAULT_COLORS);
      }
    };

    img.onerror = () => {
      resolve(DEFAULT_COLORS);
    };
  });
}
