import React, { useState, useEffect, useRef } from "react";
import * as THREE from "three";
import { 
  Rotate3d, 
  RefreshCw, 
  Smartphone, 
  Info, 
  RotateCcw, 
  Compass, 
  Activity, 
  Zap, 
  Play,
  Monitor,
  Wifi,
  SmartphoneNfc,
  MonitorPlay,
  AlertTriangle
} from "lucide-react";
import Peer from "peerjs";

// --- GLOBAL STYLING CONSTANTS ---
const DEEP_SPACE_DARK = "#050508";

export default function App() {
  // Permission states: 'unasked' | 'requesting' | 'granted' | 'denied' | 'unsupported'
  const [permissionStatus, setPermissionStatus] = useState<string>("unasked");
  const [appState, setAppState] = useState<"landing" | "calibrating" | "active">("landing");
  const [role, setRole] = useState<"unselected" | "display" | "controller">("unselected");
  const [peerId, setPeerId] = useState<string>("");
  const [targetId, setTargetId] = useState<string>("");
  const [peerConnection, setPeerConnection] = useState<any>(null);
  const peerInstance = useRef<any>(null);
  const [isSimulated, setIsSimulated] = useState<boolean>(true);
  const [isAutoRotating, setIsAutoRotating] = useState<boolean>(true);
  
  // Real-time sensor state (throttled for React layout, while 3D is 60fps native)
  const [uiSensorData, setUiSensorData] = useState({ alpha: 0, beta: 0, gamma: 0 });
  const [uiAccelData, setUiAccelData] = useState({ x: 0, y: 0, z: 0 });
  const [deviceDetails, setDeviceDetails] = useState<string>("");
  const [showToast, setShowToast] = useState<boolean>(false);
  const [showInfo, setShowInfo] = useState<boolean>(false);

  // Calibration Offsets (for Reset Orientation)
  const calibrationRef = useRef({ alpha: 0, beta: 0, gamma: 0 });

  // Calibration Wizard states (Controller)
  const [calibrationStep, setCalibrationStep] = useState<string>("idle");
  const [calibrationProgress, setCalibrationProgress] = useState<number>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const calibrationSamplesRef = useRef<Array<{ alpha: number; beta: number; gamma: number }>>([]);
  const calibrationDataRef = useRef({
    alphaOffset: 0,
    betaOffset: 0,
    gammaOffset: 0,
    pitchForwardBeta: 0,
    rollLeftGamma: 0,
    pitchPolarity: 1,
    rollPolarity: 1
  });

  // Calibration Wizard states (Display Sync)
  const [displayCalStep, setDisplayCalStep] = useState<string>("idle");
  const [displayCalProgress, setDisplayCalProgress] = useState<number>(0);
  const [displayCountdown, setDisplayCountdown] = useState<number>(0);

  // Cricket Game State
  const [score, setScore] = useState<number>(0);
  const [wickets, setWickets] = useState<number>(0);
  const [ballsBowled, setBallsBowled] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>("READY TO BOWL");
  const [lastBalls, setLastBalls] = useState<string[]>([]);
  
  // Game refs for animation & physics loop
  const ballPosRef = useRef({ x: 0, y: 1.2, z: -16 });
  const hitVelRef = useRef({ x: 0, y: 0, z: 0 });
  const isBallActiveRef = useRef<boolean>(false);
  const ballStateRef = useRef<"flight" | "hit" | "caught" | "bowled" | "passed">("flight");
  const deliveryTypeRef = useRef<"good" | "bouncer" | "yorker">("good");
  const targetXRef = useRef<number>(0);
  const deliveryStartTimeRef = useRef<number>(0);
  const hitTimeRef = useRef<number>(0);
  const bowlTriggerRef = useRef<boolean>(false);
  
  // Bat swing variables
  const SWING_THRESHOLD = 16.5; // m/s^2 to count as a hit swing
  const lastSwingTimeRef = useRef<number>(0);
  const maxSwingPowerRef = useRef<number>(0);

  // Stump & bail refs for bowler collision / wickets tumble
  const stumpLeftRef = useRef<THREE.Mesh | null>(null);
  const stumpCenterRef = useRef<THREE.Mesh | null>(null);
  const stumpRightRef = useRef<THREE.Mesh | null>(null);
  const bailRef = useRef<THREE.Mesh | null>(null);
  const wicketsTumbledRef = useRef<boolean>(false);
  const wicketsVelocityRef = useRef<Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; rotVel: THREE.Vector3 }>>([]);
  const lastTimeRef = useRef<number>(performance.now());
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);
  const [lastSwingPower, setLastSwingPower] = useState<number>(0);

  // DOM & ThreeJS References
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const phoneGroupRef = useRef<THREE.Group | null>(null);
  const shadowPlaneRef = useRef<THREE.Mesh | null>(null);
  const gridHelperRef = useRef<THREE.GridHelper | null>(null);
  const starPointsRef = useRef<THREE.Points | null>(null);

  // Dynamic texture components
  const screenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const screenTextureRef = useRef<THREE.CanvasTexture | null>(null);

  // Throttled UI updater parameters
  const sensorHistoryRef = useRef<Array<{ beta: number; gamma: number }>>([]);
  const frameCountRef = useRef<number>(0);

  // Track raw gyroscope and raw accelerometer angles
  const rawOrientationRef = useRef({ alpha: 0, beta: 0, gamma: 0 });
  const rawAccelRef = useRef({ x: 0, y: 0, z: 0 });
  const smoothedOrientationRef = useRef({ alpha: 0, beta: 0, gamma: 0 });

  // Mouse drag references on Desktop
  const dragRef = useRef({
    isDragging: false,
    startX: 0,
    startY: 0,
    rotX: 0,
    rotY: 0,
    targetRotX: 0,
    targetRotY: 0,
    lastInteractTime: 0
  });

  // --- Game Control & Logic Functions ---
  const handleWicket = (reason: string) => {
    setWickets((w) => w + 1);
    setBallsBowled((b) => b + 1);
    setStatusText(`OUT! ${reason}`);
    setLastBalls((history) => [...history, "W"].slice(-6));
    isBallActiveRef.current = false;
    
    if (stumpLeftRef.current && stumpCenterRef.current && stumpRightRef.current && bailRef.current) {
      wicketsTumbledRef.current = true;
      wicketsVelocityRef.current = [
        {
          mesh: stumpLeftRef.current,
          vel: new THREE.Vector3(-1.2 - Math.random() * 0.8, 3.5 + Math.random() * 2, 1.8 + Math.random() * 2),
          rotVel: new THREE.Vector3(3 + Math.random() * 4, Math.random() * 2, Math.random() * 2)
        },
        {
          mesh: stumpCenterRef.current,
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 4.5 + Math.random() * 2, 2.5 + Math.random() * 2),
          rotVel: new THREE.Vector3(4 + Math.random() * 4, Math.random() * 2, Math.random() * 2)
        },
        {
          mesh: stumpRightRef.current,
          vel: new THREE.Vector3(1.2 + Math.random() * 0.8, 3.5 + Math.random() * 2, 1.8 + Math.random() * 2),
          rotVel: new THREE.Vector3(3 + Math.random() * 4, Math.random() * 2, Math.random() * 2)
        },
        {
          mesh: bailRef.current,
          vel: new THREE.Vector3((Math.random() - 0.5) * 2.5, 6.0 + Math.random() * 3, 3.5 + Math.random() * 3),
          rotVel: new THREE.Vector3(6 + Math.random() * 8, 6 + Math.random() * 8, 6 + Math.random() * 8)
        }
      ];
    }
  };

  const handleDotBall = () => {
    setBallsBowled((b) => b + 1);
    setStatusText("DOT BALL");
    setLastBalls((history) => [...history, "•"].slice(-6));
    isBallActiveRef.current = false;
  };

  const handleRuns = (runs: number) => {
    setScore((s) => s + runs);
    setBallsBowled((b) => b + 1);
    setStatusText(runs === 6 ? "SIX RUNS!" : runs === 4 ? "FOUR RUNS!" : `${runs} RUNS`);
    setLastBalls((history) => [...history, runs.toString()].slice(-6));
    isBallActiveRef.current = false;
  };

  const triggerBowl = () => {
    if (isBallActiveRef.current) return;
    
    // Reset wickets position
    wicketsTumbledRef.current = false;
    wicketsVelocityRef.current = [];
    if (stumpLeftRef.current && stumpCenterRef.current && stumpRightRef.current && bailRef.current) {
      const stumpZ = 0.8;
      const stumpY = -2.825;
      stumpLeftRef.current.position.set(-0.06, stumpY, stumpZ);
      stumpLeftRef.current.rotation.set(0, 0, 0);
      stumpCenterRef.current.position.set(0, stumpY, stumpZ);
      stumpCenterRef.current.rotation.set(0, 0, 0);
      stumpRightRef.current.position.set(0.06, stumpY, stumpZ);
      stumpRightRef.current.rotation.set(0, 0, 0);
      bailRef.current.position.set(0, -3.2 + 0.75 + 0.007, stumpZ);
      bailRef.current.rotation.set(0, 0, 0);
    }
    
    setStatusText("BOWLER RUNNING IN...");
    
    // Delivery characteristics
    const lengths: Array<"good" | "bouncer" | "yorker"> = ["good", "bouncer", "yorker"];
    const randomLength = lengths[Math.floor(Math.random() * lengths.length)];
    deliveryTypeRef.current = randomLength;
    
    const lines = ["off", "leg", "straight"];
    const randomLine = lines[Math.floor(Math.random() * lines.length)];
    if (randomLine === "off") {
      targetXRef.current = 0.45 + (Math.random() - 0.5) * 0.1;
    } else if (randomLine === "leg") {
      targetXRef.current = -0.45 - (Math.random() - 0.5) * 0.1;
    } else {
      targetXRef.current = (Math.random() - 0.5) * 0.08;
    }
    
    ballPosRef.current = { x: 0, y: 1.2, z: -16 };
    ballStateRef.current = "flight";
    
    setTimeout(() => {
      isBallActiveRef.current = true;
      deliveryStartTimeRef.current = performance.now();
      setStatusText("DELIVERY BOWLED!");
    }, 1000);
  };

  const handleSwing = (power: number, gamma: number) => {
    const now = performance.now();
    if (now - lastSwingTimeRef.current < 700) return;
    lastSwingTimeRef.current = now;
    setLastSwingPower(power);
    
    if (isBallActiveRef.current && ballStateRef.current === "flight") {
      const ballZ = ballPosRef.current.z;
      if (ballZ >= -0.85 && ballZ <= 0.85) {
        const timingError = Math.abs(ballZ);
        const targetX = targetXRef.current;
        let isHit = false;
        
        if (targetX > 0.25) {
          if (gamma > 8) isHit = true;
        } else if (targetX < -0.25) {
          if (gamma < -8) isHit = true;
        } else {
          if (gamma >= -12 && gamma <= 12) isHit = true;
        }
        
        if (isHit) {
          let runs = 0;
          if (timingError < 0.22) {
            runs = power > 21.0 ? 6 : 4;
          } else if (timingError < 0.5) {
            runs = Math.random() > 0.4 ? 2 : 1;
          } else {
            runs = Math.random() > 0.55 ? 1 : 0;
          }
          
          ballStateRef.current = "hit";
          hitTimeRef.current = now;
          
          const speedFactor = 12.0 + (power - SWING_THRESHOLD) * 0.8;
          hitVelRef.current.z = -speedFactor - Math.random() * 5.0;
          hitVelRef.current.x = (gamma / 30.0) * 12.0 + (Math.random() - 0.5) * 3.0;
          
          if (runs === 6) {
            hitVelRef.current.y = 7.5 + Math.random() * 3.0;
          } else if (runs === 4) {
            hitVelRef.current.y = 2.8 + Math.random() * 1.2;
          } else {
            hitVelRef.current.y = 1.2 + Math.random() * 1.0;
          }
          
          handleRuns(runs);
        } else {
          if (targetX >= -0.2 && targetX <= 0.2) {
            handleWicket("BOWLED!");
          } else {
            handleDotBall();
          }
        }
      }
    }
  };

  // Check device capabilities on mount
  useEffect(() => {
    // Detect mobile vs desktop
    const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
    const isMobileDevice = /android|iphone|ipad|ipod/i.test(userAgent.toLowerCase());
    
    if (!isMobileDevice) {
      setShowToast(true);
      setDeviceDetails("Desktop Simulator");
    } else {
      if (/android/i.test(userAgent)) {
        if (/samsung/i.test(userAgent.toLowerCase())) {
          setDeviceDetails("Samsung Android Device");
        } else if (/nothing/i.test(userAgent.toLowerCase())) {
          setDeviceDetails("Nothing Phone Android");
        } else {
          setDeviceDetails("Android Smartphone");
        }
      } else if (/iphone|ipad|ipod/i.test(userAgent)) {
        setDeviceDetails("iOS Apple Device");
      } else {
        setDeviceDetails("Mobile Device");
      }
    }

    // Auto-dismiss desktop warning toast
    const timer = setTimeout(() => {
      setShowToast(false);
    }, 7000);

    return () => clearTimeout(timer);
  }, []);

  // Set up standard DeviceOrientation & Motion events if granted
  useEffect(() => {
    if (permissionStatus !== "granted") return;

    let receivedEvent = false;

    // Device orientation handler
    const handleOrientation = (event: DeviceOrientationEvent) => {
      const alpha = event.alpha !== null ? event.alpha : 0;
      const beta = event.beta !== null ? event.beta : 0;
      const gamma = event.gamma !== null ? event.gamma : 0;

      // Real values loaded -> switch simulation OFF
      if (event.alpha !== null || event.beta !== null || event.gamma !== null) {
        if (isSimulated) {
          setIsSimulated(false);
          setIsAutoRotating(false);
        }
        receivedEvent = true;
      }

      rawOrientationRef.current = { alpha, beta, gamma };
    };

    // Device motion accelerometer handler
    const handleMotion = (event: DeviceMotionEvent) => {
      const accel = event.accelerationIncludingGravity || event.acceleration;
      if (accel) {
        rawAccelRef.current = {
          x: accel.x !== null ? accel.x : 0,
          y: accel.y !== null ? accel.y : 0,
          z: accel.z !== null ? accel.z : 0
        };
      }
    };

    window.addEventListener("deviceorientation", handleOrientation, true);
    window.addEventListener("devicemotion", handleMotion, true);

    // Fallback detection: if after 1s no gyroscopic events arrive, notify simulation mode
    const fallbackTimer = setTimeout(() => {
      if (!receivedEvent) {
        console.log("No physical gyroscope signals detected. Reverting to simulator default.");
      }
    }, 1500);

    return () => {
      window.removeEventListener("deviceorientation", handleOrientation, true);
      window.removeEventListener("devicemotion", handleMotion, true);
      clearTimeout(fallbackTimer);
    };
  }, [permissionStatus, isSimulated]);

  // WebRTC Start Display
  const startDisplay = () => {
    setRole("display");
    setAppState("active");
    setIsSimulated(false);
    setIsAutoRotating(false);

    // Generate a guaranteed 4-character uppercase alphanumeric code
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    
    // Register directly with the generated code and configure secure WebSockets + public TURN servers
    const peer = new Peer(code, {
      host: "0.peerjs.com",
      port: 443,
      path: "/",
      secure: true,
      key: "peerjs",
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:openrelay.metered.ca:80" },
          {
            urls: "turn:openrelay.metered.ca:80",
            username: "openrelayproject",
            credential: "openrelayproject"
          },
          {
            urls: "turn:openrelay.metered.ca:443",
            username: "openrelayproject",
            credential: "openrelayproject"
          },
          {
            urls: "turn:openrelay.metered.ca:443?transport=tcp",
            username: "openrelayproject",
            credential: "openrelayproject"
          }
        ]
      }
    });
    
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
        } else if (data.type === "calibrationState") {
          setDisplayCalStep(data.step);
          setDisplayCalProgress(data.progress);
          setDisplayCountdown(data.countdown);
        } else if (data.type === "calibrationComplete") {
          setDisplayCalStep("complete");
        } else if (data.type === "bowl") {
          triggerBowl();
        } else if (data.type === "swing") {
          handleSwing(data.power, data.gamma);
        }
      });

      conn.on("close", () => {
        setPeerConnection(null);
      });

      conn.on("error", (err) => {
        console.error("Display connection error:", err);
        setPeerConnection(null);
      });
    });

    peer.on("error", (err: any) => {
      console.error("Display peer error:", err);
      if (err.type === "unavailable-id") {
        // Self-healing: restart display to generate a new clashing-free code
        setTimeout(startDisplay, 1000);
      }
    });

    peerInstance.current = peer;
  };

  // WebRTC Start Controller
  const startController = async () => {
    if (!targetId || targetId.length < 4) return;
    
    // We MUST request sensors immediately on user click to satisfy iOS requirements
    const granted = await handleEnableSensors();
    if (!granted) return;
    
    setRole("controller");
    setAppState("landing"); // Stay on landing screen to show "Connecting..." state
    
    // Use default public server constructor configured with secure WebSockets + public TURN servers
    const peer = new Peer({
      host: "0.peerjs.com",
      port: 443,
      path: "/",
      secure: true,
      key: "peerjs",
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:openrelay.metered.ca:80" },
          {
            urls: "turn:openrelay.metered.ca:80",
            username: "openrelayproject",
            credential: "openrelayproject"
          },
          {
            urls: "turn:openrelay.metered.ca:443",
            username: "openrelayproject",
            credential: "openrelayproject"
          },
          {
            urls: "turn:openrelay.metered.ca:443?transport=tcp",
            username: "openrelayproject",
            credential: "openrelayproject"
          }
        ]
      }
    });
    
    peer.on("open", () => {
      const serverTargetId = targetId.toUpperCase();
      console.log("Controller: Peer opened. Initiating connection to:", serverTargetId);
      const conn = peer.connect(serverTargetId);
      
      // Set a 6-second timeout for the WebRTC connection to successfully open
      const timeoutId = setTimeout(() => {
        if (!conn.open) {
          console.warn("Controller: Connection attempt timed out.");
          conn.close();
          peer.destroy();
          setRole("unselected");
          setAppState("landing");
          setPeerConnection(null);
          alert("Connection timed out. Please verify that the Display is active and the code is correct.");
        }
      }, 6000);
      
      conn.on("open", () => {
        clearTimeout(timeoutId);
        console.log("Controller: Connection established successfully!");
        setPeerConnection(conn);
        // Only trigger the calibration screen once we are actually linked!
        setAppState("calibrating");
        
        // Listen for synchronized game state packets from the Display
        conn.on("data", (data: any) => {
          if (data.type === "gameState") {
            setScore(data.score);
            setWickets(data.wickets);
            setBallsBowled(data.balls);
            setStatusText(data.status);
            setLastBalls(data.lastBalls);
            
            // Haptic vibration feedback on wickets or boundaries
            if (data.status.includes("SIX") || data.status.includes("FOUR")) {
              if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
            } else if (data.status.includes("OUT")) {
              if (navigator.vibrate) navigator.vibrate(500);
            } else if (data.status.includes("HIT")) {
              if (navigator.vibrate) navigator.vibrate(80);
            }
          }
        });
      });
      
      conn.on("close", () => {
        console.log("Controller: Connection closed by peer");
        setPeerConnection(null);
        setRole("unselected");
        setAppState("landing");
      });
      
      conn.on("error", (err) => {
        clearTimeout(timeoutId);
        console.error("Controller connection error:", err);
        setPeerConnection(null);
        setRole("unselected");
        setAppState("landing");
        alert("Connection lost or failed.");
      });
    });

    peer.on("error", (err: any) => {
      console.error("Controller peer error:", err);
      setRole("unselected");
      setAppState("landing");
      
      if (err.type === "peer-unavailable") {
        alert("Failed to connect. The display code was not found. Please make sure the code matches the one on your desktop screen.");
      } else if (err.type === "network") {
        alert("Network error: Unable to connect to the PeerJS signaling server. Please check your internet connection.");
      } else {
        alert(`Connection error: ${err.message || err.type || "unknown error"}`);
      }
    });

    peerInstance.current = peer;
  };

  // Requesting sensor access safely (handles iOS permissions and generic events)
  const handleEnableSensors = async (): Promise<boolean> => {
    setPermissionStatus("requesting");

    // iOS Request Permission Flow
    if (
      typeof DeviceOrientationEvent !== "undefined" &&
      typeof (DeviceOrientationEvent as any).requestPermission === "function"
    ) {
      try {
        const orientationRes = await (DeviceOrientationEvent as any).requestPermission();
        
        let motionGranted = true;
        if (
          typeof DeviceMotionEvent !== "undefined" &&
          typeof (DeviceMotionEvent as any).requestPermission === "function"
        ) {
          const motionRes = await (DeviceMotionEvent as any).requestPermission();
          motionGranted = motionRes === "granted";
        }

        if (orientationRes === "granted" && motionGranted) {
          setPermissionStatus("granted");
          setAppState("calibrating");
          setIsSimulated(false);
          setIsAutoRotating(false);
          return true;
        } else {
          setPermissionStatus("denied");
          return false;
        }
      } catch (error) {
        console.error("iOS Permission request failed:", error);
        setPermissionStatus("error");
        return false;
      }
    } else {
      // Android / Chrome desktop / other devices doesn't require explicit popup permission
      setPermissionStatus("granted");
      setAppState("calibrating");
      setIsSimulated(false);
      setIsAutoRotating(false);
      
      // We will verify signals inside the listener. If empty, isSimulated remains true.
      setTimeout(() => {
        // Quick verify
        if (rawOrientationRef.current.alpha === 0 && rawOrientationRef.current.beta === 0) {
          // If no change occurs, user is likely on desktop, which is completely fine!
          setIsSimulated(true);
        } else {
          setIsSimulated(false);
          setIsAutoRotating(false);
        }
      }, 1000);
      
      return true;
    }
  };

  // Launching safe demo/simulation mode immediately
  const handleLaunchDemo = () => {
    setRole("display");
    setPermissionStatus("granted");
    setAppState("active");
    setIsSimulated(true);
    setIsAutoRotating(true);
  };

  // Core calibration logic
  const performCalibration = () => {
    calibrationRef.current = {
      alpha: rawOrientationRef.current.alpha,
      beta: rawOrientationRef.current.beta,
      gamma: rawOrientationRef.current.gamma
    };
    
    // Reset desktop drags as well
    dragRef.current.targetRotX = 0;
    dragRef.current.targetRotY = 0;
  };

  // Reset/Calibrate orientation to current physical perspective
  const handleResetOrientation = () => {
    performCalibration();
  };

  // Finish calibration phase and enter active app
  const handleCalibrateAndEnter = () => {
    performCalibration();
    setAppState("active");
  };

  // Interactive Calibration Step Initialization
  useEffect(() => {
    if (appState !== "calibrating" || role !== "controller") {
      setCalibrationStep("idle");
      return;
    }
    setCalibrationStep("neutral_wait");
    setCountdown(3);
  }, [appState, role]);

  // Interactive Calibration State Machine and Sampling Loop
  useEffect(() => {
    if (appState !== "calibrating" || role !== "controller") return;

    let timer: any;
    let samplingInterval: any;

    if (calibrationStep.endsWith("_wait")) {
      setCalibrationProgress(0);
      setCountdown(3);
      
      // Notify display
      if (peerConnection && peerConnection.open) {
        peerConnection.send({
          type: "calibrationState",
          step: calibrationStep,
          progress: 0,
          countdown: 3
        });
      }

      timer = setInterval(() => {
        setCountdown((prev) => {
          const nextVal = prev - 1;
          
          // Notify display on countdown tick
          if (peerConnection && peerConnection.open) {
            peerConnection.send({
              type: "calibrationState",
              step: calibrationStep,
              progress: 0,
              countdown: nextVal
            });
          }

          if (nextVal <= 0) {
            clearInterval(timer);
            const nextStep = calibrationStep.replace("_wait", "_sampling");
            setCalibrationStep(nextStep);
            return 0;
          }
          return nextVal;
        });
      }, 1000);
    } else if (calibrationStep.endsWith("_sampling")) {
      calibrationSamplesRef.current = [];
      setCalibrationProgress(0);

      const sampleRateMs = 25; // 40Hz sampling
      samplingInterval = setInterval(() => {
        const orientation = rawOrientationRef.current;
        calibrationSamplesRef.current.push({ ...orientation });
        
        const count = calibrationSamplesRef.current.length;
        const progress = Math.min(100, Math.round((count / 40) * 100));
        setCalibrationProgress(progress);

        // Sync with display
        if (peerConnection && peerConnection.open) {
          peerConnection.send({
            type: "calibrationState",
            step: calibrationStep,
            progress: progress,
            countdown: 0
          });
        }

        if (count >= 40) {
          clearInterval(samplingInterval);
          
          const samples = calibrationSamplesRef.current;
          const avgAlpha = samples.reduce((s, x) => s + x.alpha, 0) / samples.length;
          const avgBeta = samples.reduce((s, x) => s + x.beta, 0) / samples.length;
          const avgGamma = samples.reduce((s, x) => s + x.gamma, 0) / samples.length;

          if (calibrationStep === "neutral_sampling") {
            calibrationDataRef.current.alphaOffset = avgAlpha;
            calibrationDataRef.current.betaOffset = avgBeta;
            calibrationDataRef.current.gammaOffset = avgGamma;
            
            // Set base offsets in calibrationRef
            calibrationRef.current = {
              alpha: avgAlpha,
              beta: avgBeta,
              gamma: avgGamma
            };

            setCalibrationStep("pitch_wait");
          } else if (calibrationStep === "pitch_sampling") {
            calibrationDataRef.current.pitchForwardBeta = avgBeta;
            setCalibrationStep("roll_wait");
          } else if (calibrationStep === "roll_sampling") {
            calibrationDataRef.current.rollLeftGamma = avgGamma;
            
            // Calculate polarities
            const neutralBeta = calibrationDataRef.current.betaOffset;
            const pitchForwardBeta = calibrationDataRef.current.pitchForwardBeta;
            const pitchDelta = pitchForwardBeta - neutralBeta;
            
            // Standardize polarity: If pitchDelta < 0, physical forward tilt decreases beta.
            // Euler rotation rotX is positive for forward tilt. So if pitchDelta < 0, we set polarity to -1.
            calibrationDataRef.current.pitchPolarity = pitchDelta < 0 ? -1 : 1;

            // Similarly for roll: Left tilt usually decreases gamma.
            // Euler rotY is positive for roll right. So if left tilt makes gamma increase (rollDelta > 0), we set polarity to -1.
            const neutralGamma = calibrationDataRef.current.gammaOffset;
            const rollLeftGamma = calibrationDataRef.current.rollLeftGamma;
            const rollDelta = rollLeftGamma - neutralGamma;
            calibrationDataRef.current.rollPolarity = rollDelta > 0 ? -1 : 1;

            setCalibrationStep("complete");
            
            if (peerConnection && peerConnection.open) {
              peerConnection.send({
                type: "calibrationComplete"
              });
            }

            setTimeout(() => {
              setAppState("active");
            }, 1000);
          }
        }
      }, sampleRateMs);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (samplingInterval) clearInterval(samplingInterval);
    };
  }, [calibrationStep, appState, role, peerConnection]);

  // Dynamic screen texture renderer
  const renderVirtualScreen = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    angles: { alpha: number; beta: number; gamma: number },
    accel: { x: number; y: number; z: number }
  ) => {
    // Glassy Slate space grid background
    ctx.fillStyle = "#0c0e14";
    ctx.fillRect(0, 0, width, height);

    // Dynamic gridlines responding to rotation
    ctx.strokeStyle = "rgba(59, 130, 246, 0.08)";
    ctx.lineWidth = 1;
    const gridCols = 12;
    const gridRows = 24;
    const colStep = width / gridCols;
    const rowStep = height / gridRows;

    // Grid scrolling offset based on pitch and roll
    const scrollX = (angles.gamma * 1.5) % colStep;
    const scrollY = (-angles.beta * 1.5) % rowStep;

    for (let c = -1; c <= gridCols + 1; c++) {
      ctx.beginPath();
      ctx.moveTo(c * colStep + scrollX, 0);
      ctx.lineTo(c * colStep + scrollX, height);
      ctx.stroke();
    }
    for (let r = -1; r <= gridRows + 1; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * rowStep + scrollY);
      ctx.lineTo(width, r * rowStep + scrollY);
      ctx.stroke();
    }

    const cx = width / 2;
    const cy = height / 2;

    // --- ARTIFICIAL HORIZON / ACCELEROMETER LEVEL STYLING ---
    ctx.save();
    ctx.translate(cx, cy);
    
    // Rotate entire instrument based on roll (gamma)
    const rollRad = (angles.gamma * Math.PI) / 180;
    // Offset center of horizon based on pitch (beta)
    // Map beta range of [-90, 90] safely
    const pitchOffset = (angles.beta / 90) * (height * 0.3);

    ctx.rotate(-rollRad);

    // Horizon sky block (neon blue tint)
    ctx.fillStyle = "rgba(30, 64, 175, 0.25)";
    ctx.fillRect(-width, -height, width * 2, height + pitchOffset);

    // Horizon ground block (crimson violet tint)
    ctx.fillStyle = "rgba(109, 40, 217, 0.2)";
    ctx.fillRect(-width, pitchOffset, width * 2, height);

    // Horizon divide line
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-width, pitchOffset);
    ctx.lineTo(width, pitchOffset);
    ctx.stroke();

    // Concentric pitch circles
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.arc(0, pitchOffset, 120, 0, Math.PI * 2);
    ctx.arc(0, pitchOffset, 240, 0, Math.PI * 2);
    ctx.stroke();

    // Pitch altitude bars
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
    ctx.font = "bold 14px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    
    for (let d = -60; d <= 60; d += 15) {
      if (d === 0) continue;
      // Convert degree to pixel position offset
      const dy = pitchOffset - (d / 90) * (height * 0.3);
      
      ctx.beginPath();
      ctx.moveTo(-45, dy);
      ctx.lineTo(45, dy);
      ctx.stroke();

      // Mini level indicator notches
      ctx.beginPath();
      ctx.moveTo(-45, dy);
      ctx.lineTo(-45, dy + (d > 0 ? 8 : -8));
      ctx.moveTo(45, dy);
      ctx.lineTo(45, dy + (d > 0 ? 8 : -8));
      ctx.stroke();

      ctx.fillText(`${d}°`, -75, dy + 5);
      ctx.fillText(`${d}°`, 75, dy + 5);
    }
    
    ctx.restore();

    // Fixed foreground aircraft crosshairs (independent of sky rotation)
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 4;
    ctx.shadowColor = "rgba(16, 185, 129, 0.4)";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    // Left bar
    ctx.moveTo(cx - 70, cy);
    ctx.lineTo(cx - 30, cy);
    ctx.lineTo(cx - 20, cy + 15);
    // Right bar
    ctx.moveTo(cx + 70, cy);
    ctx.lineTo(cx + 30, cy);
    ctx.lineTo(cx + 20, cy + 15);
    ctx.stroke();

    // Center targeting pip
    ctx.fillStyle = "#10b981";
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0; // reset shadow

    // --- HUD DISPLAY METRIC LAYER ---
    // Title Banner
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 38px 'Space Grotesk', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PHONEMOTION 3D", cx, 110);

    // Holographic digital border glows
    ctx.strokeStyle = "rgba(59, 130, 246, 0.3)";
    ctx.lineWidth = 2;
    ctx.strokeRect(30, 160, width - 60, height - 370);

    // Decorative scientific brackets
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 4;
    // Top-left corner bracket
    ctx.beginPath();
    ctx.moveTo(45, 175); ctx.lineTo(25, 175); ctx.lineTo(25, 195); ctx.stroke();
    // Top-right corner bracket
    ctx.beginPath();
    ctx.moveTo(width - 45, 175); ctx.lineTo(width - 25, 175); ctx.lineTo(width - 25, 195); ctx.stroke();
    // Bottom-left corner bracket
    ctx.beginPath();
    ctx.moveTo(45, height - 225); ctx.lineTo(25, height - 225); ctx.lineTo(25, height - 245); ctx.stroke();
    // Bottom-right corner bracket
    ctx.beginPath();
    ctx.moveTo(width - 45, height - 225); ctx.lineTo(width - 25, height - 225); ctx.lineTo(width - 25, height - 245); ctx.stroke();

    // Screen Center Text Data HUD Overlay
    ctx.fillStyle = "rgba(59, 130, 246, 0.15)";
    ctx.fillRect(50, 180, width - 100, 130);
    ctx.strokeStyle = "rgba(59, 130, 246, 0.5)";
    ctx.strokeRect(50, 180, width - 100, 130);

    ctx.textAlign = "left";
    ctx.fillStyle = "#60a5fa";
    ctx.font = "bold 13px 'JetBrains Mono', monospace";
    ctx.fillText("ATTITUDE INDICATOR", 70, 210);

    ctx.fillStyle = "#ffffff";
    ctx.font = "14px 'JetBrains Mono', monospace";
    ctx.fillText(`PITCH (BETA) : ${angles.beta.toFixed(1)}°`, 70, 240);
    ctx.fillText(`ROLL (GAMMA) : ${angles.gamma.toFixed(1)}°`, 70, 265);
    ctx.fillText(`YAW (ALPHA)  : ${angles.alpha.toFixed(1)}°`, 70, 290);

    // Display Simulator status notice inside model front screen
    ctx.textAlign = "center";
    ctx.fillStyle = isSimulated ? "#f59e0b" : "#10b981";
    ctx.font = "bold 14px 'JetBrains Mono', monospace";
    ctx.fillText(
      isSimulated ? "◆ SIMULATOR RECREATION ◆" : "◆ SENSOR LINK ESTABLISHED ◆",
      cx,
      height - 275
    );

    // High performance aesthetic wave graph on the phone's screen
    ctx.strokeStyle = "rgba(16, 185, 129, 0.6)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const historyLen = sensorHistoryRef.current.length;
    for (let i = 0; i < historyLen; i++) {
      const hData = sensorHistoryRef.current[i];
      // Waveform representing pitch and roll over space
      const hx = 60 + (i / 100) * (width - 120);
      const hy = height - 120 + Math.sin(i * 0.1) * (hData.beta * 0.5) + (hData.gamma * 0.3);
      if (i === 0) {
        ctx.moveTo(hx, hy);
      } else {
        ctx.lineTo(hx, hy);
      }
    }
    ctx.stroke();

    ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
    ctx.font = "11px 'JetBrains Mono', monospace";
    ctx.fillText("REALTIME OSCILLOGRAPH TRACE", cx, height - 74);

    // Modern status indicators at top
    // Time on left
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px 'Inter', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("14:03", 40, 50);

    // Tech sensor protocol string on top
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
    ctx.font = "12px 'JetBrains Mono', monospace";
    ctx.fillText("IMU_LINK_PROT_V1.9", cx, 48);

    // Battery layout on top right
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.strokeRect(width - 75, 36, 32, 16);
    ctx.fillStyle = "#10b981";
    ctx.fillRect(width - 72, 39, 21, 10);
    ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
    ctx.fillRect(width - 43, 41, 2, 6);
  };

  // Controller Telemetry Emission Loop
  useEffect(() => {
    if (role !== "controller" || appState !== "active") return;

    let animFrameId: number;
    let localFrameCount = 0;

    const controllerLoop = () => {
      animFrameId = requestAnimationFrame(controllerLoop);
      localFrameCount++;

      // Deduct calibrated offsets and apply polarity adjustments
      let targetAlpha = rawOrientationRef.current.alpha;
      let targetBeta = rawOrientationRef.current.beta;
      let targetGamma = rawOrientationRef.current.gamma;

      targetAlpha = (targetAlpha - calibrationRef.current.alpha + 360) % 360;
      
      const baseBeta = targetBeta - calibrationRef.current.beta;
      targetBeta = baseBeta * calibrationDataRef.current.pitchPolarity;

      const baseGamma = targetGamma - calibrationRef.current.gamma;
      targetGamma = baseGamma * calibrationDataRef.current.rollPolarity;

      // LERP (smoothing)
      const lerpFactor = 0.095;
      let diffAlpha = targetAlpha - smoothedOrientationRef.current.alpha;
      if (diffAlpha > 180) diffAlpha -= 360;
      if (diffAlpha < -180) diffAlpha += 360;

      smoothedOrientationRef.current.alpha += diffAlpha * lerpFactor;
      smoothedOrientationRef.current.beta += (targetBeta - smoothedOrientationRef.current.beta) * lerpFactor;
      smoothedOrientationRef.current.gamma += (targetGamma - smoothedOrientationRef.current.gamma) * lerpFactor;

      // Send to display
      if (peerConnection && peerConnection.open) {
        peerConnection.send({
          type: "sensorData",
          alpha: smoothedOrientationRef.current.alpha,
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma,
          accel: rawAccelRef.current
        });
      }

      // Local swing detection (high precision, low latency)
      const ax = rawAccelRef.current.x;
      const ay = rawAccelRef.current.y;
      const az = rawAccelRef.current.z;
      const mag = Math.sqrt(ax * ax + ay * ay + az * az);
      if (mag > SWING_THRESHOLD) {
        const now = performance.now();
        if (now - lastSwingTimeRef.current > 700) {
          lastSwingTimeRef.current = now;
          setLastSwingPower(mag);
          if (peerConnection && peerConnection.open) {
            peerConnection.send({
              type: "swing",
              power: mag,
              gamma: smoothedOrientationRef.current.gamma
            });
            if (navigator.vibrate) navigator.vibrate(60);
          }
        }
      }

      // Update history for local UI trace
      if (localFrameCount % 2 === 0) {
        sensorHistoryRef.current.push({
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma
        });
        if (sensorHistoryRef.current.length > 100) {
          sensorHistoryRef.current.shift();
        }
      }

      // Throttle UI updates to prevent choking (~10fps)
      if (localFrameCount % 7 === 0) {
        setUiSensorData({
          alpha: smoothedOrientationRef.current.alpha,
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma
        });
        setUiAccelData({
          x: rawAccelRef.current.x,
          y: rawAccelRef.current.y,
          z: rawAccelRef.current.z
        });
      }
    };

    controllerLoop();

    return () => {
      cancelAnimationFrame(animFrameId);
    };
  }, [role, appState, peerConnection]);

  // Synchronise game state to controller
  useEffect(() => {
    if (role !== "display" || !peerConnection || !peerConnection.open) return;
    
    peerConnection.send({
      type: "gameState",
      score,
      wickets,
      balls: ballsBowled,
      status: statusText,
      lastBalls
    });
  }, [score, wickets, ballsBowled, statusText, lastBalls, role, peerConnection]);

  // Three JS Scene Building and Animation
  useEffect(() => {
    if (appState !== "active" || role === "controller" || !canvasRef.current || !containerRef.current) return;

    let active = true;
    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;

    // 1. Create Scene & Styling
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(DEEP_SPACE_DARK);
    sceneRef.current = scene;

    // Elegant Fog to create space depth
    scene.fog = new THREE.FogExp2(0x050508, 0.04);

    // 2. Camera Setup (adjusted to hero broadcast perspective behind wickets)
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120);
    camera.position.set(0, 0.5, 6.8);
    camera.lookAt(0, -0.8, -4.0);
    cameraRef.current = camera;

    // 3. WebGL Renderer
    const renderer = new THREE.WebGLRenderer({
      canvas: canvasRef.current,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance"
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    rendererRef.current = renderer;

    // 4. Lighting Rig (stadium lighting vibe)
    const ambientLight = new THREE.AmbientLight(0x222a3f, 1.4);
    scene.add(ambientLight);

    // Blue glow point light matching batsman crease glow
    const pointLightGlow = new THREE.PointLight(0x3b82f6, 8, 8);
    pointLightGlow.position.set(0, -1.5, 0.5);
    scene.add(pointLightGlow);

    // White key direction light casting shadows
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.5);
    keyLight.position.set(5, 12, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    // Intense Cyber purple lighting from back-left for dual tone glow
    const backFillLight = new THREE.DirectionalLight(0x8b5cf6, 2.5);
    backFillLight.position.set(-6, -2, -6);
    scene.add(backFillLight);

    // Additional side rim light
    const sideRimLight = new THREE.DirectionalLight(0x06b6d4, 1.5);
    sideRimLight.position.set(6, 2, 2);
    scene.add(sideRimLight);

    // 5. Ambient Floating Starfield (ThreeJS Points)
    const starCount = 450;
    const starGeometry = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);

    const colorPalette = [
      new THREE.Color(0x3b82f6),
      new THREE.Color(0xa855f7),
      new THREE.Color(0x06b6d4),
      new THREE.Color(0xffffff)
    ];

    for (let i = 0; i < starCount; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 45;
      starPositions[i * 3 + 1] = (Math.random() - 0.5) * 45;
      starPositions[i * 3 + 2] = (Math.random() - 0.5) * 45;

      const randomColor = colorPalette[Math.floor(Math.random() * colorPalette.length)];
      starColors[i * 3] = randomColor.r;
      starColors[i * 3 + 1] = randomColor.g;
      starColors[i * 3 + 2] = randomColor.b;
    }

    starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute("color", new THREE.BufferAttribute(starColors, 3));

    // Star particle texture
    const starCanvas = document.createElement("canvas");
    starCanvas.width = 16;
    starCanvas.height = 16;
    const starCtx = starCanvas.getContext("2d")!;
    const gradient = starCtx.createRadialGradient(8, 8, 0, 8, 8, 8);
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(0.3, "rgba(255, 255, 255, 0.8)");
    gradient.addColorStop(0.6, "rgba(59, 130, 246, 0.2)");
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    starCtx.fillStyle = gradient;
    starCtx.fillRect(0, 0, 16, 16);
    const starTexture = new THREE.CanvasTexture(starCanvas);

    const starMaterial = new THREE.PointsMaterial({
      size: 0.18,
      map: starTexture,
      transparent: true,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const starPoints = new THREE.Points(starGeometry, starMaterial);
    scene.add(starPoints);
    starPointsRef.current = starPoints;

    // 6. stadium ground elements (grass & pitch)
    const grassGeo = new THREE.PlaneGeometry(100, 100);
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x0f2b1c, // lush outfield dark green
      roughness: 0.9,
      metalness: 0.1
    });
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -3.2;
    grass.receiveShadow = true;
    scene.add(grass);

    // Clay pitch strip
    const pitchGeo = new THREE.BoxGeometry(2.8, 0.04, 25);
    const pitchMat = new THREE.MeshStandardMaterial({
      color: 0xcd9a6b, // dry brown clay pitch
      roughness: 0.85,
      metalness: 0.1
    });
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.position.set(0, -3.19, -6.5);
    pitch.receiveShadow = true;
    scene.add(pitch);

    // Crease markers
    const creaseGeo = new THREE.PlaneGeometry(2.8, 0.04);
    const creaseMat = new THREE.MeshBasicMaterial({ color: 0xeeeeee });
    
    // Batsman crease (z = 0)
    const batsmanCrease = new THREE.Mesh(creaseGeo, creaseMat);
    batsmanCrease.rotation.x = -Math.PI / 2;
    batsmanCrease.position.set(0, -3.17, 0);
    scene.add(batsmanCrease);

    // Bowling crease (z = -12)
    const bowlingCrease = new THREE.Mesh(creaseGeo, creaseMat);
    bowlingCrease.rotation.x = -Math.PI / 2;
    bowlingCrease.position.set(0, -3.17, -12);
    scene.add(bowlingCrease);

    // Boundary Rope (Torus)
    const ropeGeo = new THREE.TorusGeometry(36, 0.12, 8, 64);
    const ropeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.1
    });
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.position.y = -3.16;
    scene.add(rope);

    // 7. Wickets Group (stumps & bails)
    const wicketsGroup = new THREE.Group();
    scene.add(wicketsGroup);

    const stumpGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.75, 12);
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0xb07a41, // ash wood stumps
      roughness: 0.35,
      metalness: 0.1
    });

    const stumpZ = 0.8;
    const stumpY = -3.2 + 0.75 / 2; // -2.825

    const stumpL = new THREE.Mesh(stumpGeo, woodMat);
    stumpL.position.set(-0.06, stumpY, stumpZ);
    stumpL.castShadow = true;
    stumpL.receiveShadow = true;
    wicketsGroup.add(stumpL);
    stumpLeftRef.current = stumpL;

    const stumpC = new THREE.Mesh(stumpGeo, woodMat);
    stumpC.position.set(0, stumpY, stumpZ);
    stumpC.castShadow = true;
    stumpC.receiveShadow = true;
    wicketsGroup.add(stumpC);
    stumpCenterRef.current = stumpC;

    const stumpR = new THREE.Mesh(stumpGeo, woodMat);
    stumpR.position.set(0.06, stumpY, stumpZ);
    stumpR.castShadow = true;
    stumpR.receiveShadow = true;
    wicketsGroup.add(stumpR);
    stumpRightRef.current = stumpR;

    const bailGeo = new THREE.BoxGeometry(0.16, 0.015, 0.015);
    const bail = new THREE.Mesh(bailGeo, woodMat);
    bail.position.set(0, -3.2 + 0.75 + 0.007, stumpZ);
    bail.castShadow = true;
    bail.receiveShadow = true;
    wicketsGroup.add(bail);
    bailRef.current = bail;

    // 8. 3D Cricket Bat Group (phoneGroup acts as the root pivot bat group)
    const phoneGroup = new THREE.Group();
    scene.add(phoneGroup);
    phoneGroupRef.current = phoneGroup;
    phoneGroup.position.set(0, -2.0, 0); // Ground position near batsman end

    // Blade
    const bladeGeo = new THREE.BoxGeometry(0.18, 0.9, 0.08);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0xe5c199, // willow wood blade
      roughness: 0.45,
      metalness: 0.1
    });
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.y = -0.45; // lower blade offset
    blade.castShadow = true;
    blade.receiveShadow = true;
    phoneGroup.add(blade);

    // Handle
    const handleGeo = new THREE.CylinderGeometry(0.024, 0.026, 0.5, 16);
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb, // blue rubber wrap
      roughness: 0.75,
      metalness: 0.1
    });
    const handle = new THREE.Mesh(handleGeo, handleMat);
    handle.position.y = 0.25; // upper handle offset
    handle.castShadow = true;
    phoneGroup.add(handle);

    // Grip texture wrap detail rings
    for (let i = 0; i < 5; i++) {
      const ringGeo = new THREE.CylinderGeometry(0.027, 0.027, 0.03, 16);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x1d4ed8 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.08 + i * 0.085;
      phoneGroup.add(ring);
    }

    // 9. Cricket Ball
    const ballGeo = new THREE.SphereGeometry(0.06, 24, 24);
    const ballMat = new THREE.MeshStandardMaterial({
      color: 0xd32f2f,
      roughness: 0.18,
      metalness: 0.1
    });
    const ballMesh = new THREE.Mesh(ballGeo, ballMat);
    ballMesh.castShadow = true;
    ballMesh.receiveShadow = true;
    ballMesh.position.set(0, 1.2, -16);
    scene.add(ballMesh);

    // Dynamic Shadow plane for floating bat
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 64;
    shadowCanvas.height = 64;
    const sCtx = shadowCanvas.getContext("2d")!;
    const sGrad = sCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
    sGrad.addColorStop(0, "rgba(0, 0, 0, 0.75)");
    sGrad.addColorStop(0.4, "rgba(0, 0, 0, 0.4)");
    sGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 64, 64);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowGeo = new THREE.PlaneGeometry(1.2, 1.2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -3.18;
    scene.add(shadowPlane);
    shadowPlaneRef.current = shadowPlane;

    let animationId: number;

    // 10. ANIMATION LOOP
    const animate = () => {
      if (!active) return;
      animationId = requestAnimationFrame(animate);
      frameCountRef.current++;

      const timeNow = performance.now();
      const dt = Math.min(0.03, (timeNow - lastTimeRef.current) / 1000);
      lastTimeRef.current = timeNow;

      // Telemetry interpolation
      let targetAlpha = rawOrientationRef.current.alpha;
      let targetBeta = rawOrientationRef.current.beta;
      let targetGamma = rawOrientationRef.current.gamma;

      if (role !== "display") {
        targetAlpha = (targetAlpha - calibrationRef.current.alpha + 360) % 360;
        targetBeta = targetBeta - calibrationRef.current.beta;
        targetGamma = targetGamma - calibrationRef.current.gamma;
      }

      // Simulator mode keyboard/mouse overrides
      if (isSimulated) {
        if (timeNow - dragRef.current.lastInteractTime > 4500 && isAutoRotating) {
          targetAlpha = (frameCountRef.current * 0.3) % 360;
          targetBeta = Math.sin(frameCountRef.current * 0.008) * 15;
          targetGamma = Math.cos(frameCountRef.current * 0.01) * 20;
        } else {
          dragRef.current.rotX += (dragRef.current.targetRotX - dragRef.current.rotX) * 0.12;
          dragRef.current.rotY += (dragRef.current.targetRotY - dragRef.current.rotY) * 0.12;

          targetAlpha = -dragRef.current.rotY * (180 / Math.PI);
          targetBeta = dragRef.current.rotX * (180 / Math.PI);
          targetGamma = Math.sin(frameCountRef.current * 0.004) * 4;
        }

        // Mock simulated accelerometer noise
        rawAccelRef.current = {
          x: Math.sin(frameCountRef.current * 0.08) * 0.35 + (targetGamma / 12),
          y: Math.cos(frameCountRef.current * 0.1) * 0.25 - (targetBeta / 12),
          z: 9.81 + Math.sin(frameCountRef.current * 0.04) * 0.2
        };
      }

      // Smooth bat angle rotations
      const lerpFactor = 0.095;
      let diffAlpha = targetAlpha - smoothedOrientationRef.current.alpha;
      if (diffAlpha > 180) diffAlpha -= 360;
      if (diffAlpha < -180) diffAlpha += 360;

      if (role === "display" && !isSimulated) {
        smoothedOrientationRef.current.alpha = rawOrientationRef.current.alpha;
        smoothedOrientationRef.current.beta = rawOrientationRef.current.beta;
        smoothedOrientationRef.current.gamma = rawOrientationRef.current.gamma;
      } else {
        smoothedOrientationRef.current.alpha += diffAlpha * lerpFactor;
        smoothedOrientationRef.current.beta += (targetBeta - smoothedOrientationRef.current.beta) * lerpFactor;
        smoothedOrientationRef.current.gamma += (targetGamma - smoothedOrientationRef.current.gamma) * lerpFactor;
      }

      // Send to display if controller
      if (role === "controller" && peerConnection) {
        peerConnection.send({
          type: "sensorData",
          alpha: smoothedOrientationRef.current.alpha,
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma,
          accel: rawAccelRef.current
        });
      }

      // Oscilloscope logs
      if (frameCountRef.current % 2 === 0) {
        sensorHistoryRef.current.push({
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma
        });
        if (sensorHistoryRef.current.length > 100) {
          sensorHistoryRef.current.shift();
        }
      }

      // Throttled UI state updater
      if (frameCountRef.current % 7 === 0) {
        setUiSensorData({
          alpha: smoothedOrientationRef.current.alpha,
          beta: smoothedOrientationRef.current.beta,
          gamma: smoothedOrientationRef.current.gamma
        });
        setUiAccelData({
          x: rawAccelRef.current.x,
          y: rawAccelRef.current.y,
          z: rawAccelRef.current.z
        });
      }

      // 1. APPLY ROTATIONS TO THE BAT GROUP
      if (phoneGroup) {
        const alphaRad = (smoothedOrientationRef.current.alpha * Math.PI) / 180;
        const betaRad = (smoothedOrientationRef.current.beta * Math.PI) / 180;
        const gammaRad = (smoothedOrientationRef.current.gamma * Math.PI) / 180;

        const euler = new THREE.Euler(betaRad, gammaRad, -alphaRad, "YXZ");
        phoneGroup.quaternion.setFromEuler(euler);
      }

      // 2. BALL trajectory physics loop
      if (isBallActiveRef.current) {
        if (ballStateRef.current === "flight") {
          const flightTime = (timeNow - deliveryStartTimeRef.current) / 1000;
          const duration = 1.1; // seconds
          const t = Math.min(1.0, flightTime / duration);

          ballPosRef.current.z = -16.0 + 16.8 * t;
          ballPosRef.current.x = targetXRef.current * t;

          // Piecewise parabolic bounce height calculation
          let t_bounce = 0.55;
          let peak_y = -2.2;
          if (deliveryTypeRef.current === "bouncer") {
            t_bounce = 0.38;
            peak_y = -1.3;
          } else if (deliveryTypeRef.current === "yorker") {
            t_bounce = 0.8;
            peak_y = -3.0;
          }

          if (t <= t_bounce) {
            const bounceFrac = t / t_bounce;
            ballPosRef.current.y = 1.2 - (1.2 - (-3.13)) * bounceFrac * bounceFrac;
          } else {
            const t_rem = (t - t_bounce) / (1 - t_bounce);
            ballPosRef.current.y = -3.13 + (peak_y - (-3.13)) * (1.0 - 4.0 * (t_rem - 0.5) * (t_rem - 0.5));
          }

          // check if ball reaches batsman/wickets crease
          if (t >= 1.0) {
            const isStraight = targetXRef.current >= -0.2 && targetXRef.current <= 0.2;
            const isBouncer = deliveryTypeRef.current === "bouncer";

            if (isStraight && !isBouncer) {
              handleWicket("BOWLED!");
            } else {
              handleDotBall();
            }
          }
        } else if (ballStateRef.current === "hit") {
          // Ball has been hit! Update using velocity vectors
          ballPosRef.current.x += hitVelRef.current.x * dt;
          ballPosRef.current.y += hitVelRef.current.y * dt;
          ballPosRef.current.z += hitVelRef.current.z * dt;

          hitVelRef.current.y -= 9.8 * dt; // gravity

          // Ground bounce
          if (ballPosRef.current.y <= -3.13) {
            ballPosRef.current.y = -3.13;
            hitVelRef.current.y = -hitVelRef.current.y * 0.45;
            hitVelRef.current.x *= 0.8;
            hitVelRef.current.z *= 0.8;
          }

          // Boundary rope distance check
          const dist = Math.sqrt(ballPosRef.current.x * ballPosRef.current.x + ballPosRef.current.z * ballPosRef.current.z);
          if (dist >= 36.0) {
            const isSix = ballPosRef.current.y > -2.0;
            handleRuns(isSix ? 6 : 4);
          } else if (Math.abs(hitVelRef.current.x) < 0.1 && Math.abs(hitVelRef.current.z) < 0.1) {
            // Ball rolling halt inside stadium field
            const rollDist = Math.sqrt(ballPosRef.current.x * ballPosRef.current.x + ballPosRef.current.z * ballPosRef.current.z);
            let runs = 1;
            if (rollDist > 22.0) runs = 3;
            else if (rollDist > 10.0) runs = 2;
            handleRuns(runs);
          }
        }

        // Apply updated position coordinates to ball mesh
        ballMesh.position.set(ballPosRef.current.x, ballPosRef.current.y, ballPosRef.current.z);
        ballMesh.visible = true;
      } else {
        ballMesh.visible = false;
      }

      // 3. Wickets physics tumble animation
      if (wicketsTumbledRef.current) {
        wicketsVelocityRef.current.forEach((item) => {
          item.mesh.position.addScaledVector(item.vel, dt);
          item.mesh.rotation.x += item.rotVel.x * dt;
          item.mesh.rotation.y += item.rotVel.y * dt;
          item.mesh.rotation.z += item.rotVel.z * dt;

          item.vel.y -= 9.8 * dt; // gravity

          if (item.mesh.position.y <= -3.2) {
            item.mesh.position.y = -3.2;
            item.vel.set(0, 0, 0);
            item.rotVel.set(0, 0, 0);
          }
        });
      }

      // 4. Fallback swing monitor from streaming accelerometer
      if (role === "display" && peerConnection && peerConnection.open) {
        const ax = rawAccelRef.current.x;
        const ay = rawAccelRef.current.y;
        const az = rawAccelRef.current.z;
        const mag = Math.sqrt(ax * ax + ay * ay + az * az);
        if (mag > SWING_THRESHOLD) {
          handleSwing(mag, smoothedOrientationRef.current.gamma);
        }
      }

      // star Points rotation
      if (starPoints) {
        starPoints.rotation.y = - (smoothedOrientationRef.current.alpha * Math.PI) / 1200;
        starPoints.rotation.x = (smoothedOrientationRef.current.beta * Math.PI) / 2400;
      }

      // Dynamic shadow placement on pitch ground
      if (shadowPlane && phoneGroup) {
        shadowPlane.position.x = phoneGroup.position.x;
        shadowPlane.position.z = phoneGroup.position.z;
        const scaleFactor = Math.max(0.2, 1.0 - (phoneGroup.position.y - (-3.2)));
        shadowPlane.scale.set(scaleFactor, scaleFactor, scaleFactor);
      }

      renderer.render(scene, camera);
    };

    animate();

    // Keydown space swing / B bowl triggers for offline simulation mode
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        const simulatedPower = 17.5 + Math.random() * 8.0;
        const simulatedGamma = dragRef.current.rotY * (180 / Math.PI);
        handleSwing(simulatedPower, simulatedGamma);
      } else if (e.code === "KeyB") {
        e.preventDefault();
        triggerBowl();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    // Resize integration
    const handleResize = () => {
      if (!rendererRef.current || !cameraRef.current || !containerRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;

      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    // CLEANUP PIPELINE ON COMPONENT DESTRUCTION
    return () => {
      active = false;
      cancelAnimationFrame(animationId);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
      
      // Clean up meshes and geometries
      scene.remove(starPoints);
      starGeometry.dispose();
      starMaterial.dispose();
      starTexture.dispose();

      scene.remove(shadowPlane);
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();

      scene.remove(grass);
      grassGeo.dispose();
      grassMat.dispose();

      scene.remove(pitch);
      pitchGeo.dispose();
      pitchMat.dispose();

      scene.remove(rope);
      ropeGeo.dispose();
      ropeMat.dispose();

      scene.remove(wicketsGroup);
      stumpGeo.dispose();
      woodMat.dispose();
      bailGeo.dispose();

      scene.remove(ballMesh);
      ballGeo.dispose();
      ballMat.dispose();

      // Traverse children to free up GPU buffers
      phoneGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry) obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else if (obj.material) {
            obj.material.dispose();
          }
        }
      });
      
      renderer.dispose();
    };
  }, [appState, isSimulated]);

  // Pointer move dragging handlers for robust Desktop Emulator interactions
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSimulated) return;
    dragRef.current.isDragging = true;
    dragRef.current.startX = e.clientX;
    dragRef.current.startY = e.clientY;
    dragRef.current.lastInteractTime = performance.now();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.isDragging || !isSimulated) return;
    
    dragRef.current.lastInteractTime = performance.now();
    const deltaX = e.clientX - dragRef.current.startX;
    const deltaY = e.clientY - dragRef.current.startY;

    // Reset reference positions
    dragRef.current.startX = e.clientX;
    dragRef.current.startY = e.clientY;

    // Scale rotations to radian representation
    const rotScale = 0.007;
    dragRef.current.targetRotY += deltaX * rotScale;
    dragRef.current.targetRotX += deltaY * rotScale;

    // Clamp vertical tilt to prevent looking completely upside down under standard desktop dragging
    const limitTilt = Math.PI / 2.2;
    dragRef.current.targetRotX = Math.max(-limitTilt, Math.min(limitTilt, dragRef.current.targetRotX));
  };

  const handlePointerUp = () => {
    dragRef.current.isDragging = false;
  };

  return (
    <div className="relative w-full h-screen overflow-hidden bg-[#050508] select-none text-white font-sans">
      
      {/* ROLE SELECTION SCREEN */}
      {role === "unselected" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 z-50 bg-[#07070a]/95 backdrop-blur-md">
          <div className="absolute top-0 left-0 w-full h-full opacity-10 bg-[radial-gradient(#3b82f6_1.5px,transparent_1px)] [background-size:16px_16px] pointer-events-none" />
          
          <div className="relative max-w-md w-full p-8 border border-slate-800/80 rounded-2xl bg-slate-900/40 shadow-[0_0_50px_rgba(59,130,246,0.12)] text-center">
            
            <div className="relative flex items-center justify-center w-24 h-24 mx-auto mb-6 bg-blue-950/20 rounded-full border border-blue-500/30">
              <div className="absolute inset-2 border-2 border-dashed border-blue-400/40 rounded-full animate-[spin_10s_linear_infinite]" />
              <Rotate3d className="w-10 h-10 text-blue-400" />
            </div>

            <h1 className="font-display text-3xl font-bold tracking-tight text-white mb-2">
              PhoneMotion <span className="text-blue-500 font-mono">3D</span>
            </h1>
            
            <p className="text-slate-400 text-sm leading-relaxed mb-8">
              Select your device role. Host the display on your desktop, and use your phone as the wireless motion controller.
            </p>

            <div className="space-y-4">
              <button
                onClick={startDisplay}
                className="w-full flex items-center justify-center gap-3 py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-medium shadow-[0_0_20px_rgba(37,99,235,0.4)] transition-all duration-200 cursor-pointer"
              >
                <MonitorPlay className="w-5 h-5" />
                Launch as 3D Display
              </button>

              <div className="relative pt-2 pb-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-700/60"></div>
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-[#0e1017] px-2 text-slate-500">OR CONNECT DEVICE</span>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Enter 4-Digit Code"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value.toUpperCase())}
                  maxLength={4}
                  className="w-1/2 bg-slate-800 border border-slate-700 rounded-xl px-4 text-center font-mono font-bold text-white uppercase focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                <button
                  onClick={startController}
                  className={`w-1/2 flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-medium transition-all duration-200 ${targetId.length >= 4 ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)] cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}`}
                >
                  <SmartphoneNfc className="w-4 h-4" />
                  Connect
                </button>
              </div>

              <button
                onClick={handleLaunchDemo}
                className="w-full mt-4 flex items-center justify-center gap-3 py-3 px-6 rounded-xl bg-slate-850 hover:bg-slate-800 text-slate-300 font-medium border border-slate-700/60 hover:text-white transition-all duration-200 cursor-pointer"
              >
                <Monitor className="w-4 h-4" />
                Offline Simulator Demo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONTROLLER CONNECTING LOADING SCREEN */}
      {role === "controller" && appState === "landing" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 z-50 bg-[#050508]">
          <div className="absolute top-0 left-0 w-full h-full opacity-10 bg-[radial-gradient(#3b82f6_1.5px,transparent_1px)] [background-size:20px_20px] pointer-events-none" />
          
          <div className="relative max-w-md w-full p-8 border border-slate-800/80 rounded-2xl bg-slate-900/40 shadow-2xl text-center">
            {/* Spinning loading spinner */}
            <div className="relative w-20 h-20 mx-auto mb-6 flex items-center justify-center rounded-full bg-blue-950/20 border border-blue-500/30">
              <div className="absolute inset-1.5 border-2 border-dashed border-blue-400 border-t-transparent rounded-full animate-spin" />
              <Wifi className="w-8 h-8 text-blue-400 animate-pulse" />
            </div>

            <h2 className="text-xl font-bold text-white tracking-tight">
              Connecting to Display
            </h2>
            <p className="text-slate-400 text-xs font-mono mt-2 uppercase tracking-wide">
              Establishing P2P link with code: <span className="text-blue-400 font-bold">{targetId.toUpperCase()}</span>
            </p>
            
            <p className="text-slate-500 text-[11px] leading-relaxed mt-6">
              Please make sure the display screen is open on your desktop and showing the code.
            </p>

            <button
              onClick={() => {
                if (peerInstance.current) peerInstance.current.destroy();
                setRole("unselected");
                setAppState("landing");
                setPeerConnection(null);
              }}
              className="mt-6 py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-750 text-xs font-semibold text-slate-300 transition duration-200 cursor-pointer"
            >
              Cancel Connection
            </button>
          </div>
        </div>
      )}

      {/* OVERLAY FOR DESKTOP WAITING FOR CONNECTION */}
      {role === "display" && appState === "active" && !peerConnection && !isSimulated && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-40 bg-blue-950/80 border border-blue-500/50 backdrop-blur-xl px-8 py-5 rounded-2xl shadow-2xl text-center animate-pulse">
           <div className="flex justify-center mb-2"><Wifi className="w-6 h-6 text-blue-400"/></div>
           <div className="text-xs font-semibold text-blue-300 tracking-widest uppercase mb-1">Waiting for Mobile Controller</div>
           <div className="text-4xl font-mono font-bold text-white tracking-widest">{peerId || "...."}</div>
           <div className="text-xs text-blue-400 mt-2">Enter this code on your phone</div>
        </div>
      )}

      {/* OVERLAY FOR DESKTOP SHOWING REMOTE CALIBRATION PROGRESS */}
      {role === "display" && appState === "active" && peerConnection && displayCalStep !== "complete" && displayCalStep !== "idle" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-40 bg-[#050508]/90 backdrop-blur-md">
          <div className="absolute top-0 left-0 w-full h-full opacity-10 bg-[radial-gradient(#3b82f6_1.5px,transparent_1px)] [background-size:24px_24px] pointer-events-none" />
          
          <div className="max-w-md w-full p-8 border border-slate-850 rounded-2xl bg-slate-950/60 shadow-2xl text-center">
            <div className="relative flex items-center justify-center w-20 h-20 mx-auto mb-6 bg-blue-950/20 rounded-full border border-blue-500/30">
              <Compass className="w-9 h-9 text-blue-400 animate-pulse" />
            </div>

            <span className="px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-400 text-xs font-semibold tracking-wider uppercase inline-flex items-center gap-1.5 mb-4">
              <Smartphone className="w-3.5 h-3.5" />
              Remote Calibrating
            </span>

            <h2 className="font-display text-2xl font-bold tracking-tight text-white mb-2">
              {displayCalStep.startsWith("neutral") && "Aligning Center Offset"}
              {displayCalStep.startsWith("pitch") && "Aligning Pitch Range"}
              {displayCalStep.startsWith("roll") && "Aligning Roll Range"}
            </h2>

            <p className="text-slate-400 text-sm leading-relaxed mb-6">
              {displayCalStep === "neutral_wait" && "Please hold your phone upright facing the display..."}
              {displayCalStep === "neutral_sampling" && "Sampling neutral position values..."}
              {displayCalStep === "pitch_wait" && "Tilt your phone forward (top edge away from you)..."}
              {displayCalStep === "pitch_sampling" && "Sampling pitch values..."}
              {displayCalStep === "roll_wait" && "Tilt your phone to the left (rolling left)..."}
              {displayCalStep === "roll_sampling" && "Sampling roll values..."}
            </p>

            {/* Radial / Bar Progress indicator */}
            <div className="w-full bg-slate-800/80 h-2.5 rounded-full overflow-hidden relative">
              {displayCalStep.endsWith("_wait") && (
                <div 
                  className="bg-amber-500 h-full rounded-full transition-all duration-100 ease-out" 
                  style={{ width: `${(displayCountdown / 3) * 100}%` }}
                />
              )}
              {displayCalStep.endsWith("_sampling") && (
                <div 
                  className="bg-blue-500 h-full rounded-full transition-all duration-100 ease-out animate-pulse" 
                  style={{ width: `${displayCalProgress}%` }}
                />
              )}
            </div>
            
            <div className="flex justify-between items-center text-[10px] font-mono text-slate-500 mt-2">
              <span>{displayCalStep.endsWith("_wait") ? "WAITING FOR USER" : "SAMPLING VECTOR"}</span>
              <span>{displayCalStep.endsWith("_wait") ? `COUNTDOWN: ${displayCountdown}s` : `${displayCalProgress}%`}</span>
            </div>
          </div>
        </div>
      )}

      {/* 1.5. CALIBRATION PAGE */}
      {appState === "calibrating" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 z-50 bg-[#050508]">
          <div className="absolute top-0 left-0 w-full h-full opacity-[0.03] bg-[radial-gradient(#ffffff_1.5px,transparent_1px)] [background-size:24px_24px] pointer-events-none" />
          
          <div className="relative max-w-md w-full p-8 border border-slate-800/80 rounded-2xl bg-slate-900/25 shadow-[0_0_50px_rgba(59,130,246,0.08)] text-center">
            
            {/* Step Counter */}
            <div className="text-xs font-mono font-bold text-blue-500 uppercase tracking-widest mb-2">
              {calibrationStep.startsWith("neutral") && "Step 1 of 3: Center Offset"}
              {calibrationStep.startsWith("pitch") && "Step 2 of 3: Vertical Range"}
              {calibrationStep.startsWith("roll") && "Step 3 of 3: Horizontal Range"}
              {calibrationStep === "complete" && "All Steps Complete"}
            </div>

            <h2 className="font-display text-2xl font-bold tracking-tight text-white mb-2">
              {calibrationStep.startsWith("neutral") && "Neutral Orientation"}
              {calibrationStep.startsWith("pitch") && "Pitch Range"}
              {calibrationStep.startsWith("roll") && "Roll Range"}
              {calibrationStep === "complete" && "Calibration Complete!"}
            </h2>

            <p className="text-slate-400 text-sm leading-relaxed mb-8 h-12">
              {calibrationStep === "neutral_wait" && "Hold your phone naturally facing the display. Get ready to hold still."}
              {calibrationStep === "neutral_sampling" && "Recording baseline sensors. Hold extremely still..."}
              {calibrationStep === "pitch_wait" && "Now tilt the phone forward (towards the display) and keep it tilted."}
              {calibrationStep === "pitch_sampling" && "Capturing forward pitch values. Hold still..."}
              {calibrationStep === "roll_wait" && "Now tilt the phone to the left and keep it tilted."}
              {calibrationStep === "roll_sampling" && "Capturing left roll values. Hold still..."}
              {calibrationStep === "complete" && "Optimizing gyroscope and accelerometer scaling matrices."}
            </p>

            {/* Countdown / Progress Circle */}
            <div className="relative w-36 h-36 mx-auto mb-8 flex items-center justify-center">
              {/* Outer progress ring background */}
              <svg className="w-full h-full transform -rotate-90">
                <circle
                  cx="72"
                  cy="72"
                  r="64"
                  className="stroke-slate-800 fill-none"
                  strokeWidth="8"
                />
                {/* Active progress ring */}
                <circle
                  cx="72"
                  cy="72"
                  r="64"
                  className="stroke-blue-500 fill-none transition-all duration-100 ease-out"
                  strokeWidth="8"
                  strokeDasharray={2 * Math.PI * 64}
                  strokeDashoffset={2 * Math.PI * 64 * (1 - (calibrationStep.endsWith("_sampling") ? calibrationProgress / 100 : (calibrationStep.endsWith("_wait") ? countdown / 3 : 1)))}
                />
              </svg>

              {/* Inside circle display */}
              <div className="absolute flex flex-col items-center justify-center">
                {calibrationStep.endsWith("_wait") && (
                  <>
                    <span className="text-5xl font-bold font-mono text-white animate-ping">{countdown}</span>
                    <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider mt-1">Get Ready</span>
                  </>
                )}
                {calibrationStep.endsWith("_sampling") && (
                  <>
                    <span className="text-3xl font-bold font-mono text-blue-400">{calibrationProgress}%</span>
                    <span className="text-[9px] font-mono text-slate-500 uppercase tracking-widest mt-1">Sampling</span>
                  </>
                )}
                {calibrationStep === "complete" && (
                  <>
                    <Zap className="w-10 h-10 text-emerald-400 animate-pulse" />
                    <span className="text-[9px] font-mono text-emerald-500 uppercase tracking-widest mt-1">Applied</span>
                  </>
                )}
              </div>
            </div>

            {/* Micro Spark / Sensor trace details */}
            <div className="grid grid-cols-3 gap-2 text-center opacity-70">
              <div className="bg-slate-900/60 py-2.5 rounded-xl border border-slate-800/80">
                <div className="text-[9px] text-slate-500 font-mono">PITCH</div>
                <div className="text-xs font-mono text-blue-400 font-bold">{uiSensorData.beta.toFixed(1)}°</div>
              </div>
              <div className="bg-slate-900/60 py-2.5 rounded-xl border border-slate-800/80">
                <div className="text-[9px] text-slate-500 font-mono">ROLL</div>
                <div className="text-xs font-mono text-purple-400 font-bold">{uiSensorData.gamma.toFixed(1)}°</div>
              </div>
              <div className="bg-slate-900/60 py-2.5 rounded-xl border border-slate-800/80">
                <div className="text-[9px] text-slate-500 font-mono">YAW</div>
                <div className="text-xs font-mono text-emerald-400 font-bold">{uiSensorData.alpha.toFixed(1)}°</div>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* 2. THREE.JS VIEWPORT & MOUSE DRAG CONTAINER */}
      {appState === "active" && role !== "controller" && (
        <div 
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing z-0"
        >
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>
      )}

      {/* CONTROLLER DEDICATED REMOTE CONTROL UI */}
      {role === "controller" && appState === "active" && (
        <div className="absolute inset-0 flex flex-col items-center justify-between p-6 z-10 bg-[#06070d] overflow-y-auto">
          {/* Background grid */}
          <div className="absolute top-0 left-0 w-full h-full opacity-5 bg-[radial-gradient(#3b82f6_1.5px,transparent_1px)] [background-size:20px_20px] pointer-events-none" />
          
          <div className="w-full max-w-md flex flex-col gap-5 my-auto">
            {/* Header Status */}
            <div className="flex justify-between items-center bg-slate-900/40 border border-slate-800/80 rounded-2xl px-4 py-3 backdrop-blur-md">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">BAT_LINKED</span>
              </div>
              <span className="text-xs font-mono text-slate-400">ID: <span className="text-blue-400 font-bold">{targetId.toUpperCase()}</span></span>
            </div>

            {/* SYNCED SCOREBOARD CARD */}
            <div className="bg-gradient-to-br from-slate-900/90 to-blue-950/40 border border-blue-900/30 rounded-2xl p-5 shadow-2xl backdrop-blur-md relative overflow-hidden text-left">
              <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 rounded-full blur-3xl pointer-events-none" />
              <div className="text-[10px] font-mono text-blue-400 tracking-widest uppercase mb-1.5">Live Scoreboard</div>
              
              <div className="flex justify-between items-end">
                <div>
                  <div className="text-4xl font-bold font-mono tracking-tight text-white">
                    {score} <span className="text-slate-500 text-2xl font-light">/</span> {wickets}
                  </div>
                  <div className="text-xs font-mono text-slate-400 mt-1">
                    Overs: {Math.floor(ballsBowled / 6)}.{ballsBowled % 6}
                  </div>
                </div>
                
                <div className="text-right">
                  <div className={`text-xs font-bold font-mono uppercase px-2.5 py-1.5 rounded-lg border ${
                    statusText.includes("SIX") || statusText.includes("FOUR") ? "text-amber-400 bg-amber-400/10 border-amber-400/20" :
                    statusText.includes("OUT") ? "text-red-400 bg-red-400/10 border-red-400/20" : "text-emerald-400 bg-emerald-400/10 border-emerald-500/20"
                  }`}>
                    {statusText}
                  </div>
                </div>
              </div>
              
              {/* Ball history row */}
              <div className="flex gap-1.5 mt-4 pt-4 border-t border-slate-800/80">
                {lastBalls.map((outcome, idx) => (
                  <div 
                    key={idx} 
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold font-mono ${
                      outcome === "W" ? "bg-red-600 text-white" :
                      outcome === "•" ? "bg-slate-700 text-slate-300" :
                      outcome === "4" || outcome === "6" ? "bg-amber-500 text-slate-950" :
                      "bg-blue-900 text-blue-200"
                    }`}
                  >
                    {outcome}
                  </div>
                ))}
                {lastBalls.length === 0 && <span className="text-[10px] font-mono text-slate-500">Waiting for first ball...</span>}
              </div>
            </div>

            {/* BOWL DELIVERY TRIGGER BUTTON */}
            <button
              onClick={() => {
                if (peerConnection && peerConnection.open) {
                  peerConnection.send({ type: "bowl" });
                }
              }}
              disabled={statusText === "BOWLER RUNNING IN..." || statusText === "DELIVERY IN PROGRESS!"}
              className={`w-full flex flex-col items-center justify-center py-6 px-6 rounded-2xl border transition-all duration-200 ${
                statusText === "BOWLER RUNNING IN..." || statusText === "DELIVERY IN PROGRESS!"
                  ? "bg-slate-900/40 border-slate-800 text-slate-650 cursor-not-allowed"
                  : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white border-emerald-500/30 hover:border-emerald-400/50 shadow-[0_0_30px_rgba(16,185,129,0.25)] active:scale-[0.98] cursor-pointer"
              }`}
            >
              <Smartphone className={`w-8 h-8 mb-2 ${statusText === "DELIVERY IN PROGRESS!" ? "animate-bounce" : "animate-pulse"}`} />
              <span className="text-base font-bold uppercase tracking-widest">
                {statusText === "BOWLER RUNNING IN..." ? "Bowler Running In..." :
                 statusText === "DELIVERY IN PROGRESS!" ? "Ball in Flight! SWING!" : "Bowl Delivery"}
              </span>
              <span className="text-[10px] font-mono opacity-60 mt-1">TAP TO TRIGGER COMPUTER BOWLER</span>
            </button>

            {/* SWING POWER METER */}
            <div className="bg-slate-900/30 border border-slate-850 rounded-2xl p-4 text-left">
              <div className="flex justify-between items-center text-[10px] font-mono text-slate-500 tracking-wider mb-2">
                <span>SWING POWER METER</span>
                <span>MAX ACCEL SPIKE</span>
              </div>
              <div className="w-full bg-slate-800/60 h-4 rounded-full overflow-hidden relative border border-slate-800/80">
                <div 
                  style={{ width: `${Math.min(100, Math.max(0, ((lastSwingPower - 10) / 25) * 100))}%` }}
                  className={`h-full rounded-full transition-all duration-150 ease-out bg-gradient-to-r ${
                    lastSwingPower > 25 ? "from-amber-500 to-red-500" :
                    lastSwingPower > 16.5 ? "from-blue-500 to-emerald-500" : "from-slate-600 to-blue-600"
                  }`}
                />
                <div className="absolute inset-0 flex items-center justify-center text-[9px] font-mono font-bold text-white uppercase drop-shadow-md">
                  {lastSwingPower > 0 ? `${lastSwingPower.toFixed(2)} m/s²` : "SWING PHONE TO MEASURE"}
                </div>
              </div>
              <div className="flex justify-between text-[9px] font-mono text-slate-500 mt-1">
                <span>10.0 (Idle)</span>
                <span>16.5 (Threshold)</span>
                <span>35.0 (Max)</span>
              </div>
            </div>

            {/* Live bat tilt preview inside controller */}
            <div className="relative w-full py-2.5 flex items-center justify-center bg-[#0d0e14]/90 border border-slate-900 rounded-2xl p-4 text-left">
              <div 
                style={{ 
                  transform: `rotate(${-uiSensorData.gamma}deg) rotateX(${uiSensorData.beta}deg)`,
                  transformStyle: 'preserve-3d',
                  perspective: '600px'
                }}
                className="w-10 h-24 border border-slate-800 rounded-lg bg-gradient-to-b from-blue-600/20 to-purple-600/10 shadow-lg relative transition-transform duration-75 ease-out flex flex-col items-center justify-between p-1"
              >
                <div className="w-2 h-7 bg-blue-500 rounded-t mt-1" />
                <div className="w-3.5 h-14 bg-amber-200/90 rounded-b" />
              </div>
              <div className="text-left ml-5 flex-1">
                <div className="text-[10px] font-mono text-slate-500 tracking-wider">BAT TILT ANGLE</div>
                <div className="text-xs font-mono text-slate-350 font-semibold mt-1">Roll: {uiSensorData.gamma.toFixed(0)}°</div>
                <div className="text-xs font-mono text-slate-450">Pitch: {uiSensorData.beta.toFixed(0)}°</div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="w-full grid grid-cols-2 gap-3 mt-1">
              <button
                onClick={handleResetOrientation}
                className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-slate-900 border border-slate-850 hover:bg-slate-800 active:bg-slate-900 text-xs font-semibold text-blue-400 transition-all duration-200 cursor-pointer shadow-md"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Orientation
              </button>
              
              <button
                onClick={() => {
                  if (peerConnection) peerConnection.close();
                  if (peerInstance.current) peerInstance.current.destroy();
                  setRole("unselected");
                  setAppState("landing");
                  setPeerConnection(null);
                }}
                className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-red-950/30 border border-red-900/30 hover:bg-red-900/20 active:bg-red-950/40 text-xs font-semibold text-red-400 transition-all duration-200 cursor-pointer shadow-md"
              >
                <Wifi className="w-3.5 h-3.5 text-red-400/80" />
                Disconnect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. FLOATING ACTION PANEL & TITLE BLOCK */}
      {appState === "active" && role !== "controller" && (
        <div className="absolute top-4 left-4 z-10 pointer-events-none select-none max-w-xs md:max-w-md">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-900/60 border border-slate-850/65 backdrop-blur-md text-blue-400">
              <Smartphone className="w-5 h-5 animate-pulse" />
            </div>
            <div className="text-left">
              <h2 className="font-display font-bold text-lg md:text-xl tracking-tight leading-none text-white">
                PhoneMotion <span className="text-blue-500 font-mono">3D</span>
              </h2>
              <p className="text-[11px] font-mono text-slate-500 mt-1 uppercase tracking-wide">
                {isSimulated ? "🖥️ Desktop Simulator" : `⚡ IMU Bat Sensor Live [${deviceDetails}]`}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Action Buttons Top Right */}
      {appState === "active" && role !== "controller" && (
        <div className="absolute top-4 right-4 z-10 flex flex-col md:flex-row gap-2">
          
          <button
            id="reset-orientation-btn"
            onClick={handleResetOrientation}
            className="pointer-events-auto flex items-center justify-center gap-2 px-3 py-2 bg-slate-900/70 hover:bg-slate-850 active:bg-slate-800 text-xs text-blue-400 font-medium border border-blue-500/20 hover:border-blue-500/50 rounded-xl shadow-lg backdrop-blur-md transition-all duration-200 cursor-pointer"
            title="Reset to upright portrait viewing angle based on your current posture."
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Orientation</span>
          </button>

          {isSimulated && (
            <button
              id="auto-rotate-btn"
              onClick={() => setIsAutoRotating(!isAutoRotating)}
              className={`pointer-events-auto flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-xl border backdrop-blur-md transition-all duration-200 cursor-pointer shadow-lg ${
                isAutoRotating
                  ? "bg-blue-600/30 hover:bg-blue-600/40 text-blue-300 border-blue-500/40"
                  : "bg-slate-900/70 hover:bg-slate-850 text-slate-400 border-slate-700/60"
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isAutoRotating ? "animate-spin" : ""}`} />
              <span>{isAutoRotating ? "Auto Drift: ON" : "Auto Drift: OFF"}</span>
            </button>
          )}

          <button
            id="info-toggle-btn"
            onClick={() => setShowInfo(!showInfo)}
            className="pointer-events-auto flex items-center justify-center w-8 h-8 rounded-xl bg-slate-900/70 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 backdrop-blur-md transition-all duration-200 cursor-pointer shadow-lg"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* COMPASS ROSE COMPONENT (Top Right underneath button stack) */}
      {appState === "active" && role !== "controller" && (
        <div className="absolute top-18 right-4 z-10 pointer-events-none select-none bg-slate-950/40 border border-slate-900/60 backdrop-blur-md rounded-2xl p-3 flex flex-col items-center gap-1.5 shadow-xl">
          <div className="text-[10px] font-mono text-slate-500 tracking-wider">COMPASS</div>
          
          {/* Circular dial container */}
          <div className="relative w-16 h-16 rounded-full border border-slate-800 flex items-center justify-center bg-slate-950/70">
            {/* Dynamic rotating ring */}
            <div 
              style={{ transform: `rotate(${-uiSensorData.alpha}deg)` }}
              className="absolute w-full h-full flex items-center justify-center transition-transform duration-100 ease-out"
            >
              {/* Heading Letters */}
              <div className="absolute top-1 text-[10px] font-bold text-red-500">N</div>
              <div className="absolute right-1 text-[9px] font-bold text-slate-400">E</div>
              <div className="absolute bottom-1 text-[9px] font-bold text-slate-400">S</div>
              <div className="absolute left-1 text-[9px] font-bold text-slate-400">W</div>
              
              {/* Compass Needle Indicator */}
              <div className="absolute w-0.5 h-10 bg-gradient-to-b from-red-500 via-slate-400 to-slate-700/30 rounded-full" />
            </div>
            
            {/* Inner degree reading */}
            <div className="absolute text-[10px] font-mono font-bold text-white bg-slate-950 px-1 rounded">
              {Math.round(uiSensorData.alpha)}°
            </div>
          </div>
        </div>
      )}

      {/* 4. BROADCAST SCOREBOARD HUD & DIAGNOSTICS */}
      {appState === "active" && role !== "controller" && (
        <div className="absolute bottom-6 left-6 right-6 z-10 pointer-events-none flex flex-col gap-3 max-w-5xl mx-auto">
          
          {/* SIMULATOR INSTRUCTIONS GUIDE */}
          {isSimulated && (
            <div className="pointer-events-auto self-center bg-amber-500/10 border border-amber-500/30 backdrop-blur-md px-4 py-2 rounded-xl text-xs font-mono text-amber-400 flex items-center gap-2 select-none">
              <Info className="w-4 h-4 shrink-0 animate-pulse" />
              <span><strong>Simulator Controls:</strong> Press <kbd className="bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30 font-bold">Spacebar</kbd> to Swing Bat • Press <kbd className="bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30 font-bold">B</kbd> to Bowl • Drag mouse to position Bat</span>
            </div>
          )}

          {/* TELEMETRY DIAGNOSTICS (Expandable) */}
          {showDiagnostics && (
            <div className="pointer-events-auto border border-slate-800/80 bg-slate-950/80 backdrop-blur-md rounded-2xl p-4 shadow-xl grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Gyro Damping Dashboard Block */}
              <div className="text-left">
                <div className="flex items-center gap-2 mb-2">
                  <Activity className="w-4 h-4 text-blue-500" />
                  <span className="text-[11px] font-mono font-bold text-blue-400 tracking-wider uppercase">Active Telemetry Matrix</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-[#11131a]/60 border border-slate-850/60 rounded-xl p-2">
                    <div className="text-[9px] font-mono text-slate-500 uppercase">Alpha (Yaw)</div>
                    <div className="text-sm font-mono font-bold text-white">{uiSensorData.alpha.toFixed(1)}°</div>
                  </div>
                  <div className="bg-[#11131a]/60 border border-slate-850/60 rounded-xl p-2">
                    <div className="text-[9px] font-mono text-slate-500 uppercase">Beta (Pitch)</div>
                    <div className="text-sm font-mono font-bold text-slate-200">{uiSensorData.beta.toFixed(1)}°</div>
                  </div>
                  <div className="bg-[#11131a]/60 border border-slate-850/60 rounded-xl p-2">
                    <div className="text-[9px] font-mono text-slate-500 uppercase">Gamma (Roll)</div>
                    <div className="text-sm font-mono font-bold text-slate-200">{uiSensorData.gamma.toFixed(1)}°</div>
                  </div>
                </div>
              </div>

              {/* Accel Block */}
              <div className="text-left">
                <div className="flex items-center gap-1.5 mb-2 text-slate-400">
                  <Compass className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-widest">IMU Accelerometer Vector</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="bg-[#0b0c10] border border-slate-900 rounded-lg py-1.5 text-[11px]">
                    <div className="text-[8px] text-slate-650">Acc. X</div>
                    <div className="text-slate-350 font-semibold">{uiAccelData.x.toFixed(2)}</div>
                  </div>
                  <div className="bg-[#0b0c10] border border-slate-900 rounded-lg py-1.5 text-[11px]">
                    <div className="text-[8px] text-slate-650">Acc. Y</div>
                    <div className="text-slate-355 font-semibold">{uiAccelData.y.toFixed(2)}</div>
                  </div>
                  <div className="bg-[#0b0c10] border border-slate-900 rounded-lg py-1.5 text-[11px]">
                    <div className="text-[8px] text-slate-650">Acc. Z</div>
                    <div className="text-slate-355 font-semibold">{uiAccelData.z.toFixed(2)}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* MAIN BROADCAST SCOREBOARD HUD */}
          <div className="pointer-events-auto border border-blue-900/35 bg-slate-950/85 backdrop-blur-lg rounded-2xl shadow-[0_10px_40px_rgba(0,0,0,0.6)] flex flex-col md:flex-row items-center justify-between p-4 gap-4 relative overflow-hidden">
            <div className="absolute top-0 left-0 w-2 h-full bg-blue-600" />
            
            {/* Score & Match Detail Block */}
            <div className="flex items-center gap-4 pl-3 text-left">
              <div>
                <div className="text-[10px] font-mono text-blue-500 uppercase tracking-widest font-bold">PHONEMOTION 3D CRICKET</div>
                <div className="text-3xl font-bold font-mono tracking-tight text-white flex items-baseline gap-2 mt-0.5">
                  {score} <span className="text-slate-650 text-xl font-light">/</span> {wickets}
                  <span className="text-xs font-mono text-slate-400 font-normal ml-3">
                    OVERS: {Math.floor(ballsBowled / 6)}.{ballsBowled % 6}
                  </span>
                </div>
              </div>
            </div>

            {/* Broadcaster Commentary Center Alert Box */}
            <div className="flex-1 max-w-sm w-full text-center">
              <div className={`py-2 px-6 rounded-xl border font-display font-bold uppercase tracking-widest text-center text-sm md:text-base shadow-inner transition-all duration-300 ${
                statusText.includes("SIX") ? "bg-amber-500/10 border-amber-500/30 text-amber-400 animate-bounce" :
                statusText.includes("FOUR") ? "bg-amber-400/10 border-amber-400/25 text-amber-300 animate-pulse" :
                statusText.includes("OUT") ? "bg-red-650/15 border-red-500/35 text-red-500" :
                statusText.includes("RUNS") || statusText.includes("HIT") ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400" :
                "bg-slate-900/60 border-slate-800 text-slate-300"
              }`}>
                {statusText}
              </div>
            </div>

            {/* Ball-by-ball analysis strip + Diagnostic toggle */}
            <div className="flex items-center gap-4 pr-3">
              <div className="flex gap-1.5">
                {lastBalls.map((outcome, idx) => (
                  <div 
                    key={idx} 
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold font-mono border ${
                      outcome === "W" ? "bg-red-600 border-red-500 text-white" :
                      outcome === "•" ? "bg-slate-800 border-slate-700 text-slate-400" :
                      outcome === "4" || outcome === "6" ? "bg-amber-500 border-amber-400 text-slate-950" :
                      "bg-blue-900 border-blue-800 text-blue-200"
                    }`}
                  >
                    {outcome}
                  </div>
                ))}
                {lastBalls.length === 0 && (
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider self-center">Overs History Empty</span>
                )}
              </div>

              <div className="h-6 w-px bg-slate-850" />

              {/* Action buttons inside scoreboard: Bowl (for offline demo) and Diagnostics toggle */}
              <div className="flex gap-2">
                <button
                  onClick={triggerBowl}
                  disabled={statusText === "BOWLER RUNNING IN..." || statusText === "DELIVERY IN PROGRESS!"}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase transition-all duration-150 ${
                    statusText === "BOWLER RUNNING IN..." || statusText === "DELIVERY IN PROGRESS!"
                      ? "bg-slate-905 text-slate-650 border border-slate-850 cursor-not-allowed"
                      : "bg-blue-600 hover:bg-blue-500 border border-blue-500 text-white shadow-lg cursor-pointer"
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Bowl</span>
                </button>

                <button
                  onClick={() => setShowDiagnostics(!showDiagnostics)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase border transition-all duration-150 cursor-pointer ${
                    showDiagnostics 
                      ? "bg-slate-900 border-slate-800 text-blue-400" 
                      : "bg-slate-950 border-slate-900 text-slate-400 hover:bg-slate-900"
                  }`}
                >
                  Stats
                </button>
              </div>

            </div>

          </div>

        </div>
      )}

      {/* 5. HELPFUL DIAGNOSTIC MODAL */}
      {showInfo && (
        <div className="absolute inset-0 flex items-center justify-center p-4 z-45 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-950 border border-slate-850 rounded-2xl max-w-lg w-full p-6 text-slate-300 text-sm leading-relaxed shadow-2xl">
            <h3 className="text-xl font-display font-semibold text-white tracking-tight mb-4 flex items-center gap-2 text-left">
              <Zap className="w-5 h-5 text-blue-500 animate-pulse" />
              3D Cricket Game Guide & Rules
            </h3>

            <div className="space-y-3 font-sans text-xs text-left">
              <p>
                Welcome to PhoneMotion 3D Cricket! Swing your phone in real time like a physical bat to hit deliveries bowled by the computer.
              </p>
              
              <div className="space-y-2 pl-4 border-l-2 border-slate-800">
                <div>
                  <strong className="text-blue-400">How to Play:</strong> Tap the "Bowl Delivery" button on your phone. Watch the ball fly towards you. Physical swing triggers when accelerometer magnitude crosses <code className="bg-slate-900 px-1 py-0.5 rounded text-blue-355 font-mono">16.5 m/s²</code>.
                </div>
                <div>
                  <strong className="text-blue-400">Timing is Key:</strong> You must swing when the ball crosses the batsman crease (at the center of the pitch). Swing too early or late and you'll miss!
                </div>
                <div>
                  <strong className="text-blue-400">Bat Orientation:</strong> The direction of your hit depends on your phone tilt. Tilt your phone to the right (Roll &gt; 8°) to drive to the off-side. Tilt to the left (Roll &lt; -8°) for the leg-side.
                </div>
                <div>
                  <strong className="text-blue-400">Score & Boundaries:</strong> Launch the ball over the boundary rope for 6 runs (in the air) or 4 runs (rolling). Dot balls occur if you swing at a wide delivery and miss, or if timing is too late.
                </div>
                <div>
                  <strong className="text-blue-400">Wickets:</strong> If the delivery is straight and you miss or don't swing, your stumps will tumble and you will be Bowled Out!
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowInfo(false)}
              className="mt-6 w-full py-2.5 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-medium rounded-xl transition duration-200 cursor-pointer text-xs uppercase tracking-wider font-bold"
            >
              Back to Game
            </button>
          </div>
        </div>
      )}

      {/* 6. TOAST BOX DESKTOP NOTICE */}
      {showToast && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-[bounce_1s_ease_in_out]">
          <div className="bg-slate-900/90 border border-slate-800 text-[11px] font-mono text-blue-300 px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-sm flex items-center gap-2.5">
            <Zap className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>🖥️ Simulator Active: Press SPACEBAR to swing, B to bowl, or drag mouse to tilt bat!</span>
          </div>
        </div>
      )}
    </div>
  );
}
