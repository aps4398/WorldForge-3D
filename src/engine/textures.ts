import * as THREE from 'three';

export interface ProceduralTexturePack {
  stoneMap: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  roadMap: THREE.CanvasTexture;
  roofTileMap: THREE.CanvasTexture;
  windowGridMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = Math.min(8, maxAniso || 1);
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTexturePack(
  renderer: THREE.WebGLRenderer
): ProceduralTexturePack {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Stone masonry
  const [stoneCanvas, sCtx] = makeCanvas(256, 256);
  sCtx.fillStyle = '#5c6066';
  sCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const offset = row % 2 === 0 ? 0 : 24;
    for (let col = -1; col < 6; col++) {
      const x = col * 48 + offset;
      const shade = 112 + ((row * 19 + col * 37) & 31);
      sCtx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 6})`;
      sCtx.fillRect(x + 2, y + 2, 44, 28);
      sCtx.fillStyle = 'rgba(255,255,255,0.06)';
      sCtx.fillRect(x + 2, y + 2, 44, 4);
      sCtx.fillStyle = 'rgba(0,0,0,0.16)';
      sCtx.fillRect(x + 2, y + 26, 44, 4);
    }
  }
  const stoneMap = configureTexture(stoneCanvas, maxAniso, 2, 2);

  // Timber planks
  const [woodCanvas, wCtx] = makeCanvas(256, 256);
  wCtx.fillStyle = '#6c4d33';
  wCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    const y = i * 32;
    const tone = 92 + ((i * 23) % 24);
    wCtx.fillStyle = `rgb(${tone + 18}, ${tone - 8}, ${tone - 32})`;
    wCtx.fillRect(0, y + 1, 256, 30);
    wCtx.strokeStyle = 'rgba(30,15,5,0.28)';
    wCtx.lineWidth = 1.5;
    for (let g = 0; g < 6; g++) {
      wCtx.beginPath();
      wCtx.moveTo(0, y + 4 + g * 4.2);
      wCtx.bezierCurveTo(85, y + 2 + g * 4.4, 170, y + 6 + g * 4.0, 256, y + 4 + g * 4.2);
      wCtx.stroke();
    }
  }
  const woodMap = configureTexture(woodCanvas, maxAniso, 1, 1);

  // Cobblestone road
  const [roadCanvas, rCtx] = makeCanvas(256, 256);
  rCtx.fillStyle = '#6b604e';
  rCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 120; i++) {
    const rx = ((i * 53) % 240) + 8;
    const ry = ((i * 97) % 240) + 8;
    const rw = 14 + (i % 10);
    const rh = 10 + ((i * 3) % 8);
    const shade = 122 + (i % 34);
    rCtx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 18})`;
    rCtx.beginPath();
    rCtx.roundRect(rx - rw * 0.5, ry - rh * 0.5, rw, rh, 4);
    rCtx.fill();
  }
  const roadMap = configureTexture(roadCanvas, maxAniso, 2, 6);

  // Roof shingles
  const [roofCanvas, rtCtx] = makeCanvas(128, 128);
  rtCtx.fillStyle = '#5c2c24';
  rtCtx.fillRect(0, 0, 128, 128);
  for (let row = 0; row < 8; row++) {
    const y = row * 16;
    const off = (row % 2) * 8;
    for (let col = -1; col < 9; col++) {
      const x = col * 16 + off;
      const v = (row * 13 + col * 7) % 22;
      rtCtx.fillStyle = `rgb(${112 + v}, ${48 + Math.floor(v * 0.5)}, ${38 + Math.floor(v * 0.35)})`;
      rtCtx.fillRect(x + 1, y + 1, 14, 14);
    }
  }
  const roofTileMap = configureTexture(roofCanvas, maxAniso, 2, 2);

  // Skyscraper window grid
  const [winCanvas, gCtx] = makeCanvas(256, 256);
  gCtx.fillStyle = '#18202c';
  gCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 16; r++) {
    for (let c = 0; c < 8; c++) {
      const lit = ((r * 31 + c * 17) % 10) > 3;
      if (lit) {
        const cyan = ((r + c) % 3) === 0;
        gCtx.fillStyle = cyan ? '#4bc3e0' : '#f2c178';
      } else {
        gCtx.fillStyle = '#222d3e';
      }
      gCtx.fillRect(c * 32 + 5, r * 16 + 4, 22, 9);
    }
  }
  const windowGridMap = configureTexture(winCanvas, maxAniso, 1, 3);

  // Radial contact shadow disc
  const [shadowCanvas, shCtx] = makeCanvas(128, 128);
  const grad = shCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.52)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  return {
    stoneMap,
    woodMap,
    roadMap,
    roofTileMap,
    windowGridMap,
    contactShadowMap,
    dispose: () => {
      stoneMap.dispose();
      woodMap.dispose();
      roadMap.dispose();
      roofTileMap.dispose();
      windowGridMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
