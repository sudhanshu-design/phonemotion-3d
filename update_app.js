const fs = require('fs');

let content = fs.readFileSync('src/App.tsx', 'utf-8');

// 1. Add Imports
content = content.replace(
  'import {',
  'import Peer from "peerjs";\nimport {'
);
content = content.replace(
  'Monitor\n} from "lucide-react";',
  'Monitor,\n  Wifi,\n  SmartphoneNfc,\n  MonitorPlay\n} from "lucide-react";'
);

// 2. Add State
content = content.replace(
  'const [appState, setAppState] = useState<"landing" | "calibrating" | "active">("landing");',
  'const [appState, setAppState] = useState<"landing" | "calibrating" | "active">("landing");\n  const [role, setRole] = useState<"unselected" | "display" | "controller">("unselected");\n  const [peerId, setPeerId] = useState<string>("");\n  const [targetId, setTargetId] = useState<string>("");\n  const [peerConnection, setPeerConnection] = useState<any>(null);\n  const peerInstance = useRef<any>(null);'
);

// 3. Add PeerJS logic
content = content.replace(
  '// Requesting sensor access safely',
  `// WebRTC Start Display
  const startDisplay = () => {
    setRole("display");
    setAppState("active");
    setIsSimulated(false);
    setIsAutoRotating(false);

    const randomId = Math.random().toString(36).substring(2, 6).toUpperCase();
    const peer = new Peer(randomId);
    
    peer.on("open", (id) => {
      setPeerId(id);
    });

    peer.on("connection", (conn) => {
      setPeerConnection(conn);
      conn.on("data", (data: any) => {
        if (data.type === "sensorData") {
          rawOrientationRef.current = {
            alpha: data.alpha,
            beta: data.beta,
            gamma: data.gamma
          };
          rawAccelRef.current = data.accel;
        }
      });
    });

    peerInstance.current = peer;
  };

  // WebRTC Start Controller
  const startController = async () => {
    if (!targetId || targetId.length < 4) return;
    
    const peer = new Peer();
    peer.on("open", () => {
      const conn = peer.connect(targetId.toUpperCase());
      conn.on("open", () => {
        setPeerConnection(conn);
        setRole("controller");
        handleEnableSensors();
      });
    });
    peerInstance.current = peer;
  };

  // Requesting sensor access safely`
);

// 4. Update THREE.js init to ignore controller
content = content.replace(
  'if (appState !== "active" || !canvasRef.current || !containerRef.current) return;',
  'if (appState !== "active" || role === "controller" || !canvasRef.current || !containerRef.current) return;'
);

// 5. Update target orientation logic in animate
content = content.replace(
  'targetAlpha = (targetAlpha - calibrationRef.current.alpha + 360) % 360;\n      targetBeta = targetBeta - calibrationRef.current.beta;\n      targetGamma = targetGamma - calibrationRef.current.gamma;',
  'if (role !== "display") {\n        targetAlpha = (targetAlpha - calibrationRef.current.alpha + 360) % 360;\n        targetBeta = targetBeta - calibrationRef.current.beta;\n        targetGamma = targetGamma - calibrationRef.current.gamma;\n      }'
);

// 6. Update lerp logic in animate to skip for display, and stream if controller
content = content.replace(
  'smoothedOrientationRef.current.beta += (targetBeta - smoothedOrientationRef.current.beta) * lerpFactor;\n      smoothedOrientationRef.current.gamma += (targetGamma - smoothedOrientationRef.current.gamma) * lerpFactor;',
  `if (role === "display" && !isSimulated) {
        smoothedOrientationRef.current.alpha = rawOrientationRef.current.alpha;
        smoothedOrientationRef.current.beta = rawOrientationRef.current.beta;
        smoothedOrientationRef.current.gamma = rawOrientationRef.current.gamma;
      } else {
        smoothedOrientationRef.current.beta += (targetBeta - smoothedOrientationRef.current.beta) * lerpFactor;
        smoothedOrientationRef.current.gamma += (targetGamma - smoothedOrientationRef.current.gamma) * lerpFactor;
      }

      if (role === "controller" && peerConnection) {
        peerConnection.send({
          type: "sensorData",
          alpha: smoothedOrientationRef.current.alpha,
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma,
          accel: rawAccelRef.current
        });
      }`
);

// 7. Update UI: Hide canvas if controller
content = content.replace(
  '{/* 2. THREE.JS VIEWPORT & MOUSE DRAG CONTAINER */}\n      {appState === "active" && (',
  '{/* 2. THREE.JS VIEWPORT & MOUSE DRAG CONTAINER */}\n      {appState === "active" && role !== "controller" && ('
);

