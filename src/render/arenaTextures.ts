import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

export interface ArenaTextureSet {
  steelAlbedo: CanvasTexture;
  steelBump: CanvasTexture;
  hazardAlbedo: CanvasTexture;
  forgeGrateAlbedo: CanvasTexture;
  coolantFlow: CanvasTexture;
}

let cached: ArenaTextureSet | null = null;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext?.('2d');
  if (!g) return null;
  return [c, g];
}

function finalize(c: HTMLCanvasElement, srgb: boolean, repeatX = 1, repeatY = 1): CanvasTexture {
  const t = new CanvasTexture(c);
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Zero-download procedural PBR textures for Scrap-Velo arenas:
 * plated industrial steel + bump, high-contrast hazard stripes for breakable
 * barriers, molten forge grate, and scrolling coolant waterfall streaks.
 * Returns null in headless Node environments without Canvas 2D.
 */
export function getArenaTextures(): ArenaTextureSet | null {
  if (cached) return cached;

  // 1. Plated orbital steel albedo (neutral mid-grey so material.color tints it cleanly).
  const steelA = makeCanvas(256, 256);
  const steelB = makeCanvas(256, 256);
  const hazard = makeCanvas(256, 256);
  const forge = makeCanvas(128, 128);
  const coolant = makeCanvas(128, 256);
  if (!steelA || !steelB || !hazard || !forge || !coolant) return null;

  {
    const [, g] = steelA;
    g.fillStyle = '#c8ced6';
    g.fillRect(0, 0, 256, 256);
    // Brushed subtle grit lines.
    for (let y = 0; y < 256; y += 2) {
      const v = 192 + ((y * 37) % 18);
      g.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      g.fillRect(0, y, 256, 1);
    }
    // Panel seam grid (2x2 industrial plates).
    g.strokeStyle = '#6c7480';
    g.lineWidth = 4;
    g.strokeRect(2, 2, 124, 124);
    g.strokeRect(130, 2, 124, 124);
    g.strokeRect(2, 130, 124, 124);
    g.strokeRect(130, 130, 124, 124);
    // Corner rivets.
    g.fillStyle = '#8b93a0';
    const rivets = [12, 114, 140, 242];
    for (const rx of rivets) {
      for (const ry of rivets) {
        g.beginPath();
        g.arc(rx, ry, 2.6, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  {
    const [, g] = steelB;
    g.fillStyle = '#808080';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#303030';
    g.lineWidth = 4;
    g.strokeRect(2, 2, 124, 124);
    g.strokeRect(130, 2, 124, 124);
    g.strokeRect(2, 130, 124, 124);
    g.strokeRect(130, 130, 124, 124);
    g.fillStyle = '#c8c8c8';
    const rivets = [12, 114, 140, 242];
    for (const rx of rivets) {
      for (const ry of rivets) {
        g.beginPath();
        g.arc(rx, ry, 2.8, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // 2. Breakable barrier diagonal safety orange/amber & matte charcoal hazard stripes.
  {
    const [, g] = hazard;
    g.fillStyle = '#242830';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ff6a1f';
    for (let i = -256; i < 512; i += 64) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 32, 0);
      g.lineTo(i - 224, 256);
      g.lineTo(i - 256, 256);
      g.closePath();
      g.fill();
    }
    // Top & bottom metallic frame rails.
    g.fillStyle = '#3a414c';
    g.fillRect(0, 0, 256, 22);
    g.fillRect(0, 234, 256, 22);
  }

  // 3. Molten forge exhaust grate.
  {
    const [, g] = forge;
    g.fillStyle = '#ff5a1f';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ffb000';
    for (let x = 8; x < 128; x += 24) g.fillRect(x, 8, 12, 112);
    g.fillStyle = '#242830';
    for (let y = 0; y < 128; y += 16) g.fillRect(0, y, 128, 7);
    g.strokeStyle = '#242830';
    g.lineWidth = 10;
    g.strokeRect(5, 5, 118, 118);
  }

  // 4. Translucent vertical cyan coolant waterfall streaks.
  {
    const [, g] = coolant;
    g.clearRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(0, 229, 255, 0.28)';
    g.fillRect(0, 0, 128, 256);
    for (let x = 6; x < 128; x += 14) {
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, 'rgba(210, 250, 255, 0.05)');
      grad.addColorStop(0.5, 'rgba(210, 250, 255, 0.72)');
      grad.addColorStop(1, 'rgba(0, 229, 255, 0.08)');
      g.fillStyle = grad;
      g.fillRect(x, (x * 19) % 120, 4, 150);
    }
  }

  cached = {
    steelAlbedo: finalize(steelA[0], true, 2, 2),
    steelBump: finalize(steelB[0], false, 2, 2),
    hazardAlbedo: finalize(hazard[0], true, 2, 1),
    forgeGrateAlbedo: finalize(forge[0], true, 1, 1),
    coolantFlow: finalize(coolant[0], true, 1, 2),
  };
  return cached;
}
