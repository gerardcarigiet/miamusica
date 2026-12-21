'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { SkinId } from '@/components/SkinSwitcher';
import { usePlatform } from '@/hooks/usePlatform';
import { useNavStore } from '@/store/useNavStore';

// Code-split all heavy live canvas/WebGL theme worlds so only the active skin is downloaded
const AntarcticaBlizzardCanvas = dynamic(() => import('@/components/AntarcticaBlizzardCanvas'), { ssr: false });
const EarthOrbitGlobe = dynamic(() => import('@/components/EarthOrbitGlobe'), { ssr: false });
const ElvenForestCanvas = dynamic(() => import('@/components/ElvenForestCanvas'), { ssr: false });
const TeenDjCanvas = dynamic(() => import('@/components/TeenDjCanvas'), { ssr: false });
const WinterAuroraWebGL = dynamic(() => import('@/components/WinterAuroraWebGL'), { ssr: false });
const WinterFrostCanvas = dynamic(() => import('@/components/WinterFrostCanvas'), { ssr: false });
const MidnightDriftCanvas = dynamic(() => import('@/components/MidnightDriftCanvas'), { ssr: false });
const KpopStageCanvas = dynamic(() => import('@/components/KpopStageCanvas'), { ssr: false });
const RollerDiscoCanvas = dynamic(() => import('@/components/RollerDiscoCanvas'), { ssr: false });
const FireplaceWebGL = dynamic(() => import('@/components/FireplaceWebGL'), { ssr: false });
const FireplaceCanvas = dynamic(() => import('@/components/FireplaceCanvas'), { ssr: false });
const AmbientFilmAtmosphere = dynamic(() => import('@/components/AmbientFilmAtmosphere'), { ssr: false });

function MatrixRainCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const glyphs = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEF';
    const fontSize = 15;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let columns = Math.ceil(width / fontSize);
    let drops = Array.from({ length: columns }, () => Math.floor(Math.random() * -40));

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      columns = Math.ceil(width / fontSize);
      drops = Array.from({ length: columns }, () => Math.floor(Math.random() * -30));
    };
    window.addEventListener('resize', handleResize);

    let interval: number | null = null;
    const draw = () => {
      if (document.hidden) return;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      ctx.fillRect(0, 0, width, height);
      ctx.font = `bold ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;

      for (let i = 0; i < drops.length; i++) {
        const ch = glyphs.charAt(Math.floor(Math.random() * glyphs.length));
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        // Bright white-green leading glyph
        ctx.fillStyle = Math.random() > 0.85 ? '#d9ffe2' : '#00ff41';
        ctx.fillText(ch, x, y);

        if (y > height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i]++;
      }
    };
    const start = () => {
      if (interval === null && !document.hidden) {
        interval = window.setInterval(draw, 55);
      }
    };
    const stop = () => {
      if (interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full opacity-75" />;
}

export default function SkinWorldBackdrop() {
  const [appSkin, setAppSkin] = useState<SkinId>('synthwave');
  const kpopPhotoRef = useRef<HTMLDivElement | null>(null);
  const rollerDiscoPhotoRef = useRef<HTMLDivElement | null>(null);
  const { isWideScreen } = usePlatform();
  const zenMode = useNavStore((s) => s.zenMode);
  const screensaverWorldOverride = useNavStore((s) => s.screensaverWorldOverride);

  useEffect(() => {
    const readSkin = () => {
      const attr = document.documentElement.getAttribute('data-skin') as SkinId | null;
      setAppSkin(attr || 'synthwave');
    };
    readSkin();
    const obs = new MutationObserver(readSkin);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin'] });
    return () => obs.disconnect();
  }, []);

  const skin: SkinId = zenMode && screensaverWorldOverride ? screensaverWorldOverride : appSkin;

  // Battery saver: never mount heavy 60 FPS canvas/SVG skin worlds on mobile phones
  if (!isWideScreen || skin === 'synthwave' || skin === 'cupertino' || skin === 'paper') {
    return null;
  }

  return (
    <div className="hidden md:block pointer-events-none fixed inset-0 z-0 overflow-hidden select-none" aria-hidden="true">
      {/* FIREPLACE (KAMINFEUER): Full-Frame Close-Up of Glowing Charred Logs + Real-Time GLSL Volumetric Fire */}
      {skin === 'fireplace' && (
        <div className="fixed inset-0 overflow-hidden bg-[#040100]">
          {/* Layer 0: Extreme close-up of glowing charred firewood logs on pure pitch-black */}
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat"
            style={{ backgroundImage: "url('/skins/fireplace-logs.jpg')" }}
          />
          {/* Layer 1: Full-frame 60 FPS WebGL GLSL turbulent volumetric flames rising out of the logs */}
          <FireplaceWebGL />
          {/* Layer 2: Turbulent glowing embers, crackling sparks & bokeh floating ash */}
          <FireplaceCanvas />
          {/* Layer 3: Subtle UI readability tint (completely lifted in Zen screensaver mode) */}
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 50% 65%, rgba(8,2,0,0.08) 0%, rgba(4,1,0,0.52) 82%)',
            }}
          />
        </div>
      )}

      {/* STEAMPUNK: Raw 35mm Antique Swiss Clockmaker Workbench */}
      {skin === 'steampunk' && (
        <div className="fixed inset-0 overflow-hidden bg-[#120d09]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat saturate-[0.88] contrast-[0.96] brightness-[0.90]"
            style={{ backgroundImage: "url('/skins/steampunk-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(20,14,8,0.10) 0%, rgba(12,8,4,0.62) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="dust_warm" />
        </div>
      )}

      {/* CHRISTMAS: Authentic CC0 Macro Photograph of Dewy Pine Needles & Glass Ornament */}
      {skin === 'christmas' && (
        <div className="fixed inset-0 overflow-hidden bg-[#0a120d]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat saturate-[0.88] contrast-[0.96] brightness-[0.82]"
            style={{ backgroundImage: "url('/skins/christmas-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 38% 54%, rgba(8,18,12,0.08) 0%, rgba(6,12,8,0.64) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="christmas_bokeh" />
        </div>
      )}

      {/* WINTER (JACK FROST): Layered Starry Sky + Live GLSL Northern Lights + Cutout Forest + Realistic Snowman */}
      {skin === 'winter' && (
        <div className="fixed inset-0 overflow-hidden bg-[#040c1a]">
          {/* Layer 0: Clean starry arctic night sky & distant mountains (static alignment with valley) */}
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat"
            style={{ backgroundImage: "url('/skins/winter-frost-sky.jpg')" }}
          />
          {/* Layer 1: Real-time volumetric WebGL GLSL Aurora Borealis behind the trees */}
          <WinterAuroraWebGL />
          {/* Layer 2: Alpha-masked photorealistic snow-laden spruce forest & snowy clearing */}
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat"
            style={{ backgroundImage: "url('/skins/winter-frost-fg.png')" }}
          />
          {/* Layer 3: UI readability vignette (smoothly lifted in Zen screensaver mode) */}
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 75% 60%, rgba(8,22,48,0.08) 0%, rgba(4,12,28,0.56) 78%)',
            }}
          />
          {/* Layer 4: Aurora snow reflection, photorealistic animated Jack Frost snowman & 3-layer bokeh snow */}
          <WinterFrostCanvas />
        </div>
      )}

      {/* ELFEN: Photorealistic Enchanted Forest, Woodland Animals & Flying Luminous Elves */}
      {skin === 'elven' && <ElvenForestCanvas />}

      {/* STARBRIDGE LCARS: Authentic Starship Bridge Console Header & Starfield */}
      {skin === 'starbridge' && (
        <>
          <div className="fixed top-0 left-0 right-0 h-5 flex items-center gap-2 px-4 bg-black/90">
            <div className="w-44 h-full bg-[#ff9900] rounded-b-2xl flex items-center justify-center text-[9px] font-black text-black tracking-widest">
              LCARS 47634 · AUDIO
            </div>
            <div className="w-24 h-full bg-[#cc99ff] rounded-b-2xl flex items-center justify-center text-[9px] font-black text-black">
              DECK 04
            </div>
            <div className="flex-1 h-2 bg-[#ff9966]/45 rounded-full" />
            <div className="w-28 h-full bg-[#99ccff] rounded-b-2xl flex items-center justify-center text-[9px] font-black text-black animate-pulse">
              WARP ONLINE
            </div>
          </div>
          {Array.from({ length: 30 }).map((_, i) => (
            <div
              key={i}
              className="absolute rounded-full bg-white/55"
              style={{
                width: `${1 + (i % 2)}px`,
                height: `${1 + (i % 2)}px`,
                left: `${(i * 31 + 7) % 98}%`,
                top: `${(i * 43 + 8) % 94}%`,
              }}
            />
          ))}
        </>
      )}

      {/* BLOCKWORLD: Drifting Pixel Clouds + Grass & Dirt Voxel Horizon */}
      {skin === 'blockworld' && (
        <>
          {[12, 52, 82].map((topPct, i) => (
            <div
              key={topPct}
              className="cloud-drift absolute h-7 bg-white/10 border-2 border-white/15"
              style={{
                top: `${6 + i * 9}%`,
                width: `${96 + i * 36}px`,
                animationDuration: `${28 + i * 10}s`,
                animationDelay: `${-(i * 9)}s`,
              }}
            />
          ))}
          <div className="fixed bottom-0 left-0 right-0 h-12 opacity-55 flex flex-col">
            <div
              className="h-4 w-full"
              style={{
                backgroundImage: 'repeating-linear-gradient(90deg, #55aa33 0 24px, #479428 24px 48px)',
              }}
            />
            <div
              className="flex-1 w-full"
              style={{
                backgroundImage: 'repeating-linear-gradient(90deg, #5c3d24 0 24px, #4a301c 24px 48px)',
              }}
            />
          </div>
        </>
      )}

      {/* CARTOON / SCRATCH: Pop-Art Sunburst & Playful Comic Doodles */}
      {skin === 'cartoon' && (
        <>
          <svg className="fixed -top-20 -right-20 w-80 h-80 opacity-25 animate-[spin_90s_linear_infinite]" viewBox="0 0 200 200">
            {Array.from({ length: 12 }).map((_, i) => (
              <polygon key={i} points="100,100 91,0 109,0" fill="#ff8c1a" transform={`rotate(${i * 30} 100 100)`} />
            ))}
          </svg>
          {['🎵', '🎶', '★', '♪', '⚡'].map((sym, i) => (
            <span
              key={i}
              className="absolute text-3xl font-black text-orange-500/20"
              style={{
                left: `${14 + i * 19}%`,
                top: `${16 + (i % 2) * 52}%`,
                transform: `rotate(${i % 2 === 0 ? -12 : 14}deg)`,
              }}
            >
              {sym}
            </span>
          ))}
        </>
      )}

      {/* WALNUT 1978: Brushed Brass Hi-Fi Top Chassis Trim */}
      {skin === 'walnut' && (
        <div className="fixed top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#4a260a] via-[#fbbf24] to-[#4a260a] opacity-80" />
      )}

      {/* WINAMP 1999: Matrix Green Phosphor CRT Scanlines */}
      {skin === 'winamp' && (
        <div
          className="fixed inset-0 opacity-12"
          style={{
            backgroundImage: 'repeating-linear-gradient(0deg, #00ff41 0 1px, transparent 1px 4px)',
          }}
        />
      )}

      {/* ANTARCTICA: Photorealistic Glacial Ice Shelf, Warm Glowing Polar Tent & Spindrift */}
      {skin === 'antarctica' && (
        <div className="fixed inset-0 overflow-hidden bg-[#05101d]">
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat saturate-[0.86] contrast-[0.96]"
            style={{ backgroundImage: "url('/skins/antarctica-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 76% 58%, rgba(8,22,42,0.08) 0%, rgba(4,12,24,0.58) 78%)',
            }}
          />
          <AntarcticaBlizzardCanvas />
        </div>
      )}

      {/* EARTH FROM ORBIT: Real-Time 3D WebGL Spinning Photorealistic Earth (Day ↔ Night) */}
      {skin === 'earth_orbit' && <EarthOrbitGlobe />}

      {/* MATRIX CODE: Real Animated Falling Digital Rain Canvas */}
      {skin === 'matrix' && <MatrixRainCanvas />}

      {/* RECLAIMED CITY (dystopic): Raw 35mm Documentary Overgrown Street in Morning Mist */}
      {skin === 'dystopic' && (
        <div className="fixed inset-0 overflow-hidden bg-[#0c1210]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat saturate-[0.86] contrast-[0.95] brightness-[0.86]"
            style={{ backgroundImage: "url('/skins/reclaimed-city-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 50% 48%, rgba(10,18,14,0.10) 0%, rgba(6,12,10,0.62) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="mist" />
        </div>
      )}

      {/* SCRAPBOT WORKSHOP: Raw 35mm Candid Photograph of Battered Tin Prop Robot on Workbench */}
      {skin === 'scrapbot' && (
        <div className="fixed inset-0 overflow-hidden bg-[#120d08]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat saturate-[0.86] contrast-[0.96] brightness-[0.88]"
            style={{ backgroundImage: "url('/skins/scrapbot-world-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 52% 48%, rgba(20,14,8,0.08) 0%, rgba(10,7,4,0.62) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="dust_warm" />
        </div>
      )}

      {/* TEEN DJ LOFT STUDIO: Photorealistic Midnight Loft CDJ Studio, Rainy Skyline & Beat LEDs */}
      {skin === 'teendj' && (
        <div className="fixed inset-0 overflow-hidden bg-[#0b0614]">
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat saturate-[0.84] contrast-[0.96]"
            style={{ backgroundImage: "url('/skins/teen-dj-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 66% 62%, rgba(24,10,42,0.08) 0%, rgba(10,5,20,0.62) 78%)',
            }}
          />
          <TeenDjCanvas />
        </div>
      )}

      {/* OCEAN ISLAND (SÜDSEE-LAGUNE): Real CC0 Tropical Sunset Palm Lagoon */}
      {skin === 'ocean' && (
        <div className="fixed inset-0 overflow-hidden bg-[#10090d]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat saturate-[0.86] contrast-[0.96] brightness-[0.86]"
            style={{ backgroundImage: "url('/skins/ocean-island-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 50% 52%, rgba(18,10,14,0.08) 0%, rgba(10,6,10,0.60) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="water_shimmer" />
        </div>
      )}

      {/* WILD WEST: Real CC0 Monument Valley Sunset (Romain Guy) */}
      {skin === 'wildwest' && (
        <div className="fixed inset-0 overflow-hidden bg-[#140b09]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat saturate-[0.84] contrast-[0.96] brightness-[0.84]"
            style={{ backgroundImage: "url('/skins/wild-west-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 52% 48%, rgba(28,14,10,0.08) 0%, rgba(14,8,6,0.62) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="dust_warm" />
        </div>
      )}

      {/* ISS ORBIT: Real NASA Expedition 42 Photograph (Public Domain) */}
      {skin === 'iss' && (
        <div className="fixed inset-0 overflow-hidden bg-[#040812]">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat contrast-[0.98] brightness-[0.90]"
            style={{ backgroundImage: "url('/skins/iss-space-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 52% 52%, rgba(6,14,28,0.06) 0%, rgba(3,8,18,0.58) 78%)',
            }}
          />
          <AmbientFilmAtmosphere mode="orbital" />
        </div>
      )}

      {/* MIDNIGHT DRIFT: Photorealistic Rain-Slicked Tokyo Midnight Street, R32 GT-R & Puddle Ripples */}
      {skin === 'drift' && (
        <div className="fixed inset-0 overflow-hidden bg-[#050914]">
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat saturate-[0.84] contrast-[0.96]"
            style={{ backgroundImage: "url('/skins/midnight-drift-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 72% 64%, rgba(8,18,36,0.08) 0%, rgba(4,8,18,0.62) 78%)',
            }}
          />
          <MidnightDriftCanvas />
        </div>
      )}

      {/* K-POP STADIUM STAGE: Photorealistic Live Concert Arena, Volumetric Beams & Lightstick Sea */}
      {skin === 'kpop' && (
        <div className="fixed inset-0 overflow-hidden bg-[#0a0312]">
          <div
            ref={kpopPhotoRef}
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat transition-[filter] duration-300 ease-out"
            style={{
              backgroundImage: "url('/skins/kpop-stage-photo.jpg')",
              filter: 'saturate(0.92) contrast(0.98)',
            }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 60% 55%, rgba(28,6,38,0.08) 0%, rgba(8,2,16,0.62) 78%)',
            }}
          />
          <KpopStageCanvas backdropRef={kpopPhotoRef} />
        </div>
      )}

      {/* NEON ROLLER-DISCO: Modern Dark Glossy Roller Rink, Spinning Disco Ball & LED Skate Wheels */}
      {skin === 'rollerdisco' && (
        <div className="fixed inset-0 overflow-hidden bg-[#070414]">
          <div
            ref={rollerDiscoPhotoRef}
            className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-[filter] duration-300 ease-out"
            style={{
              backgroundImage: "url('/skins/roller-disco-photo.jpg')",
              filter: 'saturate(0.95) contrast(0.98)',
            }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 62% 52%, rgba(16,8,38,0.06) 0%, rgba(6,3,16,0.58) 78%)',
            }}
          />
          <RollerDiscoCanvas backdropRef={rollerDiscoPhotoRef} />
        </div>
      )}

      {/* WURLITZER 1956 JUKEBOX: Iconic Illuminated Arch, Glowing Bubble Tubes & Chrome Grille */}
      {skin === 'wurlitzer' && (
        <div className="fixed inset-0 overflow-hidden bg-gradient-to-b from-[#230b05] via-[#150603] to-[#0a0201]">
          {/* Outer Glowing Amber & Ruby Wurlitzer 1015 Arch */}
          <svg
            className="absolute inset-0 w-full h-full opacity-85"
            viewBox="0 0 1200 800"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
          >
            <defs>
              <linearGradient id="wurArchOuter" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor="#dc2626" />
                <stop offset="50%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#fef08a" />
              </linearGradient>
              <linearGradient id="wurChrome" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#78716c" />
                <stop offset="35%" stopColor="#fafaf9" />
                <stop offset="55%" stopColor="#d6d3d1" />
                <stop offset="100%" stopColor="#57534e" />
              </linearGradient>
              <radialGradient id="wurCenterGlow" cx="50%" cy="42%" r="48%">
                <stop offset="0%" stopColor="rgba(251,191,36,0.22)" />
                <stop offset="55%" stopColor="rgba(185,28,28,0.12)" />
                <stop offset="100%" stopColor="rgba(0,0,0,0)" />
              </radialGradient>
            </defs>

            <rect width="1200" height="800" fill="url(#wurCenterGlow)" />

            {/* Left & Right Mahogany Cabinet Pilasters */}
            <path d="M 110 800 L 110 340 C 110 110, 320 35, 600 35 C 880 35, 1090 110, 1090 340 L 1090 800" stroke="#451a03" strokeWidth="64" />
            {/* Illuminated Amber-Ruby Neon Tube Arch */}
            <path d="M 132 800 L 132 345 C 132 135, 330 62, 600 62 C 870 62, 1068 135, 1068 345 L 1068 800" stroke="url(#wurArchOuter)" strokeWidth="26" strokeLinecap="round" opacity="0.92" />
            {/* Inner Chrome Trim Arch */}
            <path d="M 162 800 L 162 355 C 162 168, 348 96, 600 96 C 852 96, 1038 168, 1038 355 L 1038 800" stroke="url(#wurChrome)" strokeWidth="8" opacity="0.85" />
            {/* Decorative Chrome Speaker Grille Ribs at bottom */}
            {[290, 350, 410, 470, 530, 600, 670, 730, 790, 850, 910].map((x) => (
              <line key={x} x1={x} y1="530" x2={x} y2="795" stroke="url(#wurChrome)" strokeWidth="4" opacity="0.22" />
            ))}
            {/* Warm Vintage Wurlitzer Emblem Crown */}
            <ellipse cx="600" cy="145" rx="145" ry="26" fill="#290e07" stroke="url(#wurChrome)" strokeWidth="3.5" opacity="0.9" />
            <text x="600" y="151" textAnchor="middle" fill="#fde047" fontSize="18" fontWeight="900" letterSpacing="7" fontFamily="Georgia, serif">
              WURLITZER · 1956
            </text>
          </svg>

          {/* Animated Rising Champagne Bubbles inside Left & Right Neon Tubes */}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={`bl-${i}`}
              className="wurlitzer-bubble absolute left-[10.5%] w-2.5 h-2.5 rounded-full bg-amber-200/80 shadow-[0_0_10px_#fef08a]"
              style={{
                bottom: `${(i * 15) % 70}%`,
                animationDelay: `${i * 0.75}s`,
              }}
            />
          ))}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={`br-${i}`}
              className="wurlitzer-bubble absolute right-[10.5%] w-2.5 h-2.5 rounded-full bg-amber-200/80 shadow-[0_0_10px_#fef08a]"
              style={{
                bottom: `${(i * 17) % 70}%`,
                animationDelay: `${i * 0.8 + 0.3}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* MOON MISSION: Historic NASA Apollo 8 Earthrise (Dec 24, 1968, Public Domain) */}
      {skin === 'moon' && (
        <div className="fixed inset-0 overflow-hidden bg-[#000000]">
          <div
            className="absolute inset-0 bg-cover bg-bottom bg-no-repeat"
            style={{ backgroundImage: "url('/skins/moon-photo.jpg')" }}
          />
          <div
            className={`absolute inset-0 transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
            style={{
              background:
                'radial-gradient(circle at 58% 34%, rgba(0,0,0,0.04) 0%, rgba(2,4,8,0.52) 76%)',
            }}
          />
          <AmbientFilmAtmosphere mode="space_earth" earthPos={{ nx: 0.58, ny: 0.31 }} />
        </div>
      )}
    </div>
  );
}
