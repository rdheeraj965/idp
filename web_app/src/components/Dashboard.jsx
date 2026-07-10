import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import { Activity, Bluetooth, Target, Volume2, ShieldAlert, AlignCenterVertical, Clock, HeartPulse, Download, Battery, BatteryWarning, Timer, ArrowLeft } from 'lucide-react';

const LABELS = ["Sitting", "Slouching", "Standing"];

// Audio Synthesizer for the Alarm
const playAlarm = () => {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.type = 'square';
  osc.frequency.setValueAtTime(880, ctx.currentTime);
  osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.2);
  gain.gain.setValueAtTime(0.1, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
  osc.start();
  osc.stop(ctx.currentTime + 0.5);
};

export default function Dashboard() {
  const [neckData, setNeckData] = useState({ state: null, pitch: 0, roll: 0, offsetPitch: 0, offsetRoll: 0, battery: null });
  const [backData, setBackData] = useState({ state: null, pitch: 0, roll: 0, offsetPitch: 0, offsetRoll: 0, battery: null });

  const [scores, setScores] = useState({ overall: 100, cervical: 100, thoracic: 100, lateral: 100, ai: 100 });
  const [timeFilter, setTimeFilter] = useState('10m');
  const [slouchSeconds, setSlouchSeconds] = useState(0);

  // Feature 3: Static Posture (Fatigue) Tracking
  const [staticSeconds, setStaticSeconds] = useState(0);
  const prevAngles = useRef({ neck: 0, back: 0 });

  const [testMode, setTestMode] = useState(false);
  const alarmThreshold = testMode ? 5 : 300;
  const fatigueThreshold = testMode ? 15 : 2700; // 15 secs in test mode, 45 mins in prod

  const [history, setHistory] = useState(() => {
    const data = [];
    const now = new Date();
    for (let i = 60 * 12; i >= 0; i--) {
      const time = new Date(now.getTime() - i * 5000);
      data.push({
        time: time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        timestamp: time.getTime(),
        neckAngle: Math.max(0, 8 + Math.sin(i / 15) * 10 + (Math.random() * 4 - 2)),
        backAngle: Math.max(0, 18 + Math.cos(i / 20) * 15 + (Math.random() * 6 - 3))
      });
    }
    return data;
  });

  // BLE Connection (Updated with Feature 5: Battery Service)
  const connectNode = async (deviceName, setData) => {
    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: deviceName }],
        optionalServices: [0x181A, 0x180F] // Posture UUID + Standard Battery UUID
      });
      const server = await device.gatt.connect();

      // 1. Connect Posture Service
      const service = await server.getPrimaryService(0x181A);
      const characteristic = await service.getCharacteristic(0x2A56);
      await characteristic.startNotifications();
      characteristic.addEventListener('characteristicvaluechanged', (event) => {
        const view = new DataView(event.target.value.buffer);
        setData(prev => ({
          ...prev,
          state: LABELS[view.getUint8(0)] || "Unknown",
          pitch: view.getInt8(1),
          roll: view.getInt8(2)
        }));
      });

      // 2. Connect Battery Service
      try {
        const batService = await server.getPrimaryService(0x180F);
        const batChar = await batService.getCharacteristic(0x2A19);
        const batVal = await batChar.readValue();
        setData(prev => ({ ...prev, battery: batVal.getUint8(0) }));

        await batChar.startNotifications();
        batChar.addEventListener('characteristicvaluechanged', (e) => {
          setData(prev => ({ ...prev, battery: e.target.value.getUint8(0) }));
        });
      } catch (e) {
        console.log(`Battery service not found on ${deviceName}`);
      }

    } catch (error) {
      console.error(error);
      alert(`Failed to connect to ${deviceName}`);
    }
  };

  const calibrate = (setData) => {
    setData(prev => ({ ...prev, offsetPitch: prev.pitch, offsetRoll: prev.roll }));
  };

  // Feature 4: Clinical Report Export
  const exportCSV = () => {
    const headers = "Time,Timestamp,Neck_Pitch,Back_Pitch\n";
    const rows = history.map(row => `${row.time},${row.timestamp},${Math.round(row.neckAngle)},${Math.round(row.backAngle)}`).join("\n");
    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Clinical_Posture_Report_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const evaluatePosture = () => {
    if (!neckData.state && !backData.state) return { status: 'OFFLINE', issues: [] };

    const issues = [];
    const neckP = Math.abs(neckData.pitch - neckData.offsetPitch);
    const neckR = Math.abs(neckData.roll - neckData.offsetRoll);
    const backP = Math.abs(backData.pitch - backData.offsetPitch);
    const backR = Math.abs(backData.roll - backData.offsetRoll);

    if (neckData.state && neckP > 15) issues.push(`Cervical Pitch (${Math.round(neckP)}°)`);
    if (backData.state && backP > 30) issues.push(`Thoracic Pitch (${Math.round(backP)}°)`);
    if (neckData.state && neckR > 10) issues.push(`Cervical Lateral Roll (${Math.round(neckR)}°)`);
    if (backData.state && backR > 10) issues.push(`Thoracic Lateral Roll (${Math.round(backR)}°)`);

    let cScore = 100, tScore = 100, lScore = 100, aScore = 100;
    if (neckData.state) cScore = Math.max(0, 100 - (Math.max(0, neckP - 10) * 4));
    if (backData.state) tScore = Math.max(0, 100 - (Math.max(0, backP - 20) * 3));
    if (neckData.state || backData.state) {
        const maxRoll = Math.max(neckData.state ? neckR : 0, backData.state ? backR : 0);
        lScore = Math.max(0, 100 - (Math.max(0, maxRoll - 5) * 8));

        let slouchedNodes = (neckData.state === 'Slouching' ? 1 : 0) + (backData.state === 'Slouching' ? 1 : 0);
        if (slouchedNodes === 2) aScore = 0;
        else if (slouchedNodes === 1) aScore = 50;
        else if (neckData.state === 'Sitting' || backData.state === 'Sitting') aScore = 85;
        else aScore = 100;
    }

    const overall = Math.round((cScore * 0.3) + (tScore * 0.3) + (lScore * 0.2) + (aScore * 0.2));
    const status = issues.length > 0 ? 'SLOUCHING' : 'OPTIMAL';

    return { status, issues, cScore: Math.round(cScore), tScore: Math.round(tScore), lScore: Math.round(lScore), aScore: Math.round(aScore), overall, neckP, backP };
  };

  useEffect(() => {
    const interval = setInterval(() => {
      if (!neckData.state && !backData.state) return;
      const evalResult = evaluatePosture();

      setScores({
        overall: evalResult.overall, cervical: evalResult.cScore,
        thoracic: evalResult.tScore, lateral: evalResult.lScore, ai: evalResult.aScore
      });

      // Check Fatigue (Movement Variance < 3 degrees)
      const neckDiff = Math.abs(evalResult.neckP - prevAngles.current.neck);
      const backDiff = Math.abs(evalResult.backP - prevAngles.current.back);
      if (neckDiff < 3 && backDiff < 3) {
        setStaticSeconds(prev => prev + 1);
      } else {
        setStaticSeconds(0);
      }
      prevAngles.current = { neck: evalResult.neckP, back: evalResult.backP };

      setSlouchSeconds(prev => {
        const newTime = evalResult.status === 'SLOUCHING' ? prev + 1 : 0;
        if (newTime === alarmThreshold || (newTime > alarmThreshold && newTime % 5 === 0)) playAlarm();
        return newTime;
      });

      const now = new Date();
      setHistory(prev => [...prev, {
        time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        timestamp: now.getTime(),
        neckAngle: evalResult.neckP, backAngle: evalResult.backP
      }].slice(-3600));

    }, 1000);
    return () => clearInterval(interval);
  }, [neckData, backData, alarmThreshold]);

  const filteredHistory = useMemo(() => {
    const now = new Date().getTime();
    const cutoff = { '10m': now - 10 * 60 * 1000, '30m': now - 30 * 60 * 1000, '60m': now - 60 * 60 * 1000 }[timeFilter];
    return history.filter(d => d.timestamp >= cutoff);
  }, [history, timeFilter]);

  const evalResult = evaluatePosture();
  const isFatigued = staticSeconds > fatigueThreshold;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 p-4 md:p-8 font-sans selection:bg-blue-500/30">
      <div className="max-w-6xl mx-auto space-y-6">

        {/* HEADER */}
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-xl">
          <div>
            <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-slate-500 hover:text-blue-400 transition-colors mb-2">
              <ArrowLeft size={14} /> Back to Story
            </Link>
            <h1 className="text-3xl font-black text-white flex items-center gap-3">
              <Activity className="text-blue-500" /> Biomechanical Analysis
            </h1>
            <p className="text-slate-400 mt-1">Multi-Node Spinal Tracking System</p>
          </div>

          <div className="flex flex-wrap gap-3 items-center justify-center">
            <button onClick={exportCSV} className="px-4 py-2 rounded-lg text-sm font-bold bg-slate-800 border border-slate-700 text-blue-400 hover:bg-slate-700 transition-colors flex items-center">
              <Download size={16} className="mr-2" /> Export CSV
            </button>
            <button onClick={() => setTestMode(!testMode)} className={`px-4 py-2 rounded-lg text-sm font-bold border transition-colors flex items-center ${testMode ? 'bg-orange-950/50 border-orange-500 text-orange-400' : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'}`}>
              <Volume2 size={16} className="mr-2" /> {testMode ? "Test Mode" : "Prod Mode"}
            </button>
          </div>
        </div>

        {/* ALERTS PANEL */}
        <div className="space-y-4">
          {evalResult.status === 'SLOUCHING' && (
            <div className="bg-red-950/40 border border-red-500/50 rounded-2xl p-4 flex items-center gap-4 animate-in fade-in slide-in-from-top-4 shadow-lg shadow-red-500/10">
              <div className="bg-red-500/20 p-3 rounded-full"><ShieldAlert className="text-red-400" size={24} /></div>
              <div>
                <h3 className="text-red-400 font-bold">Postural Strain Detected</h3>
                <p className="text-red-300/80 text-sm">{evalResult.issues.join(' | ')}</p>
              </div>
              <div className="ml-auto text-right">
                <p className="text-xs text-red-400 font-bold uppercase">Strain Duration</p>
                <p className="text-2xl font-black text-red-300">{slouchSeconds}s</p>
              </div>
            </div>
          )}

          {isFatigued && (
            <div className="bg-amber-950/40 border border-amber-500/50 rounded-2xl p-4 flex items-center gap-4 animate-in fade-in slide-in-from-top-4 shadow-lg shadow-amber-500/10">
              <div className="bg-amber-500/20 p-3 rounded-full"><Timer className="text-amber-400" size={24} /></div>
              <div>
                <h3 className="text-amber-400 font-bold">Muscular Fatigue Alert</h3>
                <p className="text-amber-300/80 text-sm">Prolonged static posture detected. Please stand up and stretch to restore disc hydration.</p>
              </div>
              <div className="ml-auto text-right">
                <p className="text-xs text-amber-400 font-bold uppercase">Static Duration</p>
                <p className="text-2xl font-black text-amber-300">{Math.floor(staticSeconds/60)}m {staticSeconds%60}s</p>
              </div>
            </div>
          )}
        </div>

        {/* COMPREHENSIVE SPINE SCORE PANEL */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="col-span-1 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-slate-800 pb-6 md:pb-0 relative">
            <p className="text-slate-400 font-bold uppercase tracking-widest text-xs mb-4">Overall Spine Score</p>
            <div className="relative flex items-center justify-center">
              <svg className="w-32 h-32 transform -rotate-90">
                <circle cx="64" cy="64" r="56" stroke="currentColor" strokeWidth="10" fill="transparent" className="text-slate-800" />
                <circle
                  cx="64" cy="64" r="56" stroke="currentColor" strokeWidth="10" fill="transparent"
                  strokeDasharray={352} strokeDashoffset={352 - (352 * scores.overall) / 100} strokeLinecap="round"
                  className={`${scores.overall > 80 ? 'text-emerald-500' : scores.overall > 50 ? 'text-amber-500' : 'text-red-500'} transition-all duration-1000 ease-out`}
                />
              </svg>
              <span className="absolute text-4xl font-black">{neckData.state || backData.state ? scores.overall : '--'}</span>
            </div>
          </div>

          <div className="col-span-1 md:col-span-2 flex flex-col justify-center gap-4">
            <ScoreBar label="Cervical Alignment (Neck Pitch)" score={scores.cervical} isOnline={!!neckData.state} />
            <ScoreBar label="Thoracic Alignment (Back Pitch)" score={scores.thoracic} isOnline={!!backData.state} />
            <ScoreBar label="Lateral Stability (Roll)" score={scores.lateral} isOnline={!!neckData.state || !!backData.state} />
            <ScoreBar label="AI Posture Eval" score={scores.ai} isOnline={!!neckData.state || !!backData.state} />
          </div>

          <div className={`col-span-1 p-4 rounded-xl border-2 flex flex-col items-center justify-center text-center transition-all duration-500 ${evalResult.status === 'SLOUCHING' ? 'bg-red-950/40 border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.3)]' : evalResult.status === 'OPTIMAL' ? 'bg-emerald-950/40 border-emerald-500' : 'bg-slate-800 border-slate-700'}`}>
            <HeartPulse size={32} className={`mb-3 ${evalResult.status === 'SLOUCHING' ? 'text-red-500 animate-pulse' : evalResult.status === 'OPTIMAL' ? 'text-emerald-500' : 'text-slate-600'}`} />
            <p className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-1">System Status</p>
            <h2 className={`text-xl font-black ${evalResult.status === 'SLOUCHING' ? 'text-red-400' : evalResult.status === 'OPTIMAL' ? 'text-emerald-400' : 'text-slate-500'}`}>{evalResult.status}</h2>
          </div>
        </div>

        {/* HARDWARE NODES */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <NodeCard title="Cervical Node (Neck)" name="XIAO-NECK" data={neckData} connect={() => connectNode('XIAO-NECK', setNeckData)} calibrate={() => calibrate(setNeckData)} />
          <NodeCard title="Thoracic Node (Back)" name="XIAO-BACK" data={backData} connect={() => connectNode('XIAO-BACK', setBackData)} calibrate={() => calibrate(setBackData)} />
        </div>

        {/* LIVE ANGLE GRAPH WITH TIME FILTERS */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row justify-between items-center mb-6 gap-4">
            <h2 className="text-xl font-bold flex items-center gap-2"><Clock size={20} className="text-blue-500"/> Live Pitch Tracking</h2>
            <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800">
              {['10m', '30m', '60m'].map(filter => (
                <button key={filter} onClick={() => setTimeFilter(filter)} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${timeFilter === filter ? 'bg-blue-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}>
                  {filter.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={filteredHistory} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis dataKey="time" stroke="#64748b" tick={{fontSize: 10}} tickLine={false} axisLine={false} minTickGap={50} />
                <YAxis stroke="#64748b" tick={{fontSize: 12}} tickLine={false} axisLine={false} domain={[0, 60]} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', color: '#f8fafc' }} />
                <ReferenceLine y={15} stroke="#ef4444" strokeDasharray="3 3" label={{ position: 'insideTopLeft', value: 'Neck Threshold (15°)', fill: '#ef4444', fontSize: 10 }} />
                <ReferenceLine y={30} stroke="#f97316" strokeDasharray="3 3" label={{ position: 'insideTopLeft', value: 'Back Threshold (30°)', fill: '#f97316', fontSize: 10 }} />
                <Line type="monotone" dataKey="neckAngle" name="Neck Pitch" stroke="#3b82f6" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="backAngle" name="Back Pitch" stroke="#10b981" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

function ScoreBar({ label, score, isOnline }) {
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-bold">{isOnline ? score : '--'} / 100</span>
      </div>
      <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
        <div className={`h-full transition-all duration-1000 ease-out ${score > 80 ? 'bg-emerald-500' : score > 50 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${isOnline ? score : 0}%` }} />
      </div>
    </div>
  );
}

function NodeCard({ title, name, data, connect, calibrate }) {
  const isOnline = !!data.state;
  const adjPitch = Math.abs(data.pitch - data.offsetPitch);
  const adjRoll = Math.abs(data.roll - data.offsetRoll);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 relative overflow-hidden">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h3 className="font-bold text-slate-200 text-lg">{title}</h3>
          <p className="text-sm text-slate-500 font-mono">{name}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {/* Feature 5: Battery Indicator */}
          {isOnline && (
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold ${data.battery <= 20 ? 'bg-red-950/50 border-red-900 text-red-400' : 'bg-slate-950 border-slate-800 text-emerald-400'}`}>
              {data.battery <= 20 ? <BatteryWarning size={14} /> : <Battery size={14} />}
              {data.battery !== null ? `${data.battery}%` : '--%'}
            </div>
          )}
          <button onClick={connect} disabled={isOnline} className={`px-4 py-2 rounded-lg font-bold text-sm transition-all ${isOnline ? 'bg-slate-800 text-blue-400 border border-blue-900/50' : 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-500/20'}`}>
            {isOnline ? 'Connected' : 'Connect BLE'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/50 text-center">
          <p className="text-xs text-slate-500 font-bold uppercase mb-1">AI State</p>
          <p className="text-xl font-black text-slate-300">{data.state || '--'}</p>
        </div>
        <button onClick={calibrate} disabled={!isOnline} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 rounded-xl flex flex-col items-center justify-center transition-colors">
          <Target size={20} className="text-slate-400 mb-1" />
          <span className="text-xs font-bold text-slate-300">Calibrate Zero</span>
        </button>
      </div>

      <div className="space-y-4">
        <div>
          <div className="flex justify-between text-sm mb-1"><span className="text-slate-400">Forward Pitch</span><span className="font-mono font-bold">{isOnline ? Math.round(adjPitch) : '--'}°</span></div>
          <div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className="h-full bg-blue-500 transition-all duration-300" style={{ width: `${Math.min(100, (adjPitch / 45) * 100)}%` }} /></div>
        </div>
        <div>
          <div className="flex justify-between text-sm mb-1"><span className="text-slate-400">Lateral Roll</span><span className="font-mono font-bold">{isOnline ? Math.round(adjRoll) : '--'}°</span></div>
          <div className="h-2 bg-slate-800 rounded-full overflow-hidden flex justify-center"><div className="h-full bg-purple-500 transition-all duration-300" style={{ width: `${Math.min(100, (adjRoll / 30) * 100)}%` }} /></div>
        </div>
      </div>
    </div>
  );
}
