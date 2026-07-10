import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowRight, Bluetooth, Cpu, Radio,
  Timer, Gauge, ShieldCheck, Download,
} from 'lucide-react';
import SpineScene from './SpineScene';
import Reveal from './Reveal';
import GlassCard, { GlassEyebrow } from './GlassCard';
import SectionNav from './SectionNav';

const REGION_LABELS = {
  cervical: 'Cervical Spine · C1–C7',
  thoracic: 'Thoracic Spine · T1–T12',
  lumbar: 'Lumbar Spine · L1–L5',
  sacrum: 'Sacrum · Structural Base',
};

function useActiveMarker(selector, datasetKey) {
  const ref = useRef(null);
  const [active, setActive] = useState(null);

  useEffect(() => {
    const sections = Array.from(document.querySelectorAll(selector));
    if (!sections.length) return undefined;
    const ratios = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
        });
        let best = null;
        let bestRatio = 0;
        ratios.forEach((ratio, el) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = el;
          }
        });
        const value = best ? best.dataset[datasetKey] : null;
        ref.current = value;
        setActive(value);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [selector, datasetKey]);

  return [ref, active];
}

export default function Landing() {
  const progressRef = useRef(0);
  const [progress, setProgress] = useState(0);
  const lastUpdate = useRef(0);

  const [activeRegionRef, activeRegion] = useActiveMarker('[data-region]', 'region');
  const [, activeNav] = useActiveMarker('[data-nav]', 'nav');

  // Drive the 3D scene from raw scroll position every frame (no React re-render),
  // while throttling the on-screen progress bar state to keep renders cheap.
  useEffect(() => {
    let frame;
    const tick = (now) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progressRef.current = p;
      if (now - lastUpdate.current > 80) {
        lastUpdate.current = now;
        setProgress(p);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="relative bg-slate-950 text-slate-200 font-sans">
      {/* FIXED 3D BACKDROP */}
      <div className="fixed inset-0 z-0">
        <SpineScene progressRef={progressRef} activeRegionRef={activeRegionRef} />
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/70 via-slate-950/10 to-slate-950/80" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/60 via-transparent to-slate-950/60" />
      </div>

      {/* PROGRESS BAR */}
      <div className="fixed top-0 left-0 right-0 h-1 z-30 bg-slate-800/40">
        <div
          className="h-full bg-gradient-to-r from-blue-500 via-rose-400 to-blue-300"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      {/* NAV */}
      <div className="fixed top-6 left-0 right-0 z-30 px-6 md:px-10 flex justify-between items-center pointer-events-none">
        <div className="flex items-center gap-2 text-sm font-bold tracking-widest uppercase text-slate-200 pointer-events-auto">
          <Activity size={16} className="text-blue-400" /> Spine
        </div>
        <div className="flex items-center gap-4 pointer-events-auto">
          <span className="hidden sm:inline text-slate-600">—</span>
          <Link
            to="/dashboard"
            className="px-5 py-2 rounded-full text-xs md:text-sm font-bold border border-white/15 text-slate-200 hover:text-white hover:border-white/40 backdrop-blur-md transition-colors flex items-center gap-2"
          >
            Dashboard <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {/* SIDE SECTION NAV */}
      <SectionNav active={activeNav} />

      {/* ACTIVE REGION BADGE */}
      {activeRegion && (
        <div className="fixed bottom-6 right-6 z-30 px-4 py-2 rounded-full bg-slate-950/60 border border-white/10 backdrop-blur-md text-xs font-bold text-slate-300 shadow-lg transition-opacity">
          {REGION_LABELS[activeRegion]}
        </div>
      )}

      {/* CONTENT */}
      <div className="relative z-10">
        {/* HERO */}
        <section id="hero" className="min-h-screen flex flex-col items-center justify-center text-center px-6">
          <Reveal>
            <p className="text-blue-400 font-bold tracking-[0.3em] uppercase text-xs mb-4">
              Interdisciplinary Departmental Project
            </p>
            <h1 className="text-4xl md:text-7xl font-black text-white leading-tight max-w-4xl">
              Your Spine Is Listening.
              <br />
              <span className="bg-gradient-to-r from-blue-400 via-rose-300 to-blue-200 bg-clip-text text-transparent">
                Now, So Are We.
              </span>
            </h1>
            <p className="text-slate-400 mt-6 max-w-xl mx-auto text-lg">
              A dual-node wearable IMU system that watches your cervical and thoracic spine in
              real time — fusing TinyML with hard clinical thresholds to catch bad posture before
              it becomes damage.
            </p>
          </Reveal>
          <Reveal delay={300} className="mt-16 flex flex-col items-center gap-2 text-slate-500">
            <span className="text-xs uppercase tracking-widest font-bold">Scroll to follow the spine</span>
            <ArrowDown className="animate-bounce" size={18} />
          </Reveal>
        </section>

        {/* THE PROBLEM */}
        <section id="intro" data-nav="intro" className="min-h-screen flex items-center px-6 md:px-16 lg:px-40">
          <Reveal>
            <GlassCard accent="slate" tilt="left">
              <GlassEyebrow accent="slate">01 · The Problem</GlassEyebrow>
              <h2 className="text-2xl md:text-4xl font-black text-white mb-4">
                The Slouch You Don't Feel Yet
              </h2>
              <p className="text-slate-400 leading-relaxed">
                Musculoskeletal strain from prolonged bad posture builds silently — by the time it
                hurts, the damage is already cumulative. Self-monitoring posture without
                instrumentation is essentially guesswork. This project bridges Deep Learning
                (probabilistic pattern recognition) with deterministic biomechanical rules to make
                posture measurable, in real time, on hardware small enough to wear all day.
              </p>
            </GlassCard>
          </Reveal>
        </section>

        {/* CERVICAL */}
        <section
          id="cervical"
          data-region="cervical"
          data-nav="cervical"
          className="min-h-screen flex items-center justify-end px-6 md:px-16 lg:px-40"
        >
          <Reveal>
            <GlassCard accent="blue" tilt="right">
              <GlassEyebrow accent="blue"><Bluetooth size={14} /> 02 · Cervical Node</GlassEyebrow>
              <h2 className="text-2xl md:text-4xl font-black text-white mb-4">
                Listening at C7
              </h2>
              <p className="text-slate-400 leading-relaxed">
                <span className="text-blue-300 font-semibold">XIAO-NECK</span> — a Seeed XIAO BLE
                (nRF52840) with an LSM6DS3 6-axis IMU — sits at the base of the neck. Raw
                accelerometer G-forces are converted to exact pitch and roll using{' '}
                <code className="text-blue-300">atan2</code> trigonometry and streamed live over BLE.
              </p>
              <div className="mt-5 pt-5 border-t border-white/10 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-slate-500 text-xs uppercase font-bold">Forward Pitch Limit</p>
                  <p className="text-blue-300 font-black text-xl">15–20°</p>
                </div>
                <div>
                  <p className="text-slate-500 text-xs uppercase font-bold">Lateral Roll Limit</p>
                  <p className="text-blue-300 font-black text-xl">10°</p>
                </div>
              </div>
            </GlassCard>
          </Reveal>
        </section>

        {/* THORACIC */}
        <section
          id="thoracic"
          data-region="thoracic"
          data-nav="thoracic"
          className="min-h-screen flex items-center px-6 md:px-16 lg:px-40"
        >
          <Reveal>
            <GlassCard accent="indigo" tilt="left">
              <GlassEyebrow accent="indigo"><Radio size={14} /> 03 · Thoracic Node</GlassEyebrow>
              <h2 className="text-2xl md:text-4xl font-black text-white mb-4">
                T12 — The Load-Bearing Curve
              </h2>
              <p className="text-slate-400 leading-relaxed">
                <span className="text-indigo-300 font-semibold">XIAO-BACK</span> tracks the thoracic
                spine, where the natural kyphotic curve exaggerates the moment you slouch at a desk.
                A 1D-CNN trained on a 2-second sliding window of acceleration data (~50Hz) classifies{' '}
                <span className="text-indigo-300">Sitting</span>,{' '}
                <span className="text-indigo-300">Slouching</span>, and{' '}
                <span className="text-indigo-300">Standing</span> — trained on 152,435 augmented
                samples across 227 synthetic anthropometric profiles.
              </p>
              <div className="mt-5 pt-5 border-t border-white/10">
                <p className="text-slate-500 text-xs uppercase font-bold">Forward Pitch Limit</p>
                <p className="text-indigo-300 font-black text-xl">30–40°</p>
              </div>
            </GlassCard>
          </Reveal>
        </section>

        {/* LUMBAR */}
        <section
          id="lumbar"
          data-region="lumbar"
          data-nav="lumbar"
          className="min-h-screen flex items-center justify-end px-6 md:px-16 lg:px-40"
        >
          <Reveal>
            <GlassCard accent="emerald" tilt="right">
              <GlassEyebrow accent="emerald"><Timer size={14} /> 04 · Lumbar Spine</GlassEyebrow>
              <h2 className="text-2xl md:text-4xl font-black text-white mb-4">
                Where the Strain Travels
              </h2>
              <p className="text-slate-400 leading-relaxed">
                There's no sensor bolted to the lumbar spine directly — but sustained thoracic tilt
                and lateral roll transmit load straight down into the lumbar discs. That's why
                lateral stability is scored across both nodes, and why the system watches for{' '}
                <span className="text-emerald-300 font-semibold">static posture fatigue</span>:
                if angular variance stays under 3° for too long, it's a signal to stand up and
                restore spinal disc hydration before lumbar strain sets in.
              </p>
              <div className="mt-5 pt-5 border-t border-white/10">
                <p className="text-slate-500 text-xs uppercase font-bold">Fatigue Alert Trigger</p>
                <p className="text-emerald-300 font-black text-xl">&lt;3° variance, sustained</p>
              </div>
            </GlassCard>
          </Reveal>
        </section>

        {/* SACRUM / TinyML + Deterministic rules */}
        <section
          id="foundation"
          data-region="sacrum"
          data-nav="foundation"
          className="min-h-screen flex items-center px-6 md:px-16 lg:px-40"
        >
          <Reveal>
            <GlassCard accent="pink" tilt="left">
              <GlassEyebrow accent="pink"><Cpu size={14} /> 05 · The Foundation</GlassEyebrow>
              <h2 className="text-2xl md:text-4xl font-black text-white mb-4">
                Deterministic Rules Meet Deep Learning
              </h2>
              <p className="text-slate-400 leading-relaxed">
                The 1D-CNN runs entirely on-device — compiled with the Edge Impulse EON compiler
                onto a Cortex-M4 chip in under 256KB of RAM, with zero cloud dependency. Its
                probabilistic read on your movement is then checked against strict, deterministic
                clinical thresholds — the two combine into a single weighted{' '}
                <span className="text-pink-300 font-semibold">Overall Spine Score</span>.
              </p>
            </GlassCard>
          </Reveal>
        </section>

        {/* CTA */}
        <section id="cta" data-nav="cta" className="min-h-screen flex flex-col items-center justify-center text-center px-6">
          <Reveal className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-3">06 · See It Live</p>
            <h2 className="text-3xl md:text-5xl font-black text-white mb-6">
              Everything Above, Running Live
            </h2>
            <p className="text-slate-400 text-lg mb-10">
              Connect both BLE nodes, watch cervical and thoracic angles stream in real time, get
              slouch and fatigue alarms the instant they trigger, and export clinical CSV reports.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10 text-left">
              <FeaturePill icon={<Bluetooth size={16} />} label="Live BLE Telemetry" />
              <FeaturePill icon={<Gauge size={16} />} label="Overall Spine Score" />
              <FeaturePill icon={<ShieldCheck size={16} />} label="Strain & Fatigue Alerts" />
              <FeaturePill icon={<Download size={16} />} label="Clinical CSV Export" />
            </div>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-full font-bold text-white border border-white/20 hover:border-white/50 bg-white/5 hover:bg-white/10 backdrop-blur-md shadow-lg shadow-black/40 transition-colors text-lg"
            >
              Enter Live Dashboard <ArrowRight size={20} />
            </Link>
          </Reveal>
        </section>
      </div>
    </div>
  );
}

function FeaturePill({ icon, label }) {
  return (
    <div className="flex items-center gap-2 bg-slate-950/50 border border-white/10 rounded-xl px-3 py-3 text-sm font-medium text-slate-300 backdrop-blur-md">
      <span className="text-blue-400">{icon}</span> {label}
    </div>
  );
}
