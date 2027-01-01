import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import ShareRoundedIcon from '@mui/icons-material/ShareRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import VolumeUpRoundedIcon from '@mui/icons-material/VolumeUpRounded';
import VolumeOffRoundedIcon from '@mui/icons-material/VolumeOffRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import ThunderstormRoundedIcon from '@mui/icons-material/ThunderstormRounded';

const TARGET = new Date('2027-01-01T00:00:00').getTime();
const CLICK_WORDS = ['¡SALUD!', 'CHINCHÍN', '2027', 'BOOM', 'BRINDIS'];

const MODES = [
  { id: 'celeste', primary: '#7DD3FC', secondary: '#FDE68A', bgTop: '#03050C', bgBottom: '#0B1228' },
  { id: 'oro', primary: '#FFD166', secondary: '#FF7B54', bgTop: '#070409', bgBottom: '#1B0D16' },
  { id: 'aurora', primary: '#38BDF8', secondary: '#C084FC', bgTop: '#030612', bgBottom: '#111633' },
  { id: 'tormenta', primary: '#93C5FD', secondary: '#E2E8F0', bgTop: '#020306', bgBottom: '#0A0E17' },
];

function getClock(forceNewYear) {
  const now = Date.now();
  const diff = TARGET - now;
  const after = forceNewYear || diff <= 0;
  const span = after ? Math.max(0, now - TARGET) : diff;
  const sec = Math.floor(span / 1000);
  return {
    after,
    days: Math.floor(sec / 86400),
    h: String(Math.floor((sec / 3600) % 24)).padStart(2, '0'),
    m: String(Math.floor((sec / 60) % 60)).padStart(2, '0'),
    s: String(sec % 60).padStart(2, '0'),
  };
}

function createImpulseResponse(ctx, seconds = 1.9, decay = 2.4) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      data[i] = (Math.random() * 2 - 1) * env;
    }
  }
  return impulse;
}

function createNoiseBuffer(ctx, seconds = 2.4, pink = false) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (!pink) {
      data[i] = white;
    } else {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

function getAudioEngine(audioRef) {
  if (!audioRef.current) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.85;

    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponse(ctx, 2.1, 2.5);
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.28;

    compressor.connect(masterGain);
    compressor.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    const rainBuffer = createNoiseBuffer(ctx, 3.0, true);
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = rainBuffer;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1150;
    rainFilter.Q.value = 0.45;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0001;

    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(masterGain);
    rainSrc.start();

    audioRef.current = {
      ctx,
      bus: compressor,
      rainGain,
      whiteNoise: createNoiseBuffer(ctx, 2.0, false),
      pinkNoise: createNoiseBuffer(ctx, 2.4, true),
      lastLaunch: 0,
      lastBoom: 0,
      lastThunder: 0,
    };
  }
  const { ctx } = audioRef.current;
  if (ctx.state === 'suspended') ctx.resume();
  return audioRef.current;
}

function setRainBedLevel(audioRef, active) {
  if (!audioRef.current) return;
  const { ctx, rainGain } = audioRef.current;
  const now = ctx.currentTime;
  rainGain.gain.cancelScheduledValues(now);
  rainGain.gain.setTargetAtTime(active ? 0.16 : 0.0001, now, 0.25);
}

function playThunderClap(audioRef, intensity = 1, pan = 0, delaySec = 0.15) {
  const { ctx, bus, pinkNoise, lastThunder } = getAudioEngine(audioRef);
  const nowMs = performance.now();
  if (nowMs - lastThunder < 900) return;
  audioRef.current.lastThunder = nowMs;

  const t = ctx.currentTime + Math.max(0, delaySec);
  const p = Math.min(1.3, Math.max(0.5, intensity));
  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (panner) {
    panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    panner.connect(bus);
  }
  const dest = panner || bus;

  const rumble = ctx.createBufferSource();
  rumble.buffer = pinkNoise;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(520, t);
  lp.frequency.exponentialRampToValueAtTime(85, t + 2.2);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.32 * p, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);

  rumble.connect(lp);
  lp.connect(g);
  g.connect(dest);
  rumble.start(t, Math.random() * 0.5, 2.7);
}

function playLaunchWhoosh(audioRef, pan = 0) {
  const { ctx, bus, whiteNoise, lastLaunch } = getAudioEngine(audioRef);
  const nowMs = performance.now();
  if (nowMs - lastLaunch < 180) return;
  audioRef.current.lastLaunch = nowMs;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = whiteNoise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 3.2;
  filter.frequency.setValueAtTime(320, now);
  filter.frequency.exponentialRampToValueAtTime(2400, now + 0.36);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.055, now + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (panner) {
    panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(bus);
  } else {
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
  }

  src.start(now, Math.random() * 0.9, 0.46);
}