// 8. Role Selection UI replacing Landing
content = content.replace(
  '{/* 1. PERMISSION ACCESS POPUP OR PORTRAIT SENSOR LINK PAGE */}\n      {appState === "landing" && (',
  \`{/* ROLE SELECTION SCREEN */}\n      {role === "unselected" && (\n        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 z-50 bg-[#07070a]/95 backdrop-blur-md">\n          <div className="absolute top-0 left-0 w-full h-full opacity-10 bg-[radial-gradient(#3b82f6_1.5px,transparent_1px)] [background-size:16px_16px] pointer-events-none" />\n          \n          <div className="relative max-w-md w-full p-8 border border-slate-800/80 rounded-2xl bg-slate-900/40 shadow-[0_0_50px_rgba(59,130,246,0.12)] text-center">\n            \n            <div className="relative flex items-center justify-center w-24 h-24 mx-auto mb-6 bg-blue-950/20 rounded-full border border-blue-500/30">\n              <div className="absolute inset-2 border-2 border-dashed border-blue-400/40 rounded-full animate-[spin_10s_linear_infinite]" />\n              <Rotate3d className="w-10 h-10 text-blue-400" />\n            </div>\n\n            <h1 className="font-display text-3xl font-bold tracking-tight text-white mb-2">\n              PhoneMotion <span className="text-blue-500 font-mono">3D</span>\n            </h1>\n            \n            <p className="text-slate-400 text-sm leading-relaxed mb-8">\n              Select your device role. Host the display on your desktop, and use your phone as the wireless motion controller.\n            </p>\n\n            <div className="space-y-4">\n              <button\n                onClick={startDisplay}\n                className="w-full flex items-center justify-center gap-3 py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-medium shadow-[0_0_20px_rgba(37,99,235,0.4)] transition-all duration-200 cursor-pointer"\n              >\n                <MonitorPlay className="w-5 h-5" />\n                Launch as 3D Display\n              </button>\n\n              <div className="relative pt-2 pb-2">\n                <div className="absolute inset-0 flex items-center">\n                  <div className="w-full border-t border-slate-700/60"></div>\n                </div>\n                <div className="relative flex justify-center text-xs">\n                  <span className="bg-[#0e1017] px-2 text-slate-500">OR CONNECT DEVICE</span>\n                </div>\n              </div>\n\n              <div className="flex gap-2">\n                <input\n                  type="text"\n                  placeholder="Enter 4-Digit Code"\n                  value={targetId}\n                  onChange={(e) => setTargetId(e.target.value.toUpperCase())}\n                  maxLength={4}\n                  className="w-1/2 bg-slate-800 border border-slate-700 rounded-xl px-4 text-center font-mono font-bold text-white uppercase focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"\n                />\n                <button\n                  onClick={startController}\n                  className={\`w-1/2 flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-medium transition-all duration-200 \${targetId.length >= 4 ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)] cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}\`}\n                >\n                  <SmartphoneNfc className="w-4 h-4" />\n                  Connect\n                </button>\n              </div>\n\n              <button\n                onClick={handleLaunchDemo}\n                className="w-full mt-4 flex items-center justify-center gap-3 py-3 px-6 rounded-xl bg-slate-850 hover:bg-slate-800 text-slate-300 font-medium border border-slate-700/60 hover:text-white transition-all duration-200 cursor-pointer"\n              >\n                <Monitor className="w-4 h-4" />\n                Offline Simulator Demo\n              </button>\n            </div>\n          </div>\n        </div>\n      )}\n\n      {/* OVERLAY FOR DESKTOP WAITING FOR CONNECTION */}\n      {role === "display" && appState === "active" && !peerConnection && (\n        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-40 bg-blue-950/80 border border-blue-500/50 backdrop-blur-xl px-8 py-5 rounded-2xl shadow-2xl text-center animate-pulse">\n           <div className="flex justify-center mb-2"><Wifi className="w-6 h-6 text-blue-400"/></div>\n           <div className="text-xs font-semibold text-blue-300 tracking-widest uppercase mb-1">Waiting for Mobile Controller</div>\n           <div className="text-4xl font-mono font-bold text-white tracking-widest">{peerId || "...."}</div>\n           <div className="text-xs text-blue-400 mt-2">Enter this code on your phone</div>\n        </div>\n      )}\n\n      {/* 1. PERMISSION ACCESS POPUP OR PORTRAIT SENSOR LINK PAGE */}\n      {appState === "landing" && false && ('
);

fs.writeFileSync('src/App.tsx', content);
console.log('App.tsx successfully updated via script!');
