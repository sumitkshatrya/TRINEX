import React, { useEffect, useRef } from 'react';
import { OrbState } from '@deskpilot/shared-types';

interface AiOrbProps {
  state: OrbState;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  onClick?: () => void;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: string;
  twinkleSpeed: number;
  twinklePhase: number;
  vx: number;
  vy: number;
}

export const AiOrb: React.FC<AiOrbProps> = ({ state, size = 'lg', onClick }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const dimensions = {
    sm: { px: 72, label: false },
    md: { px: 160, label: true },
    lg: { px: 260, label: true },
    xl: { px: 340, label: true }
  }[size] || { px: 260, label: true };

  // State-specific visual themes
  const getStateColors = (s: OrbState) => {
    switch (s) {
      case 'listening':
        return {
          outerGlow: 'rgba(0, 245, 212, 0.65)',
          rimBorder: 'rgba(0, 255, 235, 0.95)',
          primaryRibbon: ['#00f5d4', '#06b6d4', '#3b82f6'],
          secondaryRibbon: ['#a855f7', '#ec4899', '#f43f5e'],
          coreHaze: 'rgba(6, 182, 212, 0.35)',
          pulseRate: 0.05,
          spinSpeed: 0.025,
          label: 'Listening to your voice...',
          badgeBg: 'bg-cyan-950/80 text-cyan-300 border-cyan-500/40'
        };
      case 'transcribing':
        return {
          outerGlow: 'rgba(56, 189, 248, 0.6)',
          rimBorder: 'rgba(56, 189, 248, 0.95)',
          primaryRibbon: ['#38bdf8', '#818cf8', '#c084fc'],
          secondaryRibbon: ['#ec4899', '#8b5cf6', '#06b6d4'],
          coreHaze: 'rgba(129, 140, 248, 0.35)',
          pulseRate: 0.04,
          spinSpeed: 0.03,
          label: 'Transcribing Speech...',
          badgeBg: 'bg-blue-950/80 text-blue-300 border-blue-500/40'
        };
      case 'understanding':
        return {
          outerGlow: 'rgba(168, 85, 247, 0.65)',
          rimBorder: 'rgba(192, 132, 252, 0.95)',
          primaryRibbon: ['#c084fc', '#d946ef', '#00f5d4'],
          secondaryRibbon: ['#7c3aed', '#ec4899', '#06b6d4'],
          coreHaze: 'rgba(217, 70, 239, 0.4)',
          pulseRate: 0.045,
          spinSpeed: 0.03,
          label: 'Understanding Intent...',
          badgeBg: 'bg-purple-950/80 text-purple-300 border-purple-500/40'
        };
      case 'planning':
        return {
          outerGlow: 'rgba(245, 158, 11, 0.55)',
          rimBorder: 'rgba(251, 191, 36, 0.95)',
          primaryRibbon: ['#fbbf24', '#f59e0b', '#00f5d4'],
          secondaryRibbon: ['#c084fc', '#8b5cf6', '#ec4899'],
          coreHaze: 'rgba(245, 158, 11, 0.35)',
          pulseRate: 0.035,
          spinSpeed: 0.02,
          label: 'Planning Multi-step Mission...',
          badgeBg: 'bg-amber-950/80 text-amber-300 border-amber-500/40'
        };
      case 'awaiting_approval':
        return {
          outerGlow: 'rgba(244, 63, 94, 0.7)',
          rimBorder: 'rgba(251, 113, 133, 0.95)',
          primaryRibbon: ['#fb7185', '#f43f5e', '#fbbf24'],
          secondaryRibbon: ['#f59e0b', '#ec4899', '#a855f7'],
          coreHaze: 'rgba(244, 63, 94, 0.4)',
          pulseRate: 0.06,
          spinSpeed: 0.015,
          label: 'Awaiting Your Approval',
          badgeBg: 'bg-rose-950/80 text-rose-300 border-rose-500/40'
        };
      case 'executing':
        return {
          outerGlow: 'rgba(0, 245, 212, 0.7)',
          rimBorder: 'rgba(0, 255, 235, 0.95)',
          primaryRibbon: ['#00f5d4', '#3b82f6', '#ec4899'],
          secondaryRibbon: ['#8b5cf6', '#00f5d4', '#f43f5e'],
          coreHaze: 'rgba(0, 245, 212, 0.4)',
          pulseRate: 0.05,
          spinSpeed: 0.045,
          label: 'Executing Steps...',
          badgeBg: 'bg-cyan-950/80 text-cyan-300 border-cyan-500/40'
        };
      case 'verifying':
        return {
          outerGlow: 'rgba(16, 185, 129, 0.65)',
          rimBorder: 'rgba(52, 211, 153, 0.95)',
          primaryRibbon: ['#34d399', '#059669', '#00f5d4'],
          secondaryRibbon: ['#06b6d4', '#10b981', '#a855f7'],
          coreHaze: 'rgba(16, 185, 129, 0.35)',
          pulseRate: 0.035,
          spinSpeed: 0.025,
          label: 'Verifying Outcomes...',
          badgeBg: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
        };
      case 'completed':
        return {
          outerGlow: 'rgba(16, 185, 129, 0.5)',
          rimBorder: 'rgba(52, 211, 153, 0.95)',
          primaryRibbon: ['#34d399', '#00f5d4', '#3b82f6'],
          secondaryRibbon: ['#a855f7', '#ec4899', '#10b981'],
          coreHaze: 'rgba(16, 185, 129, 0.25)',
          pulseRate: 0.02,
          spinSpeed: 0.01,
          label: 'Mission Completed',
          badgeBg: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
        };
      case 'failed':
        return {
          outerGlow: 'rgba(239, 68, 68, 0.65)',
          rimBorder: 'rgba(248, 113, 113, 0.95)',
          primaryRibbon: ['#ef4444', '#b91c1c', '#f59e0b'],
          secondaryRibbon: ['#991b1b', '#f43f5e', '#7f1d1d'],
          coreHaze: 'rgba(239, 68, 68, 0.35)',
          pulseRate: 0.02,
          spinSpeed: 0.005,
          label: 'Mission Failed',
          badgeBg: 'bg-rose-950/80 text-rose-300 border-rose-500/40'
        };
      case 'offline':
        return {
          outerGlow: 'rgba(100, 116, 139, 0.25)',
          rimBorder: 'rgba(148, 163, 184, 0.5)',
          primaryRibbon: ['#475569', '#334155', '#1e293b'],
          secondaryRibbon: ['#334155', '#475569', '#0f172a'],
          coreHaze: 'rgba(51, 65, 85, 0.15)',
          pulseRate: 0.01,
          spinSpeed: 0.003,
          label: 'Agent Offline',
          badgeBg: 'bg-slate-900/80 text-slate-400 border-slate-700/40'
        };
      case 'idle':
      default:
        // Exact signature palette from user reference image:
        // Electric Cyan outer glass sphere, Violet-Magenta 3D orbital ribbons, and Pink/Lilac sparkle core
        return {
          outerGlow: 'rgba(0, 245, 212, 0.5)',
          rimBorder: 'rgba(0, 255, 235, 0.95)',
          primaryRibbon: ['#00f5d4', '#06b6d4', '#8b5cf6'],
          secondaryRibbon: ['#c084fc', '#d946ef', '#7e22ce'],
          coreHaze: 'rgba(217, 70, 239, 0.35)',
          pulseRate: 0.025,
          spinSpeed: 0.015,
          label: 'TRINEX AI — Online & Ready',
          badgeBg: 'bg-violet-950/80 text-violet-300 border-violet-500/40'
        };
    }
  };

  const theme = getStateColors(state);

  // Initialize and animate canvas (only re-initialize when state or size changes, never on parent audioLevel ticks)
  useEffect(() => {
    const activeTheme = getStateColors(state);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = dimensions.px;
    const height = dimensions.px;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const centerX = width / 2;
    const centerY = height / 2;
    const radius = width * 0.45;

    // Generate inner stardust particles (shimmering pink/purple embers in core void)
    const particleColors = ['#f472b6', '#e879f9', '#d8b4fe', '#ffffff', '#38bdf8', '#fbcfe8'];
    const particleCount = 55;
    const particles: Particle[] = [];

    for (let i = 0; i < particleCount; i++) {
      // Concentrate particles in core region (0.1 to 0.45 radius)
      const dist = (Math.pow(Math.random(), 0.75) * radius * 0.42);
      const angle = Math.random() * Math.PI * 2;
      particles.push({
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        z: (Math.random() - 0.5) * radius * 0.4,
        radius: Math.random() * 1.8 + 0.6,
        color: particleColors[Math.floor(Math.random() * particleColors.length)],
        twinkleSpeed: Math.random() * 0.04 + 0.02,
        twinklePhase: Math.random() * Math.PI * 2,
        vx: (Math.random() - 0.5) * 0.15,
        vy: (Math.random() - 0.5) * 0.15
      });
    }

    let anglePrimary = 0;
    let angleSecondary = Math.PI * 0.65;
    let pulseTime = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      pulseTime += activeTheme.pulseRate;
      anglePrimary += activeTheme.spinSpeed;
      angleSecondary += activeTheme.spinSpeed * 0.85;

      const breathingScale = 1.0 + Math.sin(pulseTime) * 0.02;
      const effectiveRadius = radius * breathingScale;

      // 1. Deep Space Black Core with Subdued Cosmic Radial Gradient
      const coreGrad = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, effectiveRadius);
      coreGrad.addColorStop(0, '#04020a');
      coreGrad.addColorStop(0.5, '#050410');
      coreGrad.addColorStop(0.85, '#01050e');
      coreGrad.addColorStop(1, '#000000');

      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, effectiveRadius, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = coreGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Central Magenta / Violet Core Energy Nebula Glow
      const nebulaGrad = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, effectiveRadius * 0.55);
      nebulaGrad.addColorStop(0, activeTheme.coreHaze);
      nebulaGrad.addColorStop(0.4, 'rgba(147, 51, 234, 0.18)');
      nebulaGrad.addColorStop(1, 'transparent');
      ctx.fillStyle = nebulaGrad;
      ctx.fillRect(0, 0, width, height);

      // 3. Swirling 3D Glass Orbital Ribbons (Curving Refractive Bands)
      // Ribbon A: Sweeping Magenta / Violet Ring
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(angleSecondary * 0.7 + 0.4);

      ctx.beginPath();
      ctx.ellipse(0, 0, effectiveRadius * 0.78, effectiveRadius * 0.38, 0.35, 0, Math.PI * 2);
      ctx.lineWidth = width * 0.07;
      const ribbonAGrad = ctx.createLinearGradient(-effectiveRadius, -effectiveRadius * 0.4, effectiveRadius, effectiveRadius * 0.4);
      ribbonAGrad.addColorStop(0, 'rgba(192, 132, 252, 0.85)');
      ribbonAGrad.addColorStop(0.5, 'rgba(217, 70, 239, 0.7)');
      ribbonAGrad.addColorStop(0.85, 'rgba(126, 34, 206, 0.3)');
      ribbonAGrad.addColorStop(1, 'transparent');
      ctx.strokeStyle = ribbonAGrad;
      ctx.shadowColor = '#d946ef';
      ctx.shadowBlur = 15;
      ctx.stroke();
      ctx.restore();

      // Ribbon B: Outer Top-Right Glowing Cyan / Turquoise Curved Arc
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(anglePrimary);

      ctx.beginPath();
      ctx.ellipse(0, 0, effectiveRadius * 0.84, effectiveRadius * 0.48, -0.4, 0, Math.PI * 2);
      ctx.lineWidth = width * 0.055;
      const ribbonBGrad = ctx.createLinearGradient(-effectiveRadius * 0.5, -effectiveRadius, effectiveRadius * 0.5, effectiveRadius);
      ribbonBGrad.addColorStop(0, 'rgba(0, 245, 212, 0.9)');
      ribbonBGrad.addColorStop(0.35, 'rgba(6, 182, 212, 0.8)');
      ribbonBGrad.addColorStop(0.7, 'rgba(59, 130, 246, 0.4)');
      ribbonBGrad.addColorStop(1, 'transparent');
      ctx.strokeStyle = ribbonBGrad;
      ctx.shadowColor = '#00f5d4';
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.restore();

      // Ribbon C: Sharp Translucent Internal Glass Refraction Slice
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(-anglePrimary * 0.5);
      ctx.beginPath();
      ctx.ellipse(0, 0, effectiveRadius * 0.7, effectiveRadius * 0.28, 0.8, 0, Math.PI * 2);
      ctx.lineWidth = width * 0.025;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.stroke();
      ctx.restore();

      // 4. Floating & Twinkling Sparkle Stardust Particle Core
      particles.forEach((p) => {
        p.twinklePhase += p.twinkleSpeed;
        p.x += p.vx;
        p.y += p.vy;

        // Boundary bounce inside core
        const maxDist = effectiveRadius * 0.46;
        const curDist = Math.hypot(p.x, p.y);
        if (curDist > maxDist) {
          p.vx *= -1;
          p.vy *= -1;
        }

        const alpha = Math.max(0.15, Math.min(1.0, 0.5 + Math.sin(p.twinklePhase) * 0.45));

        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX + p.x, centerY + p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = p.radius * 4;
        ctx.fill();
        ctx.restore();
      });

      // 5. Spherical Glass Curvature Inner Shadow & Rim Lighting
      const innerVignette = ctx.createRadialGradient(
        centerX,
        centerY,
        effectiveRadius * 0.65,
        centerX,
        centerY,
        effectiveRadius
      );
      innerVignette.addColorStop(0, 'transparent');
      innerVignette.addColorStop(0.85, 'rgba(0, 245, 212, 0.15)');
      innerVignette.addColorStop(1, 'rgba(0, 255, 240, 0.45)');
      ctx.fillStyle = innerVignette;
      ctx.beginPath();
      ctx.arc(centerX, centerY, effectiveRadius, 0, Math.PI * 2);
      ctx.fill();

      // 6. Top Specular Glass Crescent Reflection (Apple / Siri High-End Glass)
      const topSpecGrad = ctx.createLinearGradient(centerX, centerY - effectiveRadius, centerX, centerY);
      topSpecGrad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
      topSpecGrad.addColorStop(0.18, 'rgba(0, 245, 212, 0.45)');
      topSpecGrad.addColorStop(0.5, 'transparent');

      ctx.beginPath();
      ctx.ellipse(centerX, centerY - effectiveRadius * 0.48, effectiveRadius * 0.55, effectiveRadius * 0.22, 0, 0, Math.PI * 2);
      ctx.fillStyle = topSpecGrad;
      ctx.fill();

      ctx.restore(); // End sphere clipping

      // 7. Outer Glass Rim Stroke & Intense Cyan Neon Aura
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, effectiveRadius, 0, Math.PI * 2);
      ctx.lineWidth = width * 0.016;
      ctx.strokeStyle = activeTheme.rimBorder;
      ctx.shadowColor = '#00f5d4';
      ctx.shadowBlur = width * 0.07;
      ctx.stroke();

      // Secondary fine crisp outer line
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.stroke();
      ctx.restore();

      animFrameRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [state, dimensions.px]);

  return (
    <div
      className="flex flex-col items-center justify-center cursor-pointer select-none group max-w-full"
      onClick={onClick}
    >
      <div
        className="relative flex items-center justify-center max-w-full"
        style={{ width: dimensions.px, maxWidth: '100%', aspectRatio: '1 / 1' }}
      >
        {/* Soft Outer Neon Atmospheric Glow Halo */}
        <div
          className="absolute inset-0 rounded-full blur-3xl transition-all duration-700 pointer-events-none group-hover:scale-110"
          style={{
            background: theme.outerGlow,
            transform: 'scale(0.95)'
          }}
        />

        {/* Dynamic HTML5 Canvas rendering 3D glass orb, ribbons, and star particles */}
        <canvas
          ref={canvasRef}
          style={{
            width: dimensions.px,
            maxWidth: '100%',
            height: 'auto',
            filter: 'drop-shadow(0 0 20px rgba(0, 245, 212, 0.4))'
          }}
          className="relative z-10 transition-transform duration-500 group-hover:scale-105 aspect-square"
        />
      </div>

      {/* State Label Pill with Pulsing Glow Indicator */}
      {dimensions.label && (
        <div className={`mt-5 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border text-xs font-mono tracking-wide backdrop-blur-xl shadow-lg transition-all duration-300 ${theme.badgeBg}`}>
          <span
            className="w-2 h-2 rounded-full animate-ping"
            style={{ backgroundColor: theme.primaryRibbon[0] }}
          />
          <span className="font-semibold">{theme.label}</span>
        </div>
      )}
    </div>
  );
};
