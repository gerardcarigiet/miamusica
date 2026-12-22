'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { useAudioAnalyzer } from '@/hooks/useAudioAnalyzer';
import { Play, Pause, SkipBack, SkipForward, X, Maximize, Minimize, Volume2, VolumeX, Sparkles, Disc, Radio, Monitor, RotateCcw } from 'lucide-react';

interface Visualizer3DModalProps {
  isOpen: boolean;
  onClose: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
}

import {
  type VisualizerPreset,
  getPresetForGenre,
  getPresetLabel,
} from '@/lib/visualizerPresets';
export { type VisualizerPreset, getPresetForGenre, getPresetLabel };

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export default function Visualizer3DModal({ isOpen, onClose, audioRef }: Visualizer3DModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const {
    visualizerPreset: preset,
    setVisualizerPreset: setPreset,
    openZenScreensaver,
    setShowScreensaverMenu,
    showScreensaverMenu,
    resetStageVisual,
  } = useNavStore();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);

  const hideControlsTimer = useRef<NodeJS.Timeout | null>(null);

  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    togglePlay,
    playNext,
    playPrevious,
    setVolume,
    setCurrentTime,
  } = usePlayerStore();

  const { getAudioData } = useAudioAnalyzer(audioRef, isPlaying);
  const getAudioDataRef = useRef(getAudioData);
  getAudioDataRef.current = getAudioData;

  const effectivePreset = preset === 'auto' ? getPresetForGenre(currentTrack?.genre) : preset;

  // Auto-hide controls after 3.5s of mouse inactivity
  const handleMouseMove = () => {
    setShowControls(true);
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = setTimeout(() => {
      setShowControls(false);
    }, 3500);
  };

  useEffect(() => {
    if (!isOpen) return;

    handleMouseMove();
    const onKeyDown = (e: KeyboardEvent) => {
      if (showScreensaverMenu) return;
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'MediaPlayPause' || e.key === ' ' || e.key === 'Enter' || e.key === 'OK') {
        e.preventDefault();
        handleMouseMove();
        togglePlay();
        return;
      }
      if (e.key === 'MediaTrackNext' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleMouseMove();
        playNext();
        return;
      }
      if (e.key === 'MediaTrackPrevious' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleMouseMove();
        playPrevious();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    };
  }, [isOpen, showScreensaverMenu, onClose, togglePlay, playNext, playPrevious]);

  const toggleFullscreenMode = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch((err) => console.error(err));
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch((err) => console.error(err));
      setIsFullscreen(false);
    }
  };

  // Three.js Render Loop & Scene Setup
  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const width = window.innerWidth;
    const height = window.innerHeight;

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0512, 0.015);

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
    camera.position.set(0, 0, 40);

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // Lights
    const ambientLight = new THREE.AmbientLight(0xff00ff, 0.5);
    scene.add(ambientLight);

    const pointLight = new THREE.PointLight(0x00f0ff, 2, 100);
    pointLight.position.set(0, 0, 20);
    scene.add(pointLight);

    // -------------------------------------------------------------
    // PRESET 1: NEON TUNNEL
    // -------------------------------------------------------------
    const tunnelGroup = new THREE.Group();
    const rings: THREE.Mesh[] = [];
    const ringCount = 30;

    for (let i = 0; i < ringCount; i++) {
      const geometry = new THREE.TorusGeometry(12, 0.15, 16, 32);
      const material = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xff007f : 0x00f0ff,
        wireframe: true,
      });
      const ring = new THREE.Mesh(geometry, material);
      ring.position.z = -i * 6;
      rings.push(ring);
      tunnelGroup.add(ring);
    }
    scene.add(tunnelGroup);

    // -------------------------------------------------------------
    // PRESET 2: PARTICLE SUPERNOVA
    // -------------------------------------------------------------
    const particleGroup = new THREE.Group();
    const particleCount = 2000;
    const particleGeometry = new THREE.BufferGeometry();
    const particlePositions = new Float32Array(particleCount * 3);
    const particleColors = new Float32Array(particleCount * 3);

    for (let i = 0; i < particleCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0);
      const r = 15 + Math.random() * 25;

      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta);
      const z = r * Math.cos(phi);

      particlePositions[i * 3] = x;
      particlePositions[i * 3 + 1] = y;
      particlePositions[i * 3 + 2] = z;

      particleColors[i * 3] = i % 2 === 0 ? 1.0 : 0.0;
      particleColors[i * 3 + 1] = i % 2 === 0 ? 0.0 : 0.94;
      particleColors[i * 3 + 2] = i % 2 === 0 ? 0.5 : 1.0;
    }

    particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    particleGeometry.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));

    const particleMaterial = new THREE.PointsMaterial({
      size: 0.6,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });

    const particleSystem = new THREE.Points(particleGeometry, particleMaterial);
    particleGroup.add(particleSystem);

    const coreGeometry = new THREE.IcosahedronGeometry(6, 2);
    const coreMaterial = new THREE.MeshStandardMaterial({
      color: 0xff007f,
      wireframe: true,
      emissive: 0x00f0ff,
      emissiveIntensity: 0.5,
    });
    const coreMesh = new THREE.Mesh(coreGeometry, coreMaterial);
    particleGroup.add(coreMesh);
    scene.add(particleGroup);

    // -------------------------------------------------------------
    // PRESET 3: SYNTHWAVE GRID & SUN
    // -------------------------------------------------------------
    const synthwaveGroup = new THREE.Group();

    const sunGeometry = new THREE.CircleGeometry(14, 64);
    const sunMaterial = new THREE.MeshBasicMaterial({
      color: 0xff2a85,
      side: THREE.DoubleSide,
    });
    const sunMesh = new THREE.Mesh(sunGeometry, sunMaterial);
    sunMesh.position.set(0, 6, -60);
    synthwaveGroup.add(sunMesh);

    const gridHelper = new THREE.GridHelper(200, 40, 0x00f0ff, 0xff007f);
    gridHelper.position.y = -10;
    synthwaveGroup.add(gridHelper);

    const barCount = 32;
    const eqBars: THREE.Mesh[] = [];
    const eqGroup = new THREE.Group();
    eqGroup.position.set(-30, -9.5, -20);

    for (let i = 0; i < barCount; i++) {
      const barGeo = new THREE.BoxGeometry(1.2, 1, 1.2);
      const barMat = new THREE.MeshStandardMaterial({
        color: i < 16 ? 0x00f0ff : 0xff007f,
        roughness: 0.2,
        metalness: 0.8,
      });
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.x = i * 1.9;
      eqBars.push(bar);
      eqGroup.add(bar);
    }
    synthwaveGroup.add(eqGroup);
    scene.add(synthwaveGroup);

    // -------------------------------------------------------------
    // PRESET 4: ROCK FLAMES & MAGMA
    // -------------------------------------------------------------
    const rockFlamesGroup = new THREE.Group();
    const flameCount = 1500;
    const flameGeo = new THREE.BufferGeometry();
    const flamePos = new Float32Array(flameCount * 3);
    const flameColors = new Float32Array(flameCount * 3);

    for (let i = 0; i < flameCount; i++) {
      flamePos[i * 3] = (Math.random() - 0.5) * 60;
      flamePos[i * 3 + 1] = (Math.random() - 0.5) * 40;
      flamePos[i * 3 + 2] = (Math.random() - 0.5) * 60;

      // Flame palette: Red, Orange, Gold
      const isRed = Math.random() > 0.4;
      flameColors[i * 3] = 1.0; // R
      flameColors[i * 3 + 1] = isRed ? Math.random() * 0.4 : 0.7; // G
      flameColors[i * 3 + 2] = 0.0; // B
    }

    flameGeo.setAttribute('position', new THREE.BufferAttribute(flamePos, 3));
    flameGeo.setAttribute('color', new THREE.BufferAttribute(flameColors, 3));

    const flameMat = new THREE.PointsMaterial({
      size: 0.8,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
    });
    const flamePoints = new THREE.Points(flameGeo, flameMat);
    rockFlamesGroup.add(flamePoints);

    const magmaCoreGeo = new THREE.DodecahedronGeometry(7, 1);
    const magmaCoreMat = new THREE.MeshBasicMaterial({
      color: 0xff3300,
      wireframe: true,
    });
    const magmaCoreMesh = new THREE.Mesh(magmaCoreGeo, magmaCoreMat);
    rockFlamesGroup.add(magmaCoreMesh);
    scene.add(rockFlamesGroup);

    // -------------------------------------------------------------
    // PRESET 5: HIP-HOP BOUNCE & SHOCKWAVES
    // -------------------------------------------------------------
    const hiphopGroup = new THREE.Group();
    const circleEqCount = 32;
    const circleBars: THREE.Mesh[] = [];

    for (let i = 0; i < circleEqCount; i++) {
      const angle = (i / circleEqCount) * Math.PI * 2;
      const radius = 18;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      const cBarGeo = new THREE.BoxGeometry(1.5, 1, 1.5);
      const cBarMat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0xffd700 : 0x9333ea, // Gold & Purple
        emissive: i % 2 === 0 ? 0x996515 : 0x4c1d95,
      });
      const cBar = new THREE.Mesh(cBarGeo, cBarMat);
      cBar.position.set(x, 0, z);
      cBar.rotation.y = -angle;
      circleBars.push(cBar);
      hiphopGroup.add(cBar);
    }

    // Shockwave rings
    const shockwaveRings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const swGeo = new THREE.RingGeometry(1, 1.3, 32);
      const swMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.6,
      });
      const swMesh = new THREE.Mesh(swGeo, swMat);
      swMesh.rotation.x = Math.PI / 2;
      swMesh.scale.set(i * 5 + 2, i * 5 + 2, 1);
      shockwaveRings.push(swMesh);
      hiphopGroup.add(swMesh);
    }
    scene.add(hiphopGroup);

    // -------------------------------------------------------------
    // PRESET 6: DISCO LASERS
    // -------------------------------------------------------------
    const discoGroup = new THREE.Group();
    const laserCount = 12;
    const lasers: THREE.Line[] = [];

    for (let i = 0; i < laserCount; i++) {
      const points = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 50, 0)];
      const laserGeo = new THREE.BufferGeometry().setFromPoints(points);
      const laserMat = new THREE.LineBasicMaterial({
        color: i % 3 === 0 ? 0x00f0ff : i % 3 === 1 ? 0xff007f : 0x00ff66,
      });
      const laserLine = new THREE.Line(laserGeo, laserMat);
      laserLine.rotation.z = (i / laserCount) * Math.PI * 2;
      laserLine.rotation.x = Math.sin(i) * 0.8;
      lasers.push(laserLine);
      discoGroup.add(laserLine);
    }

    const discoSphereGeo = new THREE.SphereGeometry(6, 16, 16);
    const discoSphereMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      wireframe: true,
      emissive: 0x00f0ff,
      emissiveIntensity: 0.7,
    });
    const discoSphere = new THREE.Mesh(discoSphereGeo, discoSphereMat);
    discoGroup.add(discoSphere);
    scene.add(discoGroup);

    // -------------------------------------------------------------
    // PRESET 7: AMBIENT NEBULA
    // -------------------------------------------------------------
    const nebulaGroup = new THREE.Group();
    const nebulaPlaneGeo = new THREE.PlaneGeometry(80, 80, 32, 32);
    const nebulaPlaneMat = new THREE.MeshBasicMaterial({
      color: 0x3b0764,
      wireframe: true,
      side: THREE.DoubleSide,
    });
    const nebulaPlane = new THREE.Mesh(nebulaPlaneGeo, nebulaPlaneMat);
    nebulaPlane.rotation.x = -Math.PI / 2.5;
    nebulaPlane.position.y = -5;
    nebulaGroup.add(nebulaPlane);

    // Floating Nebula Orbs
    const nebulaOrbs: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const orbGeo = new THREE.SphereGeometry(3 + i, 16, 16);
      const orbMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x6366f1 : 0xa855f7,
        wireframe: true,
      });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 30);
      nebulaOrbs.push(orb);
      nebulaGroup.add(orb);
    }
    scene.add(nebulaGroup);

    // -------------------------------------------------------------
    // PRESET 8: ACOUSTIC AURORA
    // -------------------------------------------------------------
    const auroraGroup = new THREE.Group();
    const starCount = 1200;
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(starCount * 3);

    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 80;
      starPos[i * 3 + 1] = (Math.random() - 0.5) * 60;
      starPos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.5,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.8,
    });
    const starPoints = new THREE.Points(starGeo, starMat);
    auroraGroup.add(starPoints);

    // Aurora Ribbon Wave
    const ribbonGeo = new THREE.CylinderGeometry(15, 20, 25, 32, 8, true);
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      wireframe: true,
      side: THREE.DoubleSide,
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.rotation.z = Math.PI / 4;
    auroraGroup.add(ribbonMesh);
    scene.add(auroraGroup);

    // Handle Resize
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Animation Loop
    let animationFrameId: number;
    let clock = new THREE.Clock();

    const render = () => {
      animationFrameId = requestAnimationFrame(render);
      const delta = clock.getDelta();
      const elapsedTime = clock.getElapsedTime();

      // Fetch live audio data
      const audioBands = getAudioDataRef.current();
      const { bass, mid, treble, overall, frequencyData } = audioBands;

      // Visibility based on effectivePreset
      tunnelGroup.visible = effectivePreset === 'tunnel';
      particleGroup.visible = effectivePreset === 'particles';
      synthwaveGroup.visible = effectivePreset === 'synthwave';
      rockFlamesGroup.visible = effectivePreset === 'rock_flames';
      hiphopGroup.visible = effectivePreset === 'hiphop_bounce';
      discoGroup.visible = effectivePreset === 'disco_lasers';
      nebulaGroup.visible = effectivePreset === 'ambient_nebula';
      auroraGroup.visible = effectivePreset === 'acoustic_aurora';

      // -------------------------------------------------------------
      // ANIMATION: TUNNEL
      // -------------------------------------------------------------
      if (effectivePreset === 'tunnel') {
        const speed = 15 + bass * 45;
        rings.forEach((ring, idx) => {
          ring.position.z += speed * delta;
          ring.rotation.z += (idx % 2 === 0 ? 0.4 : -0.4) * delta;
          const scale = 1 + bass * 0.4 + Math.sin(elapsedTime * 3 + idx) * 0.05;
          ring.scale.set(scale, scale, 1);
          if (ring.position.z > 20) ring.position.z = -ringCount * 6 + 20;
        });
        camera.position.set(0, 0, 40);
        camera.rotation.z = Math.sin(elapsedTime * 0.5) * 0.1 * (1 + bass);
      }

      // -------------------------------------------------------------
      // ANIMATION: PARTICLES SUPERNOVA
      // -------------------------------------------------------------
      if (effectivePreset === 'particles') {
        particleGroup.rotation.y += (0.2 + mid * 0.8) * delta;
        particleGroup.rotation.x += (0.1 + treble * 0.5) * delta;
        const coreScale = 1 + bass * 0.8;
        coreMesh.scale.set(coreScale, coreScale, coreScale);
        coreMesh.rotation.y += 0.5 * delta;
        camera.position.set(Math.sin(elapsedTime * 0.3) * 5 * (1 + bass * 0.5), 0, 40);
        camera.lookAt(0, 0, 0);
      }

      // -------------------------------------------------------------
      // ANIMATION: SYNTHWAVE
      // -------------------------------------------------------------
      if (effectivePreset === 'synthwave') {
        const sunScale = 1 + bass * 0.3;
        sunMesh.scale.set(sunScale, sunScale, 1);
        gridHelper.position.z = (elapsedTime * (10 + mid * 30)) % 5;

        for (let i = 0; i < barCount; i++) {
          const sampleIdx = Math.floor((i / barCount) * (frequencyData.length / 2));
          const val = (frequencyData[sampleIdx] || 0) / 255;
          const targetHeight = Math.max(0.5, val * 18 + bass * 4);
          eqBars[i].scale.y = THREE.MathUtils.lerp(eqBars[i].scale.y, targetHeight, 0.2);
          eqBars[i].position.y = eqBars[i].scale.y / 2 - 9.5;
        }
        camera.position.set(0, 2, 25);
        camera.lookAt(0, 4, -40);
      }

      // -------------------------------------------------------------
      // ANIMATION: ROCK FLAMES & MAGMA
      // -------------------------------------------------------------
      if (effectivePreset === 'rock_flames') {
        rockFlamesGroup.rotation.y += (0.4 + bass * 1.5) * delta;
        const magmaScale = 1 + bass * 0.9;
        magmaCoreMesh.scale.set(magmaScale, magmaScale, magmaScale);
        magmaCoreMesh.rotation.x += 1.2 * delta;
        magmaCoreMesh.rotation.z += 0.8 * delta;

        camera.position.set(Math.sin(elapsedTime * 0.8) * (2 + bass * 4), Math.cos(elapsedTime * 0.8) * (2 + bass * 4), 35);
        camera.lookAt(0, 0, 0);
      }

      // -------------------------------------------------------------
      // ANIMATION: HIP-HOP BOUNCE
      // -------------------------------------------------------------
      if (effectivePreset === 'hiphop_bounce') {
        hiphopGroup.rotation.y += (0.3 + mid * 0.5) * delta;
        for (let i = 0; i < circleEqCount; i++) {
          const sampleIdx = Math.floor((i / circleEqCount) * (frequencyData.length / 2));
          const val = (frequencyData[sampleIdx] || 0) / 255;
          const h = Math.max(0.8, val * 22 + bass * 8);
          circleBars[i].scale.y = THREE.MathUtils.lerp(circleBars[i].scale.y, h, 0.25);
        }

        shockwaveRings.forEach((sw, idx) => {
          const swScale = (elapsedTime * (4 + bass * 12) + idx * 4) % 25;
          sw.scale.set(swScale, swScale, 1);
        });

        camera.position.set(0, 15, 35);
        camera.lookAt(0, 0, 0);
      }

      // -------------------------------------------------------------
      // ANIMATION: DISCO LASERS
      // -------------------------------------------------------------
      if (effectivePreset === 'disco_lasers') {
        discoSphere.rotation.y += (1.0 + treble * 3.0) * delta;
        discoGroup.rotation.z += 0.4 * delta;

        lasers.forEach((l, idx) => {
          l.rotation.y += (idx % 2 === 0 ? 1.5 : -1.5) * delta;
          l.scale.setScalar(1 + treble * 0.8);
        });

        camera.position.set(Math.sin(elapsedTime * 0.5) * 8, Math.cos(elapsedTime * 0.5) * 8, 38);
        camera.lookAt(0, 0, 0);
      }

      // -------------------------------------------------------------
      // ANIMATION: AMBIENT NEBULA
      // -------------------------------------------------------------
      if (effectivePreset === 'ambient_nebula') {
        nebulaPlane.rotation.z = Math.sin(elapsedTime * 0.2) * 0.15;
        nebulaOrbs.forEach((orb, idx) => {
          orb.position.y += Math.sin(elapsedTime + idx) * 0.05;
          orb.rotation.y += (idx % 2 === 0 ? 0.3 : -0.3) * delta;
          const scale = 1 + mid * 0.4;
          orb.scale.setScalar(scale);
        });

        camera.position.set(0, 8, 42);
        camera.lookAt(0, 0, 0);
      }

      // -------------------------------------------------------------
      // ANIMATION: ACOUSTIC AURORA
      // -------------------------------------------------------------
      if (effectivePreset === 'acoustic_aurora') {
        auroraGroup.rotation.y += 0.15 * delta;
        ribbonMesh.rotation.y += (0.2 + treble * 0.5) * delta;
        ribbonMesh.scale.x = 1 + Math.sin(elapsedTime * 0.8) * 0.2 + treble * 0.4;

        camera.position.set(0, 0, 40);
        camera.lookAt(0, 0, 0);
      }

      renderer.render(scene, camera);
    };

    render();

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
      scene.traverse((obj: any) => {
        if (obj.geometry && typeof obj.geometry.dispose === 'function') {
          obj.geometry.dispose();
        }
        if (obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m: any) => m?.dispose?.());
          } else if (typeof obj.material.dispose === 'function') {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, [isOpen, effectivePreset]);

  if (!isOpen) return null;

  const presetsList: VisualizerPreset[] = [
    'auto',
    'tunnel',
    'particles',
    'synthwave',
    'rock_flames',
    'hiphop_bounce',
    'disco_lasers',
    'ambient_nebula',
    'acoustic_aurora',
  ];

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className="fixed inset-0 z-[80] bg-[#0a0512] overflow-hidden select-none font-mono"
    >
      {/* 3D WebGL Canvas */}
      <canvas
        ref={canvasRef}
        onDoubleClick={onClose}
        title="Doppelklick oder ESC zum Beenden"
        className="absolute inset-0 w-full h-full block cursor-pointer"
      />

      {/* Fullscreen Cyberpunk Ambient HUD Overlay */}
      <div
        className={`absolute inset-0 pointer-events-none transition-opacity duration-500 flex flex-col justify-between p-4 sm:p-6 ${
          showControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Top Header: Track Info & Controls */}
        <div className="flex items-center justify-between pointer-events-auto gap-2">
          <div className="flex items-center gap-3 bg-black/70 backdrop-blur-xl border border-pink-500/40 p-2.5 sm:p-3 px-3.5 sm:px-4 rounded-2xl shadow-[0_0_25px_rgba(255,0,127,0.3)] max-w-sm sm:max-w-md truncate">
            {currentTrack?.cover_path ? (
              <img
                src={currentTrack.cover_path}
                alt={currentTrack.title}
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl object-cover border border-cyan-400/50 shadow-md shrink-0"
              />
            ) : (
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-pink-500/20 border border-pink-500/50 flex items-center justify-center shrink-0">
                <Disc className="w-5 h-5 sm:w-6 sm:h-6 text-pink-400 animate-spin" />
              </div>
            )}

            <div className="truncate min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs text-cyan-400 font-bold uppercase tracking-wider truncate">
                <Sparkles className="w-3.5 h-3.5 text-pink-400 animate-pulse shrink-0" />
                <span>3D Visualizer • {preset === 'auto' ? `Auto (${getPresetLabel(effectivePreset)})` : getPresetLabel(effectivePreset)}</span>
              </div>
              <h2 className="text-xs sm:text-sm font-bold text-white truncate drop-shadow-md">
                {currentTrack?.title || 'MiaMusica Stream'}
              </h2>
              <p className="text-[11px] text-pink-400 truncate">
                {currentTrack?.artist || 'MiaMusica Radio'} {currentTrack?.genre ? `• ${currentTrack.genre}` : ''}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                onClose();
                openZenScreensaver();
              }}
              className="hidden sm:flex items-center gap-1.5 px-3 py-2.5 bg-black/70 hover:bg-purple-500/25 backdrop-blur-xl border border-purple-400/40 text-purple-200 rounded-2xl transition text-xs font-bold"
              title="Zur Themenwelt (Zen-Bildschirmschoner) wechseln"
            >
              <Sparkles className="w-4 h-4 text-purple-300" />
              <span>Themenwelt</span>
            </button>

            <button
              onClick={() => setShowScreensaverMenu(true)}
              className="p-2.5 sm:p-3 bg-black/70 hover:bg-purple-500/25 backdrop-blur-xl border border-purple-400/40 text-purple-200 rounded-2xl transition"
              title="Bildschirmschoner & Visuals Menü öffnen"
            >
              <Monitor className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              onClick={toggleFullscreenMode}
              className="p-2.5 sm:p-3 bg-black/70 hover:bg-cyan-500/20 backdrop-blur-xl border border-cyan-500/40 text-cyan-300 rounded-2xl transition shadow-[0_0_15px_rgba(0,240,255,0.3)]"
              title="Vollbild umschalten"
            >
              {isFullscreen ? <Minimize className="w-4 h-4 sm:w-5 sm:h-5" /> : <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />}
            </button>

            <button
              onClick={resetStageVisual}
              className="p-2.5 sm:p-3 bg-black/70 hover:bg-rose-600/30 backdrop-blur-xl border border-rose-500/45 text-rose-300 rounded-2xl transition"
              title="Reset: Standardansicht wiederherstellen (Visual aus)"
              aria-label="Reset auf Standardansicht"
            >
              <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              onClick={onClose}
              className="p-2.5 sm:p-3 bg-black/70 hover:bg-pink-600/30 backdrop-blur-xl border border-pink-500/50 text-pink-400 rounded-2xl transition shadow-[0_0_20px_rgba(255,0,127,0.4)]"
              title="Zurück zur Mediathek (Visual bleibt aktiv · ESC)"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Preset Selector Bar (Scrollable horizontally) */}
        <div className="pointer-events-auto my-auto flex justify-center w-full">
          <div className="flex items-center gap-1.5 bg-black/80 backdrop-blur-2xl border border-cyan-500/40 p-2 rounded-2xl shadow-[0_0_25px_rgba(0,240,255,0.25)] max-w-full overflow-x-auto scrollbar-none">
            {presetsList.map((p) => (
              <button
                key={p}
                onClick={() => setPreset(p)}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition whitespace-nowrap flex items-center gap-1 ${
                  preset === p
                    ? 'bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 text-white shadow-[0_0_12px_rgba(255,0,127,0.6)]'
                    : 'text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <span>{getPresetLabel(p)}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Bottom Player Controller Bar */}
        <div className="pointer-events-auto max-w-2xl mx-auto w-full bg-black/70 backdrop-blur-2xl border border-pink-500/40 p-3 sm:p-4 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.3)] flex flex-col gap-2.5 sm:gap-3">
          {/* Progress Scrubber */}
          <div className="flex items-center gap-3 text-xs font-mono text-slate-300">
            <span>{formatTime(currentTime)}</span>
            <input
              type="range"
              min="0"
              max={duration || 100}
              value={currentTime}
              onChange={(e) => {
                const newTime = parseFloat(e.target.value);
                if (audioRef.current) {
                  audioRef.current.currentTime = newTime;
                  setCurrentTime(newTime);
                }
              }}
              className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <span>{formatTime(duration)}</span>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setVolume(volume > 0 ? 0 : 0.8)}
                className="text-slate-400 hover:text-cyan-400 transition p-1"
              >
                {volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                className="w-20 accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer hidden sm:block"
              />
            </div>

            <div className="flex items-center gap-4">
              <button
                onClick={playPrevious}
                className="p-2 text-slate-300 hover:text-cyan-400 transition"
              >
                <SkipBack className="w-6 h-6" />
              </button>

              <button
                onClick={togglePlay}
                className="p-3.5 bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 hover:from-pink-500 hover:to-cyan-400 rounded-full text-slate-950 transition shadow-[0_0_20px_rgba(255,0,127,0.6)]"
              >
                {isPlaying ? (
                  <Pause className="w-6 h-6 fill-current text-white" />
                ) : (
                  <Play className="w-6 h-6 fill-current text-white" />
                )}
              </button>

              <button
                onClick={playNext}
                className="p-2 text-slate-300 hover:text-cyan-400 transition"
              >
                <SkipForward className="w-6 h-6" />
              </button>
            </div>

            <div className="text-xs text-pink-400 font-mono hidden sm:flex items-center gap-1">
              <Radio className="w-4 h-4 text-cyan-300 animate-pulse" />
              <span>LIVE AUDIO</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