function playRealisticFirework(audioRef, power = 1, pan = 0, cooldownMs = 360) {
  const { ctx, bus, whiteNoise, pinkNoise, lastBoom } = getAudioEngine(audioRef);
  const nowMs = performance.now();
  if (nowMs - lastBoom < cooldownMs) return;
  audioRef.current.lastBoom = nowMs;

  const now = ctx.currentTime;
  const p = Math.min(1.4, Math.max(0.6, power));
  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (panner) {
    panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    panner.connect(bus);
  }
  const dest = panner || bus;

  const punch = ctx.createOscillator();
  const punchGain = ctx.createGain();
  punch.type = 'sine';
  punch.frequency.setValueAtTime(165 * (0.92 + Math.random() * 0.16), now);
  punch.frequency.exponentialRampToValueAtTime(32, now + 0.28);
  punchGain.gain.setValueAtTime(0.001, now);
  punchGain.gain.linearRampToValueAtTime(0.32 * p, now + 0.008);
  punchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
  punch.connect(punchGain);
  punchGain.connect(dest);
  punch.start(now);
  punch.stop(now + 0.36);

  const boom = ctx.createBufferSource();
  boom.buffer = pinkNoise;
  const boomFilter = ctx.createBiquadFilter();
  boomFilter.type = 'lowpass';
  boomFilter.frequency.setValueAtTime(1800, now);
  boomFilter.frequency.exponentialRampToValueAtTime(140, now + 1.15);

  const boomGain = ctx.createGain();
  boomGain.gain.setValueAtTime(0.001, now);
  boomGain.gain.linearRampToValueAtTime(0.28 * p, now + 0.02);
  boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

  boom.connect(boomFilter);
  boomFilter.connect(boomGain);
  boomGain.connect(dest);
  boom.start(now, Math.random() * 0.6, 1.3);

  const crackle = ctx.createBufferSource();
  crackle.buffer = whiteNoise;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2800;

  const crackleGain = ctx.createGain();
  crackleGain.gain.setValueAtTime(0.0001, now + 0.08);
  crackleGain.gain.linearRampToValueAtTime(0.09 * p, now + 0.16);
  crackleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

  crackle.connect(hp);
  hp.connect(crackleGain);
  crackleGain.connect(dest);
  crackle.start(now + 0.08, Math.random() * 0.7, 0.92);
}

function playRealisticGlassClink(audioRef) {
  const { ctx, bus, whiteNoise } = getAudioEngine(audioRef);
  const now = ctx.currentTime;

  const glasses = [
    { base: 1860, delay: 0.0 },
    { base: 2095, delay: 0.055 },
  ];

  glasses.forEach(({ base, delay }, idx) => {
    const t = now + delay;
    const ratios = [1, 2.756, 5.404];
    ratios.forEach((ratio, rIdx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const detune = (Math.random() - 0.5) * 18;
      osc.frequency.setValueAtTime(base * ratio + detune, t);

      const peak = (idx === 0 ? 0.11 : 0.095) / (rIdx * 1.9 + 1);
      const decay = rIdx === 0 ? 0.95 : rIdx === 1 ? 0.42 : 0.16;

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

      osc.connect(gain);
      gain.connect(bus);
      osc.start(t);
      osc.stop(t + decay + 0.04);
    });

    const tap = ctx.createBufferSource();
    tap.buffer = whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3800 + idx * 550;
    bp.Q.value = 7;

    const tapGain = ctx.createGain();
    tapGain.gain.setValueAtTime(0.0001, t);
    tapGain.gain.linearRampToValueAtTime(0.14, t + 0.002);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);

    tap.connect(bp);
    bp.connect(tapGain);
    tapGain.connect(bus);
    tap.start(t, 0, 0.04);
  });
}

function playMidnightBell(audioRef, festive) {
  const { ctx, bus } = getAudioEngine(audioRef);
  const now = ctx.currentTime;
  const freqs = festive ? [523.25, 659.25, 783.99, 1046.5] : [440, 659.25];
  freqs.forEach((f, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const t = now + i * 0.12;
    osc.frequency.setValueAtTime(f, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.04, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t);
    osc.stop(t + 1.45);
  });
}

function drawLosAngelesSkyline(ctx, w, h, pointerX, lightningFlash, primary, secondary, timeSec) {
  const baseY = h;
  const buildings = [
    { x: 0.00, w: 0.07, h: 0.13, spire: false },
    { x: 0.06, w: 0.08, h: 0.19, spire: true },
    { x: 0.13, w: 0.07, h: 0.15, spire: false },
    { x: 0.19, w: 0.09, h: 0.23, spire: false },
    { x: 0.27, w: 0.06, h: 0.16, spire: false },
    { x: 0.32, w: 0.09, h: 0.26, spire: true },
    { x: 0.40, w: 0.08, h: 0.18, spire: false },
    { x: 0.47, w: 0.07, h: 0.14, spire: false },
    { x: 0.53, w: 0.10, h: 0.24, spire: false },
    { x: 0.62, w: 0.07, h: 0.17, spire: true },
    { x: 0.68, w: 0.09, h: 0.22, spire: false },
    { x: 0.76, w: 0.08, h: 0.25, spire: true },
    { x: 0.83, w: 0.08, h: 0.16, spire: false },
    { x: 0.90, w: 0.11, h: 0.20, spire: false },
  ];

  ctx.save();
  const shiftX = pointerX * 14;

  const haze = ctx.createLinearGradient(0, h * 0.66, 0, h);
  haze.addColorStop(0, 'rgba(15, 23, 42, 0)');
  haze.addColorStop(1, `rgba(56, 189, 248, ${0.06 + lightningFlash * 0.25})`);
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * 0.66, w, h * 0.34);

  buildings.forEach((b, idx) => {
    const bx = b.x * w + shiftX * (0.6 + (idx % 3) * 0.2);
    const bw = b.w * w + 4;
    const bh = b.h * h;
    const by = baseY - bh;

    ctx.fillStyle = lightningFlash > 0.05 ? '#162238' : '#070B14';
    ctx.fillRect(bx, by, bw, bh);

    ctx.strokeStyle = lightningFlash > 0.05 ? 'rgba(219, 234, 254, 0.45)' : `${primary}24`;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);

    if (b.spire) {
      const tipY = by - h * 0.045;
      ctx.beginPath();
      ctx.moveTo(bx + bw * 0.5, by);
      ctx.lineTo(bx + bw * 0.5, tipY);
      ctx.stroke();

      const blink = Math.sin(timeSec * 3.2 + idx * 1.7) > 0.2;
      if (blink) {
        ctx.fillStyle = '#FB7185';
        ctx.beginPath();
        ctx.arc(bx + bw * 0.5, tipY, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const cols = Math.max(2, Math.floor(bw / 11));
    const rows = Math.max(3, Math.floor(bh / 16));
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const seed = (idx * 31 + r * 17 + c * 7) % 11;
        if (seed === 0 || seed === 3) {
          ctx.fillStyle = seed === 0 ? `${secondary}66` : `${primary}55`;
          ctx.fillRect(bx + c * 9, by + r * 13, 3.2, 5.5);
        }
      }
    }
  });

  ctx.restore();
}

