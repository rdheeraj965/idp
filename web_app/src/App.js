import React, { useState, useEffect, useMemo } from 'react';
import { XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area } from 'recharts';
import { Activity, Bluetooth, BluetoothConnected, Battery, AlertTriangle, CheckCircle, Shield, Clock } from 'lucide-react';

// Make sure these match your Edge Impulse model's alphabetical output!
const LABELS = ["Sitting", "Slouching", "Standing"];

export default function App() {
  const [neckState, setNeckState] = useState(null); // null = offline
  const [backState, setBackState] = useState(null);
  const [timeFilter, setTimeFilter] = useState('1h');
  const [liveScore, setLiveScore] = useState(100);
  
  // Historical data (mocked for the past 24 hours to show UI capabilities)
  const [history, setHistory] = useState(() => {
    const data = [];
    const now = new Date();
    // Generate 24 hours of 5-minute intervals
    for (let i = 24 * 60; i >= 0; i -= 5) {
      const time = new Date(now.getTime() - i * 60000);
      // Create some realistic oscillating posture scores
      const baseScore = 75 + Math.sin(i / 60) * 15 + (Math.random() * 10 - 5);
      data.push({
        time: time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timestamp: time.getTime(),
        score: Math.min(100, Math.max(0, Math.round(baseScore)))
      });
    }
    return data;
  });

  // BLE Connection Handler
  const connectNode = async (deviceName, setNodeState) => {
    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: deviceName }],
        optionalServices: [0x181A] // Posture Service UUID
      });
      
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(0x181A);
      const characteristic = await service.getCharacteristic(0x2A56); // State UUID
      
      setNodeState("Calibrating...");
      
      await characteristic.startNotifications();
      characteristic.addEventListener('characteristicvaluechanged', (event) => {
        const stateIndex = event.target.value.getUint8(0); 
        setNodeState(LABELS[stateIndex]);
      });

      device.addEventListener('gattserverdisconnected', () => {
        setNodeState(null);
      });

    } catch (error) {
      console.error("BLE Error: ", error);
      alert(`Failed to connect to ${deviceName}. Ensure it is powered on and near the PC.`);
    }
  };

  // Live Synchronization Loop (Runs every 1 second)
  useEffect(() => {
    const syncInterval = setInterval(() => {
      if (!neckState && !backState) return;

      // Calculate instantaneous score
      let penalty = 0;
      if (neckState === "Slouching") penalty += 40;
      if (backState === "Slouching") penalty += 40;
      if (neckState === "Sitting" && backState === "Sitting") penalty += 5; // Mild penalty for prolonged sitting
      
      const currentScore = 100 - penalty;
      setLiveScore(currentScore);

      // Append to graph history every minute
      const now = new Date();
      if (now.getSeconds() === 0) {
        setHistory(prev => [...prev, {
          time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          timestamp: now.getTime(),
          score: currentScore
        }].slice(-288)); // Keep last 24 hours of 5-min intervals max
      }

    }, 1000);

    return () => clearInterval(syncInterval);
  }, [neckState, backState]);

  // Filter Data based on selected time window
  const filteredHistory = useMemo(() => {
    const now = new Date().getTime();
    const cutoff = {
      '1h': now - 1 * 60 * 60 * 1000,
      '8h': now - 8 * 60 * 60 * 1000,
      '24h': now - 24 * 60 * 60 * 1000,
    }[timeFilter];
    
    return history.filter(d => d.timestamp >= cutoff);
  }, [history, timeFilter]);

  // Overall Status Logic
  const getStatus = () => {
    if (!neckState && !backState) return { color: "text-slate-400", bg: "bg-slate-800", border: "border-slate-700", text: "SYSTEM OFFLINE", icon: Shield };
    if (neckState === "Slouching" || backState === "Slouching") return { color: "text-red-400", bg: "bg-red-950/40", border: "border-red-500/50", text: "ACUTE POSTURAL STRAIN", icon: AlertTriangle };
    return { color: "text-emerald-400", bg: "bg-emerald-950/40", border: "border-emerald-500/50", text: "ALIGNMENT OPTIMAL", icon: CheckCircle };
  };
  const status = getStatus();
  const StatusIcon = status.icon;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 p-4 md:p-8 font-sans selection:bg-blue-500/30">
      <div className="max-w-6xl mx-auto space-y-6">
        
        {/* HEADER */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white flex items-center gap-3">
              <Activity className="text-blue-500" /> Neural Posture Core
            </h1>
            <p className="text-slate-400">Real-time biomechanical analysis dashboard</p>
          </div>
          
          <div className="flex items-center gap-4 bg-slate-900 border border-slate-800 rounded-2xl p-3 px-6 shadow-xl">
            <div className="text-center">
              <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Live Spine Score</p>
              <div className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-emerald-400">
                {(!neckState && !backState) ? "--" : liveScore}
              </div>
            </div>
          </div>
        </div>

        {/* TOP ROW: NODES & STATUS */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          
          {/* Status Banner */}
          <div className={`md:col-span-3 lg:col-span-1 rounded-2xl border p-6 flex flex-col justify-center items-center text-center space-y-3 transition-colors duration-500 ${status.bg} ${status.border}`}>
            <StatusIcon size={48} className={`${status.color} ${status.text === 'ACUTE POSTURAL STRAIN' ? 'animate-pulse' : ''}`} />
            <h2 className={`text-xl font-black tracking-widest ${status.color}`}>
              {status.text}
            </h2>
          </div>

          {/* Neck Node */}
          <NodeCard 
            title="Cervical Node (Neck)" 
            deviceName="XIAO-NECK" 
            state={neckState} 
            onConnect={() => connectNode('XIAO-NECK', setNeckState)} 
          />
          
          {/* Back Node */}
          <NodeCard 
            title="Thoracic Node (Back)" 
            deviceName="XIAO-BACK" 
            state={backState} 
            onConnect={() => connectNode('XIAO-BACK', setBackState)} 
          />
        </div>

        {/* MIDDLE ROW: GRAPH */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row justify-between items-center mb-6 gap-4">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <Clock size={20} className="text-blue-500"/> Postural Integrity Trend
            </h2>
            <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800">
              {['1h', '8h', '24h'].map(filter => (
                <button
                  key={filter}
                  onClick={() => setTimeFilter(filter)}
                  className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${timeFilter === filter ? 'bg-blue-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {filter.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={filteredHistory} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorScore" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis dataKey="time" stroke="#64748b" tick={{fill: '#64748b', fontSize: 12}} tickLine={false} axisLine={false} minTickGap={30} />
                <YAxis stroke="#64748b" tick={{fill: '#64748b', fontSize: 12}} tickLine={false} axisLine={false} domain={[0, 100]} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', color: '#f8fafc' }}
                  itemStyle={{ color: '#60a5fa' }}
                />
                <Area type="monotone" dataKey="score" name="Spine Score" stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#colorScore)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>
    </div>
  );
}

function NodeCard({ title, deviceName, state, onConnect }) {
  const isOnline = state && state !== "Offline";
  
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between shadow-xl relative overflow-hidden">
      {/* Decorative Glow */}
      <div className={`absolute -top-10 -right-10 w-32 h-32 blur-3xl opacity-20 rounded-full pointer-events-none transition-colors duration-1000 ${isOnline ? (state === 'Slouching' ? 'bg-red-500' : 'bg-blue-500') : 'bg-transparent'}`} />

      <div className="flex justify-between items-start mb-4 z-10">
        <h3 className="font-bold text-slate-300">{title}</h3>
        {isOnline ? (
          <div className="flex items-center gap-1.5 bg-slate-950 px-2.5 py-1 rounded-full border border-slate-800">
            <Battery size={14} className="text-emerald-400" />
            <span className="text-xs text-slate-400">92%</span>
          </div>
        ) : (
          <div className="w-2.5 h-2.5 rounded-full bg-slate-700" />
        )}
      </div>

      <div className="flex-grow flex flex-col justify-center items-center py-4 z-10">
        <span className={`text-sm uppercase tracking-widest font-semibold mb-1 ${isOnline ? 'text-slate-400' : 'text-slate-600'}`}>Current State</span>
        <span className={`text-2xl font-black ${isOnline ? 'text-white' : 'text-slate-600'}`}>
          {state || "OFFLINE"}
        </span>
      </div>

      <button
        onClick={onConnect}
        disabled={isOnline || state === "Calibrating..."}
        className={`mt-4 w-full py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all duration-300 z-10
          ${isOnline 
            ? 'bg-slate-800 text-blue-400 border border-slate-700 cursor-default' 
            : 'bg-blue-600 text-white hover:bg-blue-500 hover:shadow-lg hover:shadow-blue-500/20 active:scale-[0.98]'
          }`}
      >
        {isOnline ? (
          <><BluetoothConnected size={18} /> Synced</>
        ) : state === "Calibrating..." ? (
          <><Activity size={18} className="animate-spin" /> Connecting...</>
        ) : (
          <><Bluetooth size={18} /> Connect Node</>
        )}
      </button>
    </div>
  );
}