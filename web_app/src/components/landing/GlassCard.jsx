import React from 'react';

const ACCENTS = {
  slate: { ring: 'border-white/10', glow: 'from-slate-400/20', text: 'text-slate-400' },
  blue: { ring: 'border-blue-400/20', glow: 'from-blue-500/30', text: 'text-blue-300' },
  indigo: { ring: 'border-indigo-400/20', glow: 'from-indigo-500/30', text: 'text-indigo-300' },
  emerald: { ring: 'border-emerald-400/20', glow: 'from-emerald-500/30', text: 'text-emerald-300' },
  pink: { ring: 'border-pink-400/20', glow: 'from-pink-500/30', text: 'text-pink-300' },
};

// A tilted, layered glass panel: a soft blurred color bloom peeking out behind
// a frosted foreground card, echoing a floating-glass / bento-tilt aesthetic.
export default function GlassCard({ accent = 'slate', tilt = 'left', className = '', children }) {
  const a = ACCENTS[accent] || ACCENTS.slate;
  const tiltDeg = tilt === 'left' ? '-rotate-1' : 'rotate-1';
  const skewStyle =
    tilt === 'left'
      ? { transform: 'perspective(1400px) rotateY(4deg) rotateX(1.5deg)' }
      : { transform: 'perspective(1400px) rotateY(-4deg) rotateX(1.5deg)' };

  return (
    <div className={`relative max-w-lg ${className}`}>
      <div
        className={`absolute -top-5 ${tilt === 'left' ? '-left-5' : '-right-5'} w-full h-full rounded-[2rem] bg-gradient-to-br ${a.glow} to-transparent blur-2xl opacity-70 -z-10 ${tiltDeg}`}
      />
      <div
        className={`relative rounded-[2rem] border ${a.ring} bg-slate-950/40 backdrop-blur-2xl shadow-2xl shadow-black/40 overflow-hidden`}
        style={skewStyle}
      >
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
        <div className="relative p-8 md:p-10">{children}</div>
      </div>
    </div>
  );
}

export function GlassEyebrow({ accent = 'slate', children }) {
  const a = ACCENTS[accent] || ACCENTS.slate;
  return (
    <p className={`text-xs font-bold uppercase tracking-widest ${a.text} mb-3 flex items-center gap-2`}>
      {children}
    </p>
  );
}