function CurvedToastHeader({ text, primary, secondary, clinking, year2027 }) {
  return (
    <Box
      sx={{
        position: 'relative',
        width: { xs: 310, sm: 420 },
        height: { xs: 145, sm: 175 },
        mx: 'auto',
        filter: `drop-shadow(0 0 ${clinking || year2027 ? 24 : 12}px ${primary}66)`,
        transition: 'filter 0.3s ease',
      }}
    >
      <svg viewBox="0 0 420 185" width="100%" height="100%" style={{ overflow: 'visible' }}>
        <defs>
          <path id="felizArc" d="M 32 105 Q 210 8 388 105" />
          <linearGradient id="arcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={secondary} />
            <stop offset="50%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor={primary} />
          </linearGradient>
          <linearGradient id="glassGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="55%" stopColor={primary} stopOpacity="0.88" />
            <stop offset="100%" stopColor={secondary} stopOpacity="0.9" />
          </linearGradient>
          <linearGradient id="liquidGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={secondary} stopOpacity="0.8" />
            <stop offset="100%" stopColor={primary} stopOpacity="0.22" />
          </linearGradient>
        </defs>

        <text fill="url(#arcGrad)" fontSize="24" fontWeight="800" letterSpacing="5.5" textAnchor="middle">
          <textPath href="#felizArc" startOffset="50%">
            {text}
          </textPath>
        </text>

        <g
          style={{
            transformOrigin: '210px 88px',
            transform: clinking || year2027 ? 'scale(1.35)' : 'scale(0.85)',
            opacity: clinking || year2027 ? 1 : 0.55,
            transition: 'all 0.3s ease',
          }}
        >
          <circle cx="210" cy="88" r="18" fill={secondary} opacity="0.24" />
          <path d="M210 68 L214 84 L230 88 L214 92 L210 108 L206 92 L190 88 L206 84 Z" fill="#FFFBEB" />
        </g>

        <g
          style={{
            transformOrigin: '204px 176px',
            transform: clinking ? 'rotate(12deg) translateX(7px)' : 'rotate(4deg)',
            transition: 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <path d="M156 96 L198 96 L192 128 Q177 137 162 128 Z" fill="url(#liquidGrad)" />
          <path d="M152 84 L202 84 L195 128 Q177 140 159 128 Z" fill="none" stroke="url(#glassGrad)" strokeWidth="2.5" strokeLinejoin="round" />
          <line x1="177" y1="134" x2="177" y2="172" stroke="url(#glassGrad)" strokeWidth="2.3" />
          <ellipse cx="177" cy="174" rx="20" ry="3.6" fill="none" stroke="url(#glassGrad)" strokeWidth="2.3" />
          <circle cx="171" cy="108" r="2.2" fill="#FFFBEB" />
          <circle cx="183" cy="116" r="1.7" fill={secondary} />
        </g>

        <g
          style={{
            transformOrigin: '216px 176px',
            transform: clinking ? 'rotate(-12deg) translateX(-7px)' : 'rotate(-4deg)',
            transition: 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <path d="M222 96 L264 96 L258 128 Q243 137 228 128 Z" fill="url(#liquidGrad)" />
          <path d="M218 84 L268 84 L261 128 Q243 140 225 128 Z" fill="none" stroke="url(#glassGrad)" strokeWidth="2.5" strokeLinejoin="round" />
          <line x1="243" y1="134" x2="243" y2="172" stroke="url(#glassGrad)" strokeWidth="2.3" />
          <ellipse cx="243" cy="174" rx="20" ry="3.6" fill="none" stroke="url(#glassGrad)" strokeWidth="2.3" />
          <circle cx="237" cy="114" r="1.8" fill="#FFFBEB" />
          <circle cx="250" cy="106" r="2.2" fill={primary} />
        </g>
      </svg>
    </Box>
  );
}

export default function App() {
  const canvasRef = useRef(null);
  const audioRef = useRef(null);
  const soundRef = useRef(false);
  const stormRef = useRef(true);
  const welcomeFiredRef = useRef(false);

  const simRef = useRef({
    sparks: [],
    rings: [],
    stars4: [],
    bubbles: [],
    rockets: [],
    popups: [],
    confetti: [],
    rain: [],
    bolts: [],
    lightningFlash: 0,
    flash: 0,
    pointerX: 0,
    pointerY: 0,
    dragging: false,
  });

  const { recipient, forceNewYear } = useMemo(() => {
    const p = new URLSearchParams(window.location.search);
    return {
      recipient: p.get('para')?.trim() || '',
      forceNewYear: p.get('test') === '2027',
    };
  }, []);

  const [clock, setClock] = useState(() => getClock(forceNewYear));
  const [modeIdx, setModeIdx] = useState(3);
  const [storm, setStorm] = useState(true);
  const [overdrive, setOverdrive] = useState(false);
  const [sound, setSound] = useState(false);
  const [copied, setCopied] = useState(false);
  const [clinking, setClinking] = useState(false);
  const [shake, setShake] = useState(false);
  const [toasts, setToasts] = useState(0);
  const [celebrated, setCelebrated] = useState(false);

  const mode = MODES[modeIdx];
  const is2027 = clock.after || celebrated;

  useEffect(() => {
    soundRef.current = sound;
    setRainBedLevel(audioRef, sound && stormRef.current);
  }, [sound]);

  useEffect(() => {
    stormRef.current = storm;
    setRainBedLevel(audioRef, soundRef.current && storm);
  }, [storm]);

  useEffect(() => {
    const id = setInterval(() => {
      const next = getClock(forceNewYear);
      setClock(next);
      if (next.after) setCelebrated(true);
    }, 1000);
    return () => clearInterval(id);
  }, [forceNewYear]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let raf;
    let stars = [];
    let ribbons = [];
    const orbs = [
      { x: 0.2, y: 0.25, r: 190, vx: 0.00045, vy: 0.0003 },
      { x: 0.8, y: 0.65, r: 230, vx: -0.00038, vy: -0.00035 },
    ];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      stars = Array.from({ length: 150 }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        vx: (Math.random() - 0.5) * 0.28,
        vy: (Math.random() - 0.5) * 0.28,
        r: Math.random() * 1.6 + 0.4,
        phase: Math.random() * Math.PI * 2,
        speed: 0.02 + Math.random() * 0.03,
        tint: Math.random() > 0.65 ? mode.secondary : mode.primary,
      }));

      simRef.current.rain = Array.from({ length: 190 }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        len: 14 + Math.random() * 20,
        speed: 14 + Math.random() * 10,
        wind: -3.2 - Math.random() * 1.8,
        alpha: 0.16 + Math.random() * 0.28,
      }));
    };

    const spawnLightning = (targetX) => {
      const w = Math.max(1, window.innerWidth);
      const h = window.innerHeight;
      const startX = targetX ?? w * (0.15 + Math.random() * 0.7);
      const points = [[startX, 0]];
      let curX = startX;
      let curY = 0;
      while (curY < h * 0.72) {
        curY += 36 + Math.random() * 52;
        curX += (Math.random() - 0.5) * 85;
        points.push([curX, curY]);
      }

      simRef.current.bolts.push({ points, life: 1 });
      simRef.current.lightningFlash = Math.max(simRef.current.lightningFlash, 0.34);

      if (soundRef.current) {
        const pan = (startX / w) * 2 - 1;
        playThunderClap(audioRef, 0.8 + Math.random() * 0.45, pan, 0.12 + Math.random() * 0.35);
      }
    };

    const spawnRichBurst = (x, y, power = 1.25, label, withSound = false) => {
      const s = simRef.current;
      s.flash = Math.min(0.28, s.flash + 0.14 * power);
      s.rings.push({ x, y, r: 8, alpha: 0.95, color: mode.primary, width: 2.5 });
      s.rings.push({ x, y, r: 2, alpha: 0.75, color: mode.secondary, width: 1.5 });

      const total = Math.round(95 * power);
      for (let i = 0; i < total; i++) {
        const a = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.25;
        const sp = (Math.random() * 7.5 + 1.8) * power;
        s.sparks.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 0.9,
          life: 1,
          decay: 0.011 + Math.random() * 0.012,
          color: i % 3 === 0 ? mode.secondary : i % 2 === 0 ? mode.primary : '#FFFBEB',
          size: Math.random() * 2.8 + 0.9,
        });
      }

      for (let k = 0; k < 10; k++) {
        const a = Math.random() * Math.PI * 2;
        const sp = Math.random() * 5 + 1.6;
        s.stars4.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          size: Math.random() * 7 + 5,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 0.18,
          life: 1,
          color: k % 2 === 0 ? '#FFFBEB' : mode.secondary,
        });
      }

      for (let b = 0; b < 16; b++) {
        s.bubbles.push({
          x: x + (Math.random() - 0.5) * 90,
          y: y + (Math.random() - 0.5) * 40,
          vy: -(Math.random() * 2.6 + 1.2),
          vx: (Math.random() - 0.5) * 1.1,
          r: Math.random() * 4 + 2,
          life: 1,
          color: b % 2 === 0 ? mode.primary : '#FFFFFF',
        });
      }

      for (let c = 0; c < 14; c++) {
        s.confetti.push({
          x: x + (Math.random() - 0.5) * 60,
          y: y + (Math.random() - 0.5) * 20,
          vx: (Math.random() - 0.5) * 5,
          vy: -(Math.random() * 3.5 + 1),
          w: 6 + Math.random() * 5,
          h: 3 + Math.random() * 3,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 0.25,
          life: 1,
          color: c % 2 === 0 ? mode.primary : mode.secondary,
        });
      }

      if (label) {
        s.popups.push({
          x,
          y,
          vy: -1.65,
          rot: (Math.random() - 0.5) * 0.22,
          life: 1,
          text: label,
          color: mode.secondary,
        });
      }

      if (withSound && soundRef.current) {
        const pan = (x / Math.max(1, window.innerWidth)) * 2 - 1;
        playRealisticFirework(audioRef, power, pan);
      }
    };

    const launchRocket = (targetX, targetY, label) => {
      const w = Math.max(1, window.innerWidth);
      const h = window.innerHeight;
      simRef.current.rockets.push({
        x: targetX + (Math.random() - 0.5) * 80,
        y: h + 12,
        tx: targetX,
        ty: targetY,
        label,
        color: Math.random() > 0.5 ? mode.primary : mode.secondary,
      });
      if (soundRef.current) {
        playLaunchWhoosh(audioRef, (targetX / w) * 2 - 1);
      }
    };

    const triggerShake = () => {
      setShake(true);
      setTimeout(() => setShake(false), 220);
    };

    const onMove = (e) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      simRef.current.pointerX = (e.clientX / w - 0.5) * 2;
      simRef.current.pointerY = (e.clientY / h - 0.5) * 2;
      if (simRef.current.dragging && Math.random() < 0.65) {
        simRef.current.sparks.push({
          x: e.clientX,
          y: e.clientY,
          vx: (Math.random() - 0.5) * 2.2,
          vy: (Math.random() - 0.5) * 2.2 - 0.6,
          life: 0.85,
          decay: 0.03,
          color: Math.random() > 0.5 ? mode.primary : mode.secondary,
          size: 2.1,
        });
      }
    };

    const onDown = (e) => {
      if (e.target.closest('[data-hud="true"]')) return;
      simRef.current.dragging = true;
      const word = CLICK_WORDS[Math.floor(Math.random() * CLICK_WORDS.length)];
      launchRocket(e.clientX, e.clientY, word);
      spawnRichBurst(e.clientX, e.clientY, is2027 || overdrive ? 1.4 : 1.15, word, true);
      if (stormRef.current && Math.random() < 0.45) {
        spawnLightning(e.clientX);
      }
      triggerShake();
    };

    const onUp = () => {
      simRef.current.dragging = false;
    };

    resize();

    if (is2027 && !welcomeFiredRef.current) {
      welcomeFiredRef.current = true;
      const w = window.innerWidth;
      const h = window.innerHeight;
      [0.25, 0.5, 0.75].forEach((rx, idx) => {
        setTimeout(() => launchRocket(w * rx, h * (0.24 + idx * 0.04), '¡2027!'), idx * 240);
      });
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);

    const drawStar4 = (x, y, size, rot, color, alpha) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? size : size * 0.28;
        const ang = (Math.PI * i) / 4;
        if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const loop = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const sim = simRef.current;
      const timeSec = performance.now() / 1000;

      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, mode.bgTop);
      grad.addColorStop(1, mode.bgBottom);
      ctx.globalAlpha = stormRef.current ? 0.34 : 0.24;
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;

      for (const o of orbs) {
        o.x += o.vx * (is2027 || overdrive ? 2.4 : 1);
        o.y += o.vy * (is2027 || overdrive ? 2.4 : 1);
        if (o.x < 0.05 || o.x > 0.95) o.vx *= -1;
        if (o.y < 0.05 || o.y > 0.95) o.vy *= -1;

        const ox = o.x * w + sim.pointerX * 28;
        const oy = o.y * h + sim.pointerY * 22;
        const g = ctx.createRadialGradient(ox, oy, 10, ox, oy, o.r);
        g.addColorStop(0, `${mode.primary}20`);
        g.addColorStop(0.6, `${mode.secondary}0d`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      const drift = is2027 || overdrive ? 2.3 : 1;
      for (const s of stars) {
        s.x = (s.x + s.vx * drift + w) % w;
        s.y = (s.y + s.vy * drift + h) % h;
        s.phase += s.speed * drift;
        const px = s.x + sim.pointerX * s.r * 6;
        const py = s.y + sim.pointerY * s.r * 6;
        ctx.globalAlpha = (stormRef.current ? 0.14 : 0.28) + (Math.sin(s.phase) * 0.5 + 0.5) * 0.45;
        ctx.fillStyle = s.tint;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (stormRef.current) {
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
        ctx.lineWidth = 1.1;
        for (const drop of sim.rain) {
          drop.x += drop.wind;
          drop.y += drop.speed;
          if (drop.y > h || drop.x < -30) {
            drop.x = Math.random() * (w + 120);
            drop.y = -20;
          }
          ctx.globalAlpha = drop.alpha;
          ctx.beginPath();
          ctx.moveTo(drop.x, drop.y);
          ctx.lineTo(drop.x + drop.wind * 2.4, drop.y + drop.len);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      sim.bolts = sim.bolts.filter((bt) => bt.life > 0.04);
      for (const bt of sim.bolts) {
        ctx.save();
        ctx.globalAlpha = bt.life;
        ctx.strokeStyle = '#E0F2FE';
        ctx.shadowColor = '#60A5FA';
        ctx.shadowBlur = 24;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        bt.points.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
        bt.life -= 0.075;
      }

      if (sim.lightningFlash > 0.005) {
        ctx.fillStyle = '#DBEAFE';
        ctx.globalAlpha = sim.lightningFlash;
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
        sim.lightningFlash *= 0.82;
      }

      if (stormRef.current || mode.id === 'tormenta') {
        drawLosAngelesSkyline(ctx, w, h, sim.pointerX, sim.lightningFlash, mode.primary, mode.secondary, timeSec);
      }

      if (Math.random() < (is2027 || overdrive ? 0.05 : 0.02)) {
        ribbons.push({
          x: Math.random() * w * 0.9,
          y: Math.random() * h * 0.45,
          vx: (Math.random() > 0.5 ? 1 : -1) * (8 + Math.random() * 6),
          vy: 2.5 + Math.random() * 4,
          life: 1,
          color: Math.random() > 0.5 ? mode.primary : mode.secondary,
        });
      }
      ribbons = ribbons.filter((rb) => rb.life > 0.04);
      for (const rb of ribbons) {
        rb.x += rb.vx;
        rb.y += rb.vy;
        rb.life -= 0.022;
        ctx.strokeStyle = rb.color;
        ctx.globalAlpha = rb.life * 0.85;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rb.x, rb.y);
        ctx.lineTo(rb.x - rb.vx * 6.5, rb.y - rb.vy * 6.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      const nextRockets = [];
      for (const rk of sim.rockets) {
        rk.x += (rk.tx - rk.x) * 0.12;
        rk.y -= 14;
        ctx.strokeStyle = rk.color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(rk.x, rk.y);
        ctx.lineTo(rk.x, rk.y + 24);
        ctx.stroke();
        if (rk.y <= rk.ty) {
          spawnRichBurst(rk.tx, rk.ty, 0.95, rk.label, true);
        } else {
          nextRockets.push(rk);
        }
      }
      sim.rockets = nextRockets;

      sim.rings = sim.rings.filter((rg) => rg.alpha > 0.02);
      for (const rg of sim.rings) {
        rg.r += 5.5;
        rg.alpha *= 0.935;
        ctx.strokeStyle = rg.color;
        ctx.globalAlpha = rg.alpha;
        ctx.lineWidth = rg.width;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      sim.sparks = sim.sparks.filter((sp) => sp.life > 0.02);
      for (const sp of sim.sparks) {
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vy += 0.06;
        sp.vx *= 0.985;
        sp.life -= sp.decay;
        ctx.globalAlpha = sp.life;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      sim.stars4 = sim.stars4.filter((st) => st.life > 0.03);
      for (const st of sim.stars4) {
        st.x += st.vx;
        st.y += st.vy;
        st.vx *= 0.96;
        st.vy *= 0.96;
        st.rot += st.vrot;
        st.life -= 0.016;
        drawStar4(st.x, st.y, st.size * st.life, st.rot, st.color, st.life);
      }

      sim.bubbles = sim.bubbles.filter((b) => b.life > 0.03);
      for (const b of sim.bubbles) {
        b.x += b.vx + Math.sin(b.life * 14) * 0.4;
        b.y += b.vy;
        b.life -= 0.013;
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = b.life * 0.85;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      sim.confetti = sim.confetti.filter((cf) => cf.life > 0.03 && cf.y < h + 30);
      for (const cf of sim.confetti) {
        cf.x += cf.vx;
        cf.y += cf.vy;
        cf.vy += 0.14;
        cf.vx *= 0.98;
        cf.rot += cf.vrot;
        cf.life -= 0.008;
        ctx.save();
        ctx.translate(cf.x, cf.y);
        ctx.rotate(cf.rot);
        ctx.globalAlpha = cf.life;
        ctx.fillStyle = cf.color;
        ctx.fillRect(-cf.w / 2, -cf.h / 2, cf.w, cf.h);
        ctx.restore();
      }

      sim.popups = sim.popups.filter((p) => p.life > 0.03);
      for (const p of sim.popups) {
        p.y += p.vy;
        p.life -= 0.018;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.life;
        ctx.font = '800 18px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFBEB';
        ctx.fillText(p.text, 0, 0);
        ctx.restore();
      }

      if (sim.flash > 0.005) {
        ctx.fillStyle = mode.primary;
        ctx.globalAlpha = sim.flash;
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
        sim.flash *= 0.85;
      }

      raf = requestAnimationFrame(loop);
    };
    loop();

    const lightningTimer = stormRef.current
      ? setInterval(() => {
          if (Math.random() < 0.55) spawnLightning();
        }, 4200)
      : null;

    const autoTimer =
      is2027 || overdrive
        ? setInterval(() => {
            const tx = window.innerWidth * (0.18 + Math.random() * 0.64);
            const ty = window.innerHeight * (0.18 + Math.random() * 0.36);
            launchRocket(tx, ty);
          }, overdrive ? 650 : 1200)
        : null;

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      if (lightningTimer) clearInterval(lightningTimer);
      if (autoTimer) clearInterval(autoTimer);
    };
  }, [is2027, mode, overdrive, storm]);

  const handleSalud = () => {
    setToasts((n) => n + 1);
    setCelebrated(true);
    setClinking(true);
    setShake(true);
    setTimeout(() => setClinking(false), 500);
    setTimeout(() => setShake(false), 240);

    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = simRef.current;
    s.flash = 0.24;

    if (soundRef.current) {
      playRealisticGlassClink(audioRef);
      setTimeout(() => playRealisticFirework(audioRef, 1.35, 0, 0), 140);
      setTimeout(() => playRealisticFirework(audioRef, 1.15, -0.55, 0), 380);
      setTimeout(() => playRealisticFirework(audioRef, 1.15, 0.55, 0), 580);
      if (stormRef.current) playThunderClap(audioRef, 1.1, 0, 0.35);
      playMidnightBell(audioRef, true);
    }

    const points = [
      [w * 0.5, h * 0.34, 1.6, '¡SALUD!'],
      [w * 0.22, h * 0.28, 1.25, '2027'],
      [w * 0.78, h * 0.28, 1.25, 'CHINCHÍN'],
      [w * 0.35, h * 0.52, 1.15, null],
      [w * 0.65, h * 0.52, 1.15, null],
    ];

    points.forEach(([px, py, pwr, word], idx) => {
      setTimeout(() => {
        s.rockets.push({ x: px, y: h + 10, tx: px, ty: py, color: mode.primary });
        s.rings.push({ x: px, y: py, r: 8, alpha: 0.95, color: mode.primary, width: 2.5 });
        if (word) {
          s.popups.push({ x: px, y: py, vy: -1.8, rot: (idx - 1) * 0.08, life: 1.15, text: word });
        }
        for (let i = 0; i < Math.round(75 * pwr); i++) {
          const a = (Math.PI * 2 * i) / 75;
          const sp = (Math.random() * 7.5 + 2) * pwr;
          s.sparks.push({
            x: px,
            y: py,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp - 0.8,
            life: 1,
            decay: 0.012,
            color: i % 2 === 0 ? mode.primary : mode.secondary,
            size: Math.random() * 2.8 + 0.9,
          });
        }
        for (let k = 0; k < 10; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = Math.random() * 5 + 1.5;
          s.stars4.push({
            x: px,
            y: py,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 10,
            rot: Math.random() * Math.PI,
            vrot: 0.16,
            life: 1,
            color: '#FFFBEB',
          });
        }
        for (let c = 0; c < 18; c++) {
          s.confetti.push({
            x: px,
            y: py,
            vx: (Math.random() - 0.5) * 6,
            vy: -(Math.random() * 4 + 1.5),
            w: 7,
            h: 4,
            rot: Math.random() * Math.PI,
            vrot: 0.2,
            life: 1,
            color: c % 2 === 0 ? mode.primary : mode.secondary,
          });
        }
      }, idx * 110);
    });
  };

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    soundRef.current = next;
    if (next) {
      setRainBedLevel(audioRef, stormRef.current);
      playRealisticGlassClink(audioRef);
      playMidnightBell(audioRef, is2027);
    } else {
      setRainBedLevel(audioRef, false);
    }
  };

  const copyLink = async () => {
    const base = window.location.href.split('?')[0];
    const url = recipient ? `${base}?para=${encodeURIComponent(recipient)}` : base;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const curvedTitle = recipient ? `FELIZ AÑO · ${recipient.toUpperCase()}` : 'FELIZ AÑO NUEVO';

  return (
    <Box
      sx={{
        position: 'relative',
        width: '100vw',
        height: '100dvh',
        overflow: 'hidden',
        bgcolor: mode.bgTop,
        color: '#FFFBEB',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        px: { xs: 2, sm: 4 },
        py: { xs: 2, sm: 3.5 },
        userSelect: 'none',
        transform: shake ? 'translate3d(0, -3px, 0) scale(1.01)' : 'none',
        transition: 'transform 0.12s ease-out',
      }}
    >
      <canvas ref={canvasRef} style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: 0 }} />

      <Stack data-hud="true" direction="row" alignItems="center" justifyContent="space-between" sx={{ position: 'relative', zIndex: 2 }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: mode.primary, boxShadow: `0 0 12px ${mode.primary}` }} />
          <Typography sx={{ fontSize: '0.72rem', letterSpacing: '0.24em', fontWeight: 700, color: mode.primary }}>
            {clock.after ? '¡FELIZ 2027!' : storm ? 'TORMENTA ' : 'NOCHE 2026'}
          </Typography>
        </Stack>

        <Stack direction="row" spacing={0.7}>
          <Tooltip title={storm ? 'Apagar lluvia y rayos' : 'Activar lluvia y rayos'}>
            <IconButton
              size="small"
              onClick={() => setStorm((v) => !v)}
              sx={{ color: storm ? mode.primary : '#fff', bgcolor: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.16)' }}
            >
              <ThunderstormRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <Tooltip title="Cambiar cielo">
            <IconButton
              size="small"
              onClick={() => setModeIdx((i) => (i + 1) % MODES.length)}
              sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.16)' }}
            >
              <TuneRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <Tooltip title={sound ? 'Silenciar audio' : 'Activar audio (lluvia, truenos, copas y fuegos)'}>
            <IconButton
              size="small"
              onClick={toggleSound}
              sx={{ color: sound ? mode.primary : '#fff', bgcolor: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.16)' }}
            >
              {sound ? <VolumeUpRoundedIcon fontSize="small" /> : <VolumeOffRoundedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>

          <Tooltip title={copied ? 'Copiado' : 'Copiar link'}>
            <IconButton
              size="small"
              onClick={copyLink}
              sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.16)' }}
            >
              {copied ? <CheckRoundedIcon fontSize="small" /> : <ShareRoundedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      <Box sx={{ position: 'relative', zIndex: 1, textAlign: 'center', pointerEvents: 'none', my: 'auto' }}>
        <CurvedToastHeader
          text={curvedTitle}
          primary={mode.primary}
          secondary={mode.secondary}
          clinking={clinking}
          year2027={is2027}
        />

        <Typography
          sx={{
            fontSize: 'clamp(4rem, 17vw, 8.8rem)',
            fontWeight: 900,
            lineHeight: 0.9,
            letterSpacing: '-0.04em',
            background: `linear-gradient(135deg, #FFFFFF 0%, ${mode.primary} 55%, ${mode.secondary} 100%)`,
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            filter: `drop-shadow(0 0 ${shake ? 40 : 26}px ${mode.primary}77)`,
            transition: 'all 0.25s ease',
          }}
        >
          {is2027 ? '2027' : '2026'}
        </Typography>

        <Stack direction="row" justifyContent="center" alignItems="center" spacing={{ xs: 1.4, sm: 3 }} sx={{ mt: 1.8, fontVariantNumeric: 'tabular-nums' }}>
          {[
            ...(clock.after && clock.days > 0 ? [['D', String(clock.days)]] : []),
            ['H', clock.h],
            ['M', clock.m],
            ['S', clock.s],
          ].map(([u, v], i, arr) => (
            <Stack key={u} direction="row" alignItems="baseline" spacing={{ xs: 1.4, sm: 3 }}>
              <Box>
                <Typography sx={{ fontSize: 'clamp(1.9rem, 6.5vw, 3.5rem)', fontWeight: 800, lineHeight: 1 }}>{v}</Typography>
                <Typography sx={{ fontSize: '0.65rem', letterSpacing: '0.25em', color: mode.primary }}>{u}</Typography>
              </Box>
              {i < arr.length - 1 && <Typography sx={{ fontSize: '1.7rem', color: 'rgba(255,255,255,0.28)' }}>:</Typography>}
            </Stack>
          ))}
        </Stack>

        <Typography
          sx={{
            mt: 1.4,
            fontSize: '0.68rem',
            letterSpacing: '0.24em',
            textTransform: 'uppercase',
            color: clock.after ? mode.secondary : 'rgba(255,255,255,0.62)',
            fontWeight: clock.after ? 700 : 400,
          }}
        >
          {clock.after
            ? `Transcurrido en 2027 · ${clock.days}d ${clock.h}h ${clock.m}m`
            : is2027
            ? 'Brindis activo · Falta para 00:00'
            : 'Cuenta regresiva para las 00:00 · Toca o arrastra'}
        </Typography>
      </Box>

      <Stack data-hud="true" direction="row" spacing={1.2} sx={{ position: 'relative', zIndex: 2, width: '100%', maxWidth: 420, mx: 'auto' }}>
        <Box
          component="button"
          onClick={handleSalud}
          style={{
            flex: 1,
            border: 0,
            borderRadius: 999,
            padding: '13px 20px',
            cursor: 'pointer',
            fontWeight: 800,
            letterSpacing: '0.12em',
            fontSize: '0.84rem',
            color: '#05070E',
            background: `linear-gradient(90deg, ${mode.primary}, ${mode.secondary})`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          <BoltRoundedIcon fontSize="small" />
          {clock.after
            ? toasts === 0
              ? 'REPETIR SALVA'
              : `SALVA ×${toasts}`
            : toasts === 0
            ? 'SALUD'
            : `SALUD ×${toasts}`}
        </Box>

        <Box
          component="button"
          onClick={() => setOverdrive((v) => !v)}
          style={{
            border: `1px solid ${overdrive ? mode.primary : 'rgba(255,255,255,0.22)'}`,
            borderRadius: 999,
            padding: '13px 18px',
            cursor: 'pointer',
            fontWeight: 700,
            letterSpacing: '0.12em',
            fontSize: '0.8rem',
            color: overdrive ? mode.primary : '#FFFFFF',
            background: 'rgba(255,255,255,0.06)',
            backdropFilter: 'blur(12px)',
          }}
        >
          {overdrive ? 'FUEGOS ON' : 'FUEGOS'}
        </Box>
      </Stack>
    </Box>
  );
}