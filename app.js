// === INIZIO SEZIONE 1: CONFIGURAZIONE E CARICAMENTO FIREBASE ===
const firebaseConfig = {
  apiKey: "AIzaSyBdiiRvriZU6t-4PE9f4eaLdCvsb-wlTno",
  authDomain: "speedclimbpro" + ".firebaseapp.com",
  projectId: "speedclimbpro",
  storageBucket: "speedclimbpro" + ".firebasestorage.app",
  messagingSenderId: "601409339011",
  appId: "1:601409339011:web:6c17aaa5f8fe86a75365b6"
};

let db = null;
let auth = null;
let isDemoMode = false;

(function initCloud() {
  const cdn = "https://www." + "gstatic.com" + "/firebasejs/10.8.0/";
  const chartUrl = "https://cdn." + "jsdelivr.net" + "/npm/chart.js";

  const sChart = document.createElement("script");
  sChart.src = chartUrl;
  document.head.appendChild(sChart);

  const s1 = document.createElement("script");
  s1.src = cdn + "firebase-app-compat.js";
  s1.onload = () => {
    const s2 = document.createElement("script");
    s2.src = cdn + "firebase-auth-compat.js";
    s2.onload = () => {
      const s3 = document.createElement("script");
      s3.src = cdn + "firebase-firestore-compat.js";
      s3.onload = () => {
        try {
          if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
          auth = firebase.auth();
          db = firebase.firestore();
          const btn = document.getElementById("btn-login");
          if (btn) btn.textContent = "ENTRA IN PALESTRA (CLOUD OK)";
        } catch (err) {
          document.getElementById("login-error").textContent = "Errore Firebase: " + err.message;
        }
      };
      document.head.appendChild(s3);
    };
    document.head.appendChild(s2);
  };
  s1.onerror = () => {
    document.getElementById("login-error").textContent = "Impossibile scaricare Firebase. Controlla la connessione internet.";
  };
  document.head.appendChild(s1);
})();
// === FINE SEZIONE 1: CONFIGURAZIONE E CARICAMENTO FIREBASE ===



// === INIZIO SEZIONE 2: UUID BLUETOOTH BLE (ESP32 & MOOFIT HW401) ===
const ESP_SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
const ESP_CHAR_TX_UUID = "beb5483e-36e1-4688-b7f5-ea07361b26a8"; // ESP -> WebApp
const ESP_CHAR_RX_UUID = "cba1d466-344c-4be3-ab3f-189f80dd7518"; // WebApp -> ESP

const HR_SERVICE_UUID  = 0x180D; // Standard BLE Heart Rate
const HR_CHAR_UUID     = 0x2A37;

let espDevice = null, espRxChar = null;
let hrDevice = null;
// === FINE SEZIONE 2: UUID BLUETOOTH BLE (ESP32 & MOOFIT HW401) ===

// === INIZIO SEZIONE 3: STATO GLOBALE APPLICAZIONE ===
let currentMode = "speed"; // "speed" | "react"
let isRunning = false;
let startTime = 0;
let timerInterval = null;
let hrrInterval = null;

let activeNodes = new Array();
let nodeBatteries = {};
let currentAthlete = null;
let athletesList = new Array();
let currentRunsHistory = new Array();

let liveBpm = 0;
let maxRunBpm = 0;
let splits = new Array();
let hitNodesInRun = new Set();

// Mappa Ufficiale 20 Prese Speed IFSC + Top (15.00 m)
const OFFICIAL_IFSC_HOLDS = [
  { name: "Presa 1", height: 1.88 },
  { name: "Presa 2", height: 2.38 },
  { name: "Presa 3", height: 2.95 },
  { name: "Presa 4", height: 3.55 },
  { name: "Presa 5", height: 4.18 },
  { name: "Presa 6", height: 4.82 },
  { name: "Presa 7", height: 5.45 },
  { name: "Presa 8", height: 6.08 },
  { name: "Presa 9", height: 6.72 },
  { name: "Presa 10", height: 7.35 },
  { name: "Presa 11", height: 7.98 },
  { name: "Presa 12", height: 8.62 },
  { name: "Presa 13", height: 9.25 },
  { name: "Presa 14", height: 9.88 },
  { name: "Presa 15", height: 10.52 },
  { name: "Presa 16", height: 11.15 },
  { name: "Presa 17", height: 11.78 },
  { name: "Presa 18", height: 12.42 },
  { name: "Presa 19", height: 12.95 },
  { name: "Presa 20", height: 13.46 },
  { name: "Top", height: 15.00 }
];

let altimeterEnabled = false;
let currentAltitude = 0.0;
let holdsMap = JSON.parse(localStorage.getItem("mst_holds_map") || "null") || JSON.parse(JSON.stringify(OFFICIAL_IFSC_HOLDS));
let triggeredHolds = new Set();
let liveHrTrace = new Array();

// Variabili Giochi Reattività
let reactTargetNode = null;
let reactTargetColor = "G";
let reactStepStartTime = 0;
let memorySequence = new Array();
let memoryUserIndex = 0;
let vsScores = { blue: 0, yellow: 0 };
let vsNodeBlue = null, vsNodeYellow = null;
// === FINE SEZIONE 3: STATO GLOBALE APPLICAZIONE ===


// === INIZIO SEZIONE 4: AUDIO SYNTH, VOCE & START ACUSTICO (FFT) ===
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playBeep(freq = 880, duration = 0.15, type = "sine") {
  if (audioCtx.state === "suspended") audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

let cachedItalianVoice = null;
function loadItalianVoice() {
  if (!("speechSynthesis" in window)) return;
  const voices = window.speechSynthesis.getVoices();
  cachedItalianVoice = voices.find(v => v.lang && v.lang.toLowerCase().includes("it")) || null;
}
if ("speechSynthesis" in window) {
  loadItalianVoice();
  window.speechSynthesis.onvoiceschanged = loadItalianVoice;
}

function speakItalian(text, force = false) {
  const toggleEl = document.getElementById("toggle-voice-call");
  const isEnabled = toggleEl ? toggleEl.checked : false;
  if (!force && !isEnabled) return;
  if (!("speechSynthesis" in window)) return;

  if (!cachedItalianVoice) loadItalianVoice();

  if (window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
  }

  setTimeout(() => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "it-IT";
    if (cachedItalianVoice) utter.voice = cachedItalianVoice;
    utter.volume = 1.0;
    utter.rate = 1.0;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  }, 60);
}

const voiceToggleEl = document.getElementById("toggle-voice-call");
if (voiceToggleEl) {
  voiceToggleEl.addEventListener("change", (e) => {
    if (e.target.checked) {
      speakItalian("Annuncio vocale attivo", true);
    } else if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  });
}

// Configurazione Start Acustico (Microfono Palestra)
let acousticStartEnabled = localStorage.getItem("mst_acoustic_enabled") === "1";
let acousticProfile = JSON.parse(localStorage.getItem("mst_acoustic_profile") || "null") || {
  f1: 440, f2: 440, f3: 880,
  dt12: 1.00, dt23: 1.00,
  calibrated: false
};

let micStream = null;
let micAnalyser = null;
let micRafId = null;
let isListeningAcousticStart = false;
let isLearningAcoustic = false;

function updateAcousticUI() {
  const tog = document.getElementById("toggle-acoustic-start");
  const st = document.getElementById("acoustic-calib-status");
  if (tog) tog.checked = acousticStartEnabled;
  if (st) {
    const tag = acousticProfile.calibrated ? "✅ Calibrato:" : "Default:";
    st.textContent = `${tag} ${Math.round(acousticProfile.f1)}→${Math.round(acousticProfile.f2)}→${Math.round(acousticProfile.f3)}Hz (${acousticProfile.dt12.toFixed(2)}s)`;
  }
}

const togAcousticEl = document.getElementById("toggle-acoustic-start");
if (togAcousticEl) {
  togAcousticEl.addEventListener("change", (e) => {
    acousticStartEnabled = e.target.checked;
    localStorage.setItem("mst_acoustic_enabled", acousticStartEnabled ? "1" : "0");
  });
}
async function ensureMicAnalyser() {
  if (audioCtx.state === "suspended") await audioCtx.resume();
  if (micAnalyser && micStream && micStream.active) return micAnalyser;

  micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    },
    video: false
  });
  const src = audioCtx.createMediaStreamSource(micStream);
  micAnalyser = audioCtx.createAnalyser();
  micAnalyser.fftSize = 2048;
  micAnalyser.smoothingTimeConstant = 0.25;
  src.connect(micAnalyser);
  return micAnalyser;
}

function stopAcousticMic() {
  isListeningAcousticStart = false;
  isLearningAcoustic = false;
  if (micRafId) {
    cancelAnimationFrame(micRafId);
    micRafId = null;
  }
  if (micStream) {
    micStream.getTracks().forEach(t => t.stop());
    micStream = null;
  }
  micAnalyser = null;
}

function readDominantTonePeak(analyser) {
  const bufLen = analyser.frequencyBinCount;
  const freqData = new Uint8Array(bufLen);
  analyser.getByteFrequencyData(freqData);

  const binHz = audioCtx.sampleRate / analyser.fftSize;
  const minBin = Math.max(2, Math.floor(300 / binHz));
  const maxBin = Math.min(bufLen - 3, Math.ceil(3500 / binHz));

  let peakVal = 0;
  let peakBin = 0;
  let energySum = 0;

  for (let i = minBin; i <= maxBin; i++) {
    const v = freqData[i];
    energySum += v;
    if (v > peakVal) {
      peakVal = v;
      peakBin = i;
    }
  }

  // Energia nei bin vicini (escluso il picco centrale +-1 bin): la musica/voce ha molta energia laterale, il beep no
  let sideEnergy = 0;
  let sideCount = 0;
  for (let i = Math.max(minBin, peakBin - 12); i <= Math.min(maxBin, peakBin + 12); i++) {
    if (Math.abs(i - peakBin) > 1) {
      sideEnergy += freqData[i];
      sideCount++;
    }
  }
  const avgSide = sideCount > 0 ? (sideEnergy / sideCount) : 0;
  const avgNoise = energySum / (maxBin - minBin + 1);

  const snr = peakVal - avgNoise;
  const purity = peakVal - avgSide; // > 85 solo per toni elettronici puri (beep), basso per voci/musica
  return { freq: peakBin * binHz, level: peakVal, snr, purity };
}

const btnLearnAcoustic = document.getElementById("btn-learn-acoustic");
if (btnLearnAcoustic) {
  btnLearnAcoustic.addEventListener("click", async () => {
    if (isLearningAcoustic) {
      stopAcousticMic();
      btnLearnAcoustic.textContent = "🎯 Impara Suono";
      return;
    }

    try {
      const analyser = await ensureMicAnalyser();
      isLearningAcoustic = true;
      btnLearnAcoustic.textContent = "⏹️ Ascolto (0/3)...";
      const stEl = document.getElementById("acoustic-calib-status");
      if (stEl) stEl.textContent = "🎙️ Fai partire il timer della palestra ora...";

      const detected = [];
      let lastTriggerMs = 0;
      let toneActive = false;
      const startLearnMs = performance.now();

      const learnLoop = () => {
        if (!isLearningAcoustic) return;
        const now = performance.now();
        if (now - startLearnMs > 12000) {
          stopAcousticMic();
          btnLearnAcoustic.textContent = "🎯 Impara Suono";
          updateAcousticUI();
          return alert("⏱️ Tempo scaduto: non sono stati rilevati 3 beep elettronici puri. Avvicina il telefono al cicalino del timer.");
        }

        const { freq, level, snr, purity } = readDominantTonePeak(analyser);
        const isPureBeepNow = (level > 155 && snr > 70 && purity > 80);

        if (!isPureBeepNow) {
          toneActive = false;
        } else if (!toneActive && (now - lastTriggerMs) > 450) {
          toneActive = true;
          lastTriggerMs = now;
          detected.push({ t: now / 1000, freq });
          btnLearnAcoustic.textContent = `⏹️ Ascolto (${detected.length}/3)...`;

          if (detected.length >= 3) {
            const dt12 = detected[1].t - detected[0].t;
            const dt23 = detected[2].t - detected[1].t;
            if (dt12 >= 0.45 && dt12 <= 2.2 && dt23 >= 0.45 && dt23 <= 2.2) {
              acousticProfile = {
                f1: detected[0].freq,
                f2: detected[1].freq,
                f3: detected[2].freq,
                dt12: parseFloat(dt12.toFixed(2)),
                dt23: parseFloat(dt23.toFixed(2)),
                calibrated: true
              };
              localStorage.setItem("mst_acoustic_profile", JSON.stringify(acousticProfile));
              acousticStartEnabled = true;
              localStorage.setItem("mst_acoustic_enabled", "1");
              stopAcousticMic();
              btnLearnAcoustic.textContent = "🎯 Impara Suono";
              updateAcousticUI();
              playBeep(880, 0.2);
              alert(`✅ Sequenza Palestra Memorizzata!\n• Beep 1: ${Math.round(acousticProfile.f1)} Hz\n• Beep 2: ${Math.round(acousticProfile.f2)} Hz (+${acousticProfile.dt12}s)\n• Beep 3 (VIA): ${Math.round(acousticProfile.f3)} Hz (+${acousticProfile.dt23}s)`);
              return;
            } else {
              detected.shift();
            }
          }
        }
        micRafId = requestAnimationFrame(learnLoop);
      };
      micRafId = requestAnimationFrame(learnLoop);
    } catch (err) {
      stopAcousticMic();
      alert("Impossibile accedere al microfono: " + err.message);
    }
  });
}

async function startAcousticStartListener() {
  const analyser = await ensureMicAnalyser();
  isListeningAcousticStart = true;

  document.getElementById("btn-start").classList.add("hidden");
  document.getElementById("running-controls").classList.remove("hidden");
  document.getElementById("main-clock").textContent = "00.000";
  document.getElementById("pb-diff").innerHTML = `<span style="color:#38bdf8">🎙️ In ascolto beep palestra (0/3)...</span>`;

  let step = 0;
  let lastBeepSec = 0;
  let wasSilentAfterBeep = true;

  // Tolleranza stretta +-45 Hz per ignorare note musicali vicine
  const isFreqMatch = (f, target) => Math.abs(f - target) <= 45;

  const listenLoop = () => {
    if (!isListeningAcousticStart) return;
    const nowSec = performance.now() / 1000;
    const { freq, level, snr, purity } = readDominantTonePeak(analyser);

    // Verifica che il segnale torni silenzioso tra un beep e l'altro (scarta musica continua)
    const isPureBeepNow = (level > 155 && snr > 70 && purity > 80);
    if (!isPureBeepNow) {
      wasSilentAfterBeep = true;
    }

    if (step === 1 && (nowSec - lastBeepSec) > (acousticProfile.dt12 + 0.18)) {
      step = 0;
      document.getElementById("pb-diff").innerHTML = `<span style="color:#38bdf8">🎙️ In ascolto beep palestra (0/3)...</span>`;
    } else if (step === 2 && (nowSec - lastBeepSec) > (acousticProfile.dt23 + 0.18)) {
      step = 0;
      document.getElementById("pb-diff").innerHTML = `<span style="color:#38bdf8">🎙️ In ascolto beep palestra (0/3)...</span>`;
    }

    if (isPureBeepNow && wasSilentAfterBeep && (nowSec - lastBeepSec) > 0.35) {
      if (step === 0 && isFreqMatch(freq, acousticProfile.f1)) {
        step = 1;
        lastBeepSec = nowSec;
        wasSilentAfterBeep = false;
        document.getElementById("pb-diff").innerHTML = `<span style="color:#facc15">🟡 Beep 1 rilevato (Pronti)...</span>`;
      } else if (step === 1 && isFreqMatch(freq, acousticProfile.f2) && Math.abs((nowSec - lastBeepSec) - acousticProfile.dt12) <= 0.12) {
        step = 2;
        lastBeepSec = nowSec;
        wasSilentAfterBeep = false;
        document.getElementById("pb-diff").innerHTML = `<span style="color:#fb923c">🟠 Beep 2 rilevato (Attenti)...</span>`;
      } else if (step === 2 && isFreqMatch(freq, acousticProfile.f3) && Math.abs((nowSec - lastBeepSec) - acousticProfile.dt23) <= 0.12) {
        stopAcousticMic();
        triggerInstantRunStartFromAcoustic();
        return;
      }
    }

    micRafId = requestAnimationFrame(listenLoop);
  };
  micRafId = requestAnimationFrame(listenLoop);
}

updateAcousticUI();

// === FINE SEZIONE 4: AUDIO SYNTH, VOCE & START ACUSTICO (FFT) ===



// === INIZIO SEZIONE 5: LOGIN E NAVIGAZIONE ===
let speedSubMode = "single"; // "single" | "sector_rep" | "challenge"
let platesEnabled = true;
let plateStartPressed = false;
let isWaitingFlyingStart = false;
let isCountingDownDelay = false;
let delayCountdownTimer = null;

function getActiveHarnessHeight() {
  if (currentAthlete && typeof currentAthlete.harnessHeight === "number") {
    return currentAthlete.harnessHeight;
  }
  return 1.05;
}

function getActiveTargetHr() {
  if (currentAthlete && typeof currentAthlete.targetHr === "number") {
    return currentAthlete.targetHr;
  }
  return 120;
}

document.getElementById("btn-login").addEventListener("click", async () => {
  if (!auth) {
    document.getElementById("login-error").textContent = "Configura prima Firebase in app.js oppure usa la Modalità Offline.";
    return;
  }
  try {
    await auth.signInAnonymously();
    enterApp();
  } catch (err) {
    document.getElementById("login-error").textContent = "Errore connessione Cloud: " + err.message;
  }
});

document.getElementById("btn-demo-mode").addEventListener("click", () => {
  isDemoMode = true;
  athletesList = new Array(
    { id: "demo1", name: "Marco Rossi (Demo)", birthYear: 2006, pb: 6.420, targetHr: 120, harnessHeight: 1.08, sectorStartM: 3.5, sectorEndM: 9.5 },
    { id: "demo2", name: "Giulia Bianchi (Demo)", birthYear: 2008, pb: 7.150, targetHr: 125, harnessHeight: 1.00, sectorStartM: 4.0, sectorEndM: 10.0 },
    { id: "demo3", name: "Luca Verdi (Demo)", birthYear: 2010, pb: 9.800, targetHr: 130, harnessHeight: 0.92, sectorStartM: 2.5, sectorEndM: 8.0 },
    { id: "demo4", name: "Sara Neri (Demo)", birthYear: 2007, pb: 7.900, targetHr: 120, harnessHeight: 1.03, sectorStartM: 3.0, sectorEndM: 9.0 }
  );
  enterApp();
});

document.getElementById("btn-logout").addEventListener("click", () => {
  if (auth && !isDemoMode) auth.signOut();
  location.reload();
});

function enterApp() {
  document.getElementById("login-screen").classList.remove("active");
  document.getElementById("app-screen").classList.add("active");
  renderNodesGrid();
  renderSettingsNodes();
  renderHoldsMap();
  renderRaceSectors();
  if (typeof initSectorRepDraggers === "function") initSectorRepDraggers();
  loadAthletes();
}

function switchBottomTab(tabId) {
  if (isRunning || isWaitingFlyingStart || isCountingDownDelay) return;
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tabId));
  document.querySelectorAll(".tab-content").forEach(t => t.classList.toggle("active", t.id === tabId));

  if (tabId === "tab-react") {
    currentMode = "react";
    renderNodesGrid();
  } else if (tabId === "tab-races") {
    currentMode = "speed";
    speedSubMode = "challenge";
    loadChampionshipLeaderboard();
    renderChallengeAthletesSelector();
  } else if (tabId === "tab-timer") {
    currentMode = "speed";
    if (speedSubMode === "challenge") speedSubMode = "single";
    renderNodesGrid();
  } else if (tabId === "tab-analysis") {
    if (typeof populateTelemetryRunSelectors === "function") populateTelemetryRunSelectors();
    if (typeof renderTelemetryView === "function") renderTelemetryView();
    updateHistoryView();
  }
}

document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => switchBottomTab(btn.dataset.tab));
});

const btnGoTimerRace = document.getElementById("btn-go-to-timer-race");
if (btnGoTimerRace) {
  btnGoTimerRace.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === "tab-timer"));
    document.querySelectorAll(".tab-content").forEach(t => t.classList.toggle("active", t.id === "tab-timer"));
    speedSubMode = "challenge";
    currentMode = "speed";
  });
}

document.getElementById("sub-telemetry-btn").addEventListener("click", () => {
  document.getElementById("sub-telemetry-btn").classList.add("active");
  document.getElementById("sub-history-btn").classList.remove("active");
  document.getElementById("analysis-telemetry-view").classList.remove("hidden");
  document.getElementById("analysis-history-view").classList.add("hidden");
  if (typeof renderTelemetryView === "function") renderTelemetryView();
});

document.getElementById("sub-history-btn").addEventListener("click", () => {
  document.getElementById("sub-history-btn").classList.add("active");
  document.getElementById("sub-telemetry-btn").classList.remove("active");
  document.getElementById("analysis-history-view").classList.remove("hidden");
  document.getElementById("analysis-telemetry-view").classList.add("hidden");
  updateHistoryView();
});

document.getElementById("mode-speed-btn").addEventListener("click", () => {
  if (isRunning || isWaitingFlyingStart || isCountingDownDelay) return;
  currentMode = "speed";
  speedSubMode = "single";
  document.getElementById("mode-speed-btn").classList.add("active");
  document.getElementById("mode-sector-rep-btn").classList.remove("active");
  document.getElementById("sector-rep-panel").classList.add("hidden");
  document.getElementById("save-panel").classList.add("hidden");
  document.getElementById("splits-table").closest(".card").classList.remove("hidden");
  if (platesEnabled) document.getElementById("plates-control-box").classList.remove("hidden");
});

document.getElementById("mode-sector-rep-btn").addEventListener("click", () => {
  if (isRunning || isWaitingFlyingStart || isCountingDownDelay) return;
  currentMode = "speed";
  speedSubMode = "sector_rep";
  document.getElementById("mode-sector-rep-btn").classList.add("active");
  document.getElementById("mode-speed-btn").classList.remove("active");
  document.getElementById("sector-rep-panel").classList.remove("hidden");
  document.getElementById("plates-control-box").classList.add("hidden");
  document.getElementById("save-panel").classList.add("hidden");
  document.getElementById("splits-table").closest(".card").classList.add("hidden");
  if (typeof syncAthleteSectorLines === "function") syncAthleteSectorLines();
});

document.getElementById("toggle-plates").addEventListener("change", (e) => {
  platesEnabled = e.target.checked;
  const box = document.getElementById("plates-control-box");
  if (platesEnabled && speedSubMode !== "sector_rep") {
    box.classList.remove("hidden");
  } else {
    box.classList.add("hidden");
  }
  sendEspCommand(platesEnabled ? "PLATES:1" : "PLATES:0");
});

document.getElementById("plate-start-type").addEventListener("change", (e) => {
  const isDelayed = e.target.value === "delayed";
  document.getElementById("plate-delay-sec").classList.toggle("hidden", !isDelayed);
});

document.getElementById("react-game-type").addEventListener("change", () => {
  if (typeof updateReactGameUI === "function") updateReactGameUI();
});


const btnToggleBmp = document.getElementById("btn-toggle-bmp");
if (btnToggleBmp) {
  btnToggleBmp.addEventListener("click", () => {
    altimeterEnabled = !altimeterEnabled;
    const txtEl = document.getElementById("bmp-badge-text");
    if (altimeterEnabled) {
      btnToggleBmp.classList.remove("disconnected");
      btnToggleBmp.classList.add("connected");
      const hInit = getActiveHarnessHeight();
      currentAltitude = hInit;
      if (txtEl) txtEl.textContent = hInit.toFixed(2) + "m";
    } else {
      btnToggleBmp.classList.remove("connected");
      btnToggleBmp.classList.add("disconnected");
      if (txtEl) txtEl.textContent = "Off";
    }
    sendEspCommand(altimeterEnabled ? "ALT:1" : "ALT:0");
  });
}
// === FINE SEZIONE 5: LOGIN E NAVIGAZIONE ===




// === INIZIO SEZIONE 6: CONNESSIONI BLUETOOTH BLE & WAKE LOCK SCHERMO ===
let respondedPongNodes = new Set();
let screenWakeLock = null;
let espTxChar = null;

async function enableScreenWakeLock() {
  if (!("wakeLock" in navigator)) return;
  try {
    if (screenWakeLock !== null && !screenWakeLock.released) return;
    screenWakeLock = await navigator.wakeLock.request("screen");
  } catch (err) {
    console.warn("WakeLock non disponibile:", err);
  }
}

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    enableScreenWakeLock();
    if (espDevice && !espDevice.gatt.connected) {
      await reconnectEspDevice(true);
    }
  }
});

function updateHrReadinessBar() {
  const btn = document.getElementById("btn-ble-hr");
  if (!btn) return;

  if (!hrDevice || !hrDevice.gatt.connected || !liveBpm || liveBpm <= 0) {
    btn.classList.remove("connected", "recovering");
    btn.classList.add("disconnected");
    return;
  }

  const targetHr = getActiveTargetHr();
  btn.classList.remove("disconnected");
  if (liveBpm <= targetHr) {
    btn.classList.remove("recovering");
    btn.classList.add("connected");
  } else {
    btn.classList.remove("connected");
    btn.classList.add("recovering");
  }
}

function updateFootBadgeUI(pressed) {
  plateStartPressed = pressed;
  const badge = document.getElementById("plate-foot-badge");
  if (!badge) return;
  if (pressed) {
    badge.className = "foot-badge ready";
    badge.textContent = "🦶 Pedana: PRONTA";
  } else {
    badge.className = "foot-badge free";
    badge.textContent = "🦶 Pedana: LIBERA";

    if (platesEnabled && currentMode === "speed" && expectedGoTimeMs > 0) {
      const diffSec = (performance.now() - expectedGoTimeMs) / 1000;
      if (diffSec < 0.100) {
        expectedGoTimeMs = 0;
        handleFalseStartFromPlate(diffSec);
      } else if (isRunning && splits.length === 0) {
        expectedGoTimeMs = 0;
        handleValidPlateReaction(diffSec);
      }
    }
  }
}

async function setupEspGattServices(device) {
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(ESP_SERVICE_UUID);
  espTxChar = await service.getCharacteristic(ESP_CHAR_TX_UUID);
  espRxChar = await service.getCharacteristic(ESP_CHAR_RX_UUID);

  await espTxChar.startNotifications();
  espTxChar.removeEventListener("characteristicvaluechanged", handleEspNotification);
  espTxChar.addEventListener("characteristicvaluechanged", handleEspNotification);

  const btn = document.getElementById("btn-ble-esp");
  if (btn) {
    btn.classList.remove("disconnected", "recovering");
    btn.classList.add("connected");
  }
  const stEl = document.getElementById("esp-status");
  if (stEl) stEl.textContent = "OK";

  bleWriteQueue = [];
  isWritingBle = false;
  await sendEspCommand(altimeterEnabled ? "ALT:1" : "ALT:0");
  await sendEspCommand(platesEnabled ? "PLATES:1" : "PLATES:0");
}

async function reconnectEspDevice(silent = false) {
  if (!espDevice) return;
  const btn = document.getElementById("btn-ble-esp");
  const stEl = document.getElementById("esp-status");
  if (btn) {
    btn.classList.remove("connected");
    btn.classList.add("recovering");
  }
  if (stEl) stEl.textContent = "...";

  try {
    await setupEspGattServices(espDevice);
  } catch (err) {
    espRxChar = null;
    if (btn) {
      btn.classList.remove("connected", "recovering");
      btn.classList.add("disconnected");
    }
    if (stEl) stEl.textContent = "Off";
    if (!silent) alert("⚠️ Connessione ESP32 persa dopo il blocco schermo. Tocca '🔵 ESP: Off' per ricollegare.");
  }
}

document.getElementById("btn-ble-esp").addEventListener("click", async () => {
  enableScreenWakeLock();
  try {
    if (espDevice && !espDevice.gatt.connected) {
      await reconnectEspDevice(false);
      if (espDevice.gatt.connected) return;
    }
    espDevice = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: "SpeedClimb" }],
      optionalServices: [ESP_SERVICE_UUID]
    });
    espDevice.addEventListener("gattserverdisconnected", () => {
      espRxChar = null;
      const btn = document.getElementById("btn-ble-esp");
      const stEl = document.getElementById("esp-status");
      if (btn) {
        btn.classList.remove("connected");
        btn.classList.add("recovering");
      }
      if (stEl) stEl.textContent = "Perso";
    });
    await setupEspGattServices(espDevice);
  } catch (err) {
    alert("Connessione ESP32 non riuscita: " + err.message);
  }
});
let bleWriteQueue = [];
let isWritingBle = false;

async function sendEspCommand(cmdStr) {
  if (!espRxChar) return;
  bleWriteQueue.push(cmdStr + "\n");
  if (isWritingBle) return;

  isWritingBle = true;
  while (bleWriteQueue.length > 0) {
    const nextCmd = bleWriteQueue.shift();
    try {
      const encoder = new TextEncoder();
      await espRxChar.writeValue(encoder.encode(nextCmd));
    } catch (e) {
      console.error("Errore invio comando BLE:", e);
    }
  }
  isWritingBle = false;
}

function handleEspNotification(event) {
  const decoder = new TextDecoder();
  const rawText = decoder.decode(event.target.value);
  
  const lines = rawText.split("\n");
  for (const line of lines) {
    const msg = line.trim();
    if (!msg) continue;

    if (msg.startsWith("PLATE_START:")) {
      updateFootBadgeUI(msg.split(":")[1] === "1");
    } else if (msg.startsWith("FALSE_START:")) {
      if (expectedGoTimeMs > 0) {
        const reactVal = parseFloat(msg.split(":")[1]);
        expectedGoTimeMs = 0;
        handleFalseStartFromPlate(reactVal);
      }
    } else if (msg.startsWith("REACT_START:")) {
      if (expectedGoTimeMs > 0) {
        const reactVal = parseFloat(msg.split(":")[1]);
        expectedGoTimeMs = 0;
        handleValidPlateReaction(reactVal);
      }
    } else if (msg === "FLYING_GO") {
      handleFlyingStartGo();
    } else if (msg === "FLYING_RESET") {
      handleFlyingStartReset();
    } else if (msg.startsWith("PLATE_TOP:")) {
      const exactTotal = parseFloat(msg.split(":")[1]);
      handlePlateTopHit(exactTotal);
    } else if (msg.startsWith("PONG:")) {
      const nodeId = parseInt(msg.split(":")[1]);
      if (!isNaN(nodeId)) {
        respondedPongNodes.add(nodeId);
        setNodeVisual(nodeId, "lit-green");
      }
    } else if (msg.startsWith("HIT:")) {
      const parts = msg.split(":");
      const nodeId = parseInt(parts[1]);
      const exactSplit = parts[2] ? parseFloat(parts[2]) : null;
      if (!isNaN(nodeId)) onSensorTriggered(nodeId, exactSplit);
    } else if (msg.startsWith("ALT:")) {
      const rawAlt = parseFloat(msg.split(":")[1]);
      const harnessH = getActiveHarnessHeight();
      currentAltitude = parseFloat((rawAlt + harnessH).toFixed(2));
      const bmpTxt = document.getElementById("bmp-badge-text");
      if (bmpTxt && altimeterEnabled) {
        const batSuffix = nodeBatteries[8] !== undefined ? ` 🔋${nodeBatteries[8]}%` : "";
        bmpTxt.textContent = `${currentAltitude.toFixed(2)}m${batSuffix}`;
      }
    } else if (msg.startsWith("ALT_DATA:")) {
      if (typeof ingestAltimeterBatch === "function") ingestAltimeterBatch(msg.substring(9));
    } else if (msg === "ALT_END") {
      if (typeof finalizeAltimeterBatch === "function") finalizeAltimeterBatch();
    } else if (msg.startsWith("BAT:")) {
      const parts = msg.split(":");
      const id = parseInt(parts[1]);
      const pct = parseInt(parts[2]);
      nodeBatteries[id] = pct;
      if (id === 8) {
        const bmpTxt = document.getElementById("bmp-badge-text");
        if (bmpTxt && altimeterEnabled) {
          bmpTxt.textContent = `${currentAltitude.toFixed(2)}m 🔋${pct}%`;
        }
      } else {
        renderNodesGrid();
      }
    } else if (msg.startsWith("TEST_RES:")) {
      if (typeof handleIncomingTestResult === "function") {
        handleIncomingTestResult(msg);
      }
    } else if (msg.startsWith("WIFI_LIST:")) {
      if (typeof populateWifiOtaNetworks === "function") {
        populateWifiOtaNetworks(msg.substring(10));
      }
    } else if (msg === "OTA_READY") {
      const stOta = document.getElementById("ota-status-msg");
      if (stOta) stOta.innerHTML = `<span style="color:#38bdf8;">✅ Schede in modalità Wi-Fi OTA! Ora carica dall'IDE Arduino.</span>`;
    }
  }
}



document.getElementById("btn-ble-hr").addEventListener("click", async () => {
  enableScreenWakeLock();
  try {
    hrDevice = await navigator.bluetooth.requestDevice({
      filters: [{ services: [HR_SERVICE_UUID] }]
    });
    hrDevice.addEventListener("gattserverdisconnected", () => {
      liveBpm = 0;
      const hrEl = document.getElementById("hr-live");
      if (hrEl) hrEl.textContent = "--";
      updateHrReadinessBar();
    });
    const server = await hrDevice.gatt.connect();
    const service = await server.getPrimaryService(HR_SERVICE_UUID);
    const char = await service.getCharacteristic(HR_CHAR_UUID);

    await char.startNotifications();
    char.addEventListener("characteristicvaluechanged", (e) => {
      const value = e.target.value;
      const flags = value.getUint8(0);
      const is16Bit = flags & 0x1;
      liveBpm = is16Bit ? value.getUint16(1, true) : value.getUint8(1);
      document.getElementById("hr-live").textContent = liveBpm;
      if (isRunning) {
        if (liveBpm > maxRunBpm) maxRunBpm = liveBpm;
        if (startTime > 0) {
          const tSec = parseFloat(((performance.now() - startTime) / 1000).toFixed(2));
          liveHrTrace.push({ t: tSec, bpm: liveBpm });
        }
      }
      updateHrReadinessBar();
    });

    updateHrReadinessBar();
  } catch (err) {
    alert("Connessione Fascia Cardio non riuscita: " + err.message);
  }
});
// === FINE SEZIONE 6: CONNESSIONI BLUETOOTH BLE & WAKE LOCK SCHERMO ===



// === INIZIO SEZIONE 7: LOGICA CRONOMETRO, SPEED PARETE E PIASTRE ===
let officialBeepAbort = false;
let expectedGoTimeMs = 0;
let altDumpTimeout = null;

function initHeartRateTraceAtStart() {
  liveHrTrace = new Array();
  if (liveBpm > 0) {
    liveHrTrace.push({ t: 0, bpm: liveBpm });
  }
}

const btnStartReact = document.getElementById("btn-start-react");
if (btnStartReact) {
  btnStartReact.addEventListener("click", async () => {
    if (activeNodes.length === 0) {
      return alert("Seleziona almeno un pulsante laser attivo in ⚙️ Impostazioni per i giochi di reattività!");
    }
    currentMode = "react";
    clearInterval(timerInterval);
    splits = new Array();
    hitNodesInRun.clear();
    maxRunBpm = liveBpm;
    renderSplitsTable();
    resetNodesVisual();

    if (espRxChar) {
      document.getElementById("react-status-text").textContent = "Verifica pulsanti...";
      respondedPongNodes.clear();
      await sendEspCommand("CHECK");
      await new Promise(r => setTimeout(r, 450));
      const missingNodes = activeNodes.filter(id => !respondedPongNodes.has(id));
      if (missingNodes.length > 0) {
        missingNodes.forEach(id => setNodeVisual(id, "lit-red"));
        playBeep(220, 0.3, "sawtooth");
        document.getElementById("react-status-text").textContent = "Errore connessione pulsanti!";
        return;
      }
    }

    btnStartReact.classList.add("hidden");
    const btnStopReact = document.getElementById("btn-stop-react");
    if (btnStopReact) btnStopReact.classList.remove("hidden");

    playBeep(880, 0.25);
    isRunning = true;
    startTime = performance.now();
    initHeartRateTraceAtStart();
    document.getElementById("react-status-text").textContent = "In corso...";
    startReactionGame();
  });
}

const btnStopReact = document.getElementById("btn-stop-react");
if (btnStopReact) {
  btnStopReact.addEventListener("click", () => {
    stopSession(false, false);
  });
}

document.getElementById("btn-start").addEventListener("click", async () => {
  currentMode = "speed";
  if (speedSubMode === "challenge" && !challengeState.active) {
    return alert("Configura i partecipanti e premi 'AVVIA GARA / QUALIFICHE' nel pannello Gare!");
  }

  const usePlates = (speedSubMode !== "sector_rep" && platesEnabled);

  clearInterval(timerInterval);
  clearInterval(hrrInterval);
  clearInterval(delayCountdownTimer);
  clearTimeout(altDumpTimeout);
  document.getElementById("hrr-badge").classList.add("hidden");
  document.getElementById("save-panel").classList.add("hidden");

  splits = new Array();
  telemetrySamples = new Array();
  hitNodesInRun.clear();
  triggeredHolds.clear();
  maxRunBpm = liveBpm;
  officialBeepAbort = false;
  expectedGoTimeMs = 0;
  renderSplitsTable();
  resetNodesVisual();

  if (espRxChar && activeNodes.length > 0) {
    document.getElementById("pb-diff").textContent = "Verifica pulsanti...";
    respondedPongNodes.clear();
    await sendEspCommand("CHECK");
    await new Promise(r => setTimeout(r, 450));

    const missingNodes = activeNodes.filter(id => !respondedPongNodes.has(id));
    if (missingNodes.length > 0) {
      missingNodes.forEach(id => setNodeVisual(id, "lit-red"));
      playBeep(220, 0.3, "sawtooth");
      document.getElementById("pb-diff").textContent = "Errore connessione pulsanti!";
      alert(`⚠️ Pulsanti non collegati: ${missingNodes.map(id => "P" + id).join(", ")}.\nControlla che siano accesi oppure disattivali in ⚙️ Impostazioni.`);
      return;
    }
  }
  if (speedSubMode === "sector_rep") {
    if (!altimeterEnabled && activeNodes.length < 2) {
      return alert("⚠️ Attiva almeno 2 pulsanti laser (oppure attiva BMP581) per usare Ripetizione Settore!");
    }
    document.getElementById("btn-start").classList.add("hidden");
    document.getElementById("running-controls").classList.remove("hidden");
    document.getElementById("main-clock").textContent = "00.000";

    isRunning = true;
    startTime = 0;
    playBeep(660, 0.15);

    if (altimeterEnabled) {
      sendEspCommand("ALT_ZERO");
      if (typeof startAutoVideoRecording === "function") startAutoVideoRecording();
    }

    activeNodes.forEach(id => {
      sendEspCommand(`LED:${id}:G`);
      setNodeVisual(id, "lit-green");
    });

    document.getElementById("pb-diff").innerHTML = altimeterEnabled
      ? `<span style="color:#38bdf8">📡 BMP581 pronto: sali e premi STOP in cima</span>`
      : `<span style="color:#facc15">⏳ PRONTO: tocca il 1° pulsante (Riga 1) per far partire il tempo!</span>`;
    return;
  }

  if (acousticStartEnabled) {
    try {
      await startAcousticStartListener();
    } catch (err) {
      alert("Impossibile avviare il microfono per Start Acustico: " + err.message);
    }
    return;
  }

  if (usePlates) {
    const startType = document.getElementById("plate-start-type").value;

    if (startType === "official") {
      if (!plateStartPressed) {
        playBeep(220, 0.35, "sawtooth");
        document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">⚠️ Posizionarsi in pedana!</span>`;
        return alert("⚠️ Posizionarsi in pedana!\nAppoggia il piede sulla Piastra di Start prima di avviare.");
      }
      await runOfficialIfscStartSequence(true);
    }
    else if (startType === "flying") {
      isWaitingFlyingStart = true;
      document.getElementById("btn-start").classList.add("hidden");
      document.getElementById("running-controls").classList.remove("hidden");
      document.getElementById("main-clock").textContent = "00.000";
      await sendEspCommand("ARM_FLYING");

      if (!plateStartPressed) {
        document.getElementById("pb-diff").innerHTML = `<span style="color:var(--warning)">⏳ Posizionarsi in pedana...</span>`;
      } else {
        document.getElementById("pb-diff").innerHTML = `<span class="pb-better">✅ Piede OK: stacca per partire!</span>`;
      }
    }
    else if (startType === "delayed") {
      let remSec = parseInt(document.getElementById("plate-delay-sec").value) || 8;
      isCountingDownDelay = true;
      document.getElementById("btn-start").classList.add("hidden");
      document.getElementById("running-controls").classList.remove("hidden");
      document.getElementById("pb-diff").textContent = `Posizionarsi in pedana (${remSec}s)...`;

      delayCountdownTimer = setInterval(async () => {
        remSec--;
        if (remSec > 0) {
          document.getElementById("pb-diff").textContent = `Posizionarsi in pedana (${remSec}s)...`;
          if (remSec <= 3) playBeep(520, 0.12);
        } else {
          clearInterval(delayCountdownTimer);
          isCountingDownDelay = false;

          if (!plateStartPressed) {
            playBeep(220, 0.4, "sawtooth");
            document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">⚠️ Posizionarsi in pedana! Partenza annullata</span>`;
            document.getElementById("btn-start").classList.remove("hidden");
            document.getElementById("running-controls").classList.add("hidden");
            return;
          }
          await runOfficialIfscStartSequence(true);
        }
      }, 1000);
    }
    return;
  }

  await runOfficialIfscStartSequence(false);
});

async function runOfficialIfscStartSequence(withPlates) {
  officialBeepAbort = false;
  document.getElementById("btn-start").classList.add("hidden");
  document.getElementById("running-controls").classList.remove("hidden");

  if (withPlates) {
    await sendEspCommand("ARM_OFFICIAL");
    expectedGoTimeMs = performance.now() + 2000;
  } else {
    expectedGoTimeMs = 0;
  }

  document.getElementById("pb-diff").textContent = "Pronti... (1)";
  playBeep(440, 0.2);
  await new Promise(r => setTimeout(r, 1000));
  if (officialBeepAbort) return;

  document.getElementById("pb-diff").textContent = "Attenti... (2)";
  playBeep(440, 0.2);
  await new Promise(r => setTimeout(r, 1000));
  if (officialBeepAbort) return;

  playBeep(880, 0.35);
  if (withPlates) await sendEspCommand("GO_BEEP");

  isRunning = true;
  startTime = performance.now();
  initHeartRateTraceAtStart();
  document.getElementById("pb-diff").textContent = "In corso...";

  if (altimeterEnabled) sendEspCommand("ALT_ZERO");
  if (typeof startAutoVideoRecording === "function") startAutoVideoRecording();

  activeNodes.forEach(id => {
    sendEspCommand(`LED:${id}:G`);
    setNodeVisual(id, "lit-green");
  });
  timerInterval = setInterval(updateStandardClock, 16);
}

function triggerInstantRunStartFromAcoustic() {
  isRunning = true;
  startTime = performance.now();
  initHeartRateTraceAtStart();
  document.getElementById("pb-diff").innerHTML = `<span class="pb-better">🎙️ VIA rilevato! Salita in corso...</span>`;

  if (altimeterEnabled) sendEspCommand("ALT_ZERO");
  if (typeof startAutoVideoRecording === "function") startAutoVideoRecording();

  activeNodes.forEach(id => {
    sendEspCommand(`LED:${id}:G`);
    setNodeVisual(id, "lit-green");
  });
  timerInterval = setInterval(updateStandardClock, 16);
}


function handleFalseStartFromPlate(reactSec) {
  officialBeepAbort = true;
  expectedGoTimeMs = 0;
  isRunning = false;
  clearInterval(timerInterval);
  sendEspCommand("DISARM_PLATES");
  sendEspCommand("ALL_OFF");
  resetNodesVisual();

  playBeep(180, 0.5, "sawtooth");
  document.getElementById("btn-start").classList.remove("hidden");
  document.getElementById("running-controls").classList.add("hidden");

  const formattedTime = (reactSec >= 0 ? "+" : "") + reactSec.toFixed(3);
  document.getElementById("main-clock").textContent = formattedTime;

  const labelText = reactSec < 0
    ? `❌ FALSA PARTENZA (Anticipo: ${formattedTime}s)`
    : `❌ FALSA PARTENZA (Reazione ${formattedTime}s < 0.100s)`;
  document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">${labelText}</span>`;

  splits = new Array({
    index: 1,
    label: "❌ Falsa Partenza",
    timeSec: reactSec,
    deltaSec: reactSec,
    bpm: liveBpm
  });
  renderSplitsTable();

  if (currentMode === "speed" && speedSubMode === "challenge" && challengeState.active) {
    const strictFs = document.getElementById("toggle-strict-fs") && document.getElementById("toggle-strict-fs").checked;
    if (strictFs) {
      handleChallengeFalseStart(reactSec);
    } else {
      alert("⚠️ Falsa partenza rilevata (Regola IFSC disattivata: l'atleta può ripetere la partenza).");
    }
  }
}

function handleValidPlateReaction(reactSec) {
  if (!isRunning) return;
  splits.unshift({
    index: 1,
    label: "🦶 Reazione Pedana Start",
    timeSec: reactSec,
    deltaSec: reactSec,
    bpm: liveBpm
  });
  splits.forEach((s, idx) => s.index = idx + 1);
  renderSplitsTable();
}

function handleFlyingStartGo() {
  if (!isWaitingFlyingStart && !isRunning) return;
  isWaitingFlyingStart = false;
  isRunning = true;
  startTime = performance.now();
  initHeartRateTraceAtStart();
  splits = new Array();
  hitNodesInRun.clear();
  triggeredHolds.clear();
  renderSplitsTable();

  document.getElementById("pb-diff").textContent = "⚡ Lanciata in corso...";
  if (altimeterEnabled) sendEspCommand("ALT_ZERO");
  if (typeof startAutoVideoRecording === "function") startAutoVideoRecording();

  activeNodes.forEach(id => {
    sendEspCommand(`LED:${id}:G`);
    setNodeVisual(id, "lit-green");
  });
  clearInterval(timerInterval);
  timerInterval = setInterval(updateStandardClock, 16);
}

function handleFlyingStartReset() {
  isRunning = false;
  isWaitingFlyingStart = true;
  clearInterval(timerInterval);
  resetNodesVisual();
  splits = new Array();
  hitNodesInRun.clear();
  triggeredHolds.clear();
  renderSplitsTable();

  if (typeof stopAutoVideoRecording === "function") stopAutoVideoRecording(false, 0);

  document.getElementById("main-clock").textContent = "00.000";
  document.getElementById("pb-diff").innerHTML = `<span class="pb-better">🔄 Reset! Piede OK: stacca per ripartire</span>`;
  playBeep(520, 0.1);
}

function handlePlateTopHit(exactTotalSec) {
  if (!isRunning) return;
  const validTotal = exactTotalSec > 0 ? exactTotalSec : ((performance.now() - startTime) / 1000);
  document.getElementById("main-clock").textContent = validTotal.toFixed(3);
  const prevTime = splits.length > 0 ? splits[splits.length - 1].timeSec : 0;
  splits.push({
    index: splits.length + 1,
    label: "🏁 PIASTRA TOP",
    timeSec: validTotal,
    deltaSec: Math.max(0, validTotal - prevTime),
    bpm: liveBpm
  });
  renderSplitsTable();
  if (altimeterEnabled) sendEspCommand("ALT_DUMP");
  stopSession(true, false);
}

document.getElementById("btn-stop").addEventListener("click", () => {
  if (typeof stopAcousticMic === "function") stopAcousticMic();
  const wasRunning = isRunning;
  officialBeepAbort = true;
  expectedGoTimeMs = 0;
  isWaitingFlyingStart = false;
  isCountingDownDelay = false;
  clearInterval(delayCountdownTimer);
  clearTimeout(altDumpTimeout);
  sendEspCommand("DISARM_PLATES");

  if (currentMode === "speed" && speedSubMode === "sector_rep") {
    if (altimeterEnabled) {
      document.getElementById("pb-diff").textContent = "⏳ Scarico dati dal BMP581...";
      sendEspCommand("ALT_DUMP");
      altDumpTimeout = setTimeout(() => {
        if (document.getElementById("pb-diff").textContent.includes("Scarico dati")) {
          document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">⚠️ Nessun dato ricevuto dal BMP581 (controlla che il Nodo 8 sia acceso)</span>`;
        }
      }, 3500);
    } else {
      document.getElementById("pb-diff").textContent = "Tentativo fermato";
    }
    stopSession(false, false);
    return;
  }

  if (wasRunning && currentMode === "speed" && (!platesEnabled || acousticStartEnabled)) {
    isRunning = false;
    clearInterval(timerInterval);
    const manualTime = (performance.now() - startTime) / 1000;
    document.getElementById("main-clock").textContent = manualTime.toFixed(3);

    const isValid = confirm(`⏱️ Tempo fermato a ${manualTime.toFixed(3)}s.\n\nPremi OK per registrare come SALITA VALIDA.\nPremi ANNULLA per scartare la prova.`);
    if (isValid) {
      const prevTime = splits.length > 0 ? splits[splits.length - 1].timeSec : 0;
      splits.push({
        index: splits.length + 1,
        label: "⏱️ Stop Manuale (Top)",
        timeSec: manualTime,
        deltaSec: Math.max(0, manualTime - prevTime),
        bpm: liveBpm
      });
      renderSplitsTable();
      if (altimeterEnabled) sendEspCommand("ALT_DUMP");
      stopSession(true, false);
    } else {
      document.getElementById("pb-diff").textContent = "Prova annullata";
      stopSession(false, false);
    }
  } else {
    stopSession(false, false);
  }
});

document.getElementById("btn-slip-penalty").addEventListener("click", () => {
  if (!isRunning) return;
  expectedGoTimeMs = 0;
  sendEspCommand("DISARM_PLATES");
  const elapsed = (performance.now() - startTime) / 1000;
  const extraPen = parseFloat(document.getElementById("slip-penalty-sec").value) || 0;
  const penaltyTime = elapsed + extraPen;

  document.getElementById("main-clock").textContent = penaltyTime.toFixed(3);
  splits.push({
    index: splits.length + 1,
    label: extraPen > 0 ? `⚠️ SCIVOLATA (+${extraPen.toFixed(1)}s)` : `⚠️ SCIVOLATA (Tempo fermo)`,
    timeSec: penaltyTime,
    deltaSec: penaltyTime,
    bpm: liveBpm
  });
  renderSplitsTable();
  if (altimeterEnabled) sendEspCommand("ALT_DUMP");
  stopSession(true, true);
});

function updateStandardClock() {
  const elapsed = (performance.now() - startTime) / 1000;
  const targetClock = currentMode === "react"
    ? document.getElementById("react-clock")
    : document.getElementById("main-clock");
  if (targetClock) targetClock.textContent = elapsed.toFixed(3);
}

function onSensorTriggered(nodeId, exactSplitSec = null) {
  if (!isRunning || !activeNodes.includes(nodeId)) return;
  const nowSec = exactSplitSec !== null ? exactSplitSec : ((performance.now() - startTime) / 1000);

  if (currentMode === "speed") {
    if (hitNodesInRun.has(nodeId)) return;
    hitNodesInRun.add(nodeId);
    playBeep(660, 0.1);
    setNodeVisual(nodeId, "hit");
    sendEspCommand(`LED:${nodeId}:O`);

    if (speedSubMode === "sector_rep" && !altimeterEnabled && activeNodes.length >= 2) {
      if (splits.length === 0) {
        startTime = performance.now();
        clearInterval(timerInterval);
        timerInterval = setInterval(updateStandardClock, 16);
        if (typeof startAutoVideoRecording === "function") startAutoVideoRecording();
        splits.push({ index: 1, label: `🟡 Riga 1 (Pulsante P${nodeId})`, timeSec: 0, deltaSec: 0, bpm: liveBpm });
        document.getElementById("pb-diff").innerHTML = `<span style="color:#22c55e">⏱️ Tempo avviato da P${nodeId}! Vai al 2° pulsante...</span>`;
      } else if (splits.length === 1) {
        clearInterval(timerInterval);
        const sectorDuration = parseFloat(Math.max(0.001, (performance.now() - startTime) / 1000).toFixed(3));
        if (typeof stopAutoVideoRecording === "function") stopAutoVideoRecording(true, sectorDuration);
        splits.push({ index: 2, label: `🟢 Riga 2 (Pulsante P${nodeId})`, timeSec: sectorDuration, deltaSec: sectorDuration, bpm: liveBpm });
        const distM = Math.max(0.1, activeSectorEndM - activeSectorStartM);
        const avgSpeedMs = distM / sectorDuration;
        document.getElementById("main-clock").textContent = sectorDuration.toFixed(3);
        document.getElementById("pb-diff").innerHTML = `<span class="pb-better">🎯 Tratto completato: ${sectorDuration.toFixed(3)}s (${avgSpeedMs.toFixed(2)} m/s)</span>`;
        if (typeof sectorRepHistory !== "undefined" && typeof renderSectorRepsTable === "function") {
          sectorRepHistory.push({ timeSec: sectorDuration, speedMs: avgSpeedMs, distM });
          renderSectorRepsTable();
        }
        isRunning = false;
        sendEspCommand("ALL_OFF");
        document.getElementById("btn-start").classList.remove("hidden");
        document.getElementById("running-controls").classList.add("hidden");
        playBeep(980, 0.35);
      }
      return;
    }

    const prevTime = splits.length > 0 ? splits[splits.length - 1].timeSec : 0;
    splits.push({ index: splits.length + 1, label: `Pulsante P${nodeId}`, timeSec: nowSec, deltaSec: Math.max(0, nowSec - prevTime), bpm: liveBpm });
    renderSplitsTable();

    if (!platesEnabled && hitNodesInRun.size >= activeNodes.length) {
      if (altimeterEnabled) sendEspCommand("ALT_DUMP");
      stopSession(true, false);
    }
  } else {
    handleReactionHit(nodeId, nowSec);
  }
}

function checkAltimeterHolds(alt) {
  const nowSec = (performance.now() - startTime) / 1000;
  holdsMap.forEach((hold, idx) => {
    if (!triggeredHolds.has(idx) && alt >= hold.height) {
      triggeredHolds.add(idx);
      const prevTime = splits.length > 0 ? splits[splits.length - 1].timeSec : 0;
      splits.push({ index: splits.length + 1, label: `📏 ${hold.name} (${hold.height}m)`, timeSec: nowSec, deltaSec: nowSec - prevTime, bpm: liveBpm });
      renderSplitsTable();
    }
  });
}
// === FINE SEZIONE 7: LOGICA CRONOMETRO, SPEED PARETE E PIASTRE ===



// === INIZIO SEZIONE 8: GIOCHI REATTIVITÀ 5x5, SEQUENZE EQUE & FLASH VISIVO ===
const REACT_GAME_DESCRIPTIONS = {
  classic: "Colpisci il pod verde il più velocemente possibile. Sequenza bilanciata: mai lo stesso pod due volte di fila e stesso numero di tocchi per ogni pod.",
  feint: "Colpisci solo quando il pod è VERDE. Se diventa ROSSO è una finta: non toccarlo e aspetta il prossimo (+1.0s di penalità se colpisci il rosso).",
  arrows: "Coordinazione mani: Freccia SINISTRA Blu = colpisci con mano SX; Freccia DESTRA Gialla = mano DX; Freccia SU Verde = due mani insieme.",
  oddone: "Visione periferica: si accendono tutti i pod con una Croce (X), tranne uno solo con il Cerchio (O). Individua e colpisci l'intruso!",
  flash: "Lampo visivo progressivo (da 800ms fino a 120ms): osserva quali pod lampeggiano (da 1 fino a 6) e colpiscili al buio appena si spengono!",
  numbers: "Velocità cognitiva: si accendono fino a 4 pod con i numeri 1, 2, 3, 4. Colpiscili in ordine crescente il più rapido possibile.",
  word: "Componi la parola: ad ogni step tutti i pod mostrano lettere diverse sulla matrice 5x5. Trova e colpisci la lettera evidenziata in ordine fino a completare la parola!",
  "1vs1": "Sfida diretta 30 secondi: il Giocatore 1 colpisce i pod BLU, il Giocatore 2 i pod GIALLI. Vince chi totalizza più tocchi!",
  memory: "Effetto Simon: osserva la sequenza di pod blu che si allunga di uno ad ogni livello e ripetila a memoria senza sbagliare."
};

function updateReactGameUI() {
  const sel = document.getElementById("react-game-type");
  if (!sel) return;
  const val = sel.value;
  const isVs = val === "1vs1";
  const isWord = val === "word";
  const hideTarget = isVs || val === "memory" || val === "flash" || isWord;

  const vsBoard = document.getElementById("vs-scoreboard");
  const stdDisp = document.getElementById("react-standard-display");
  const tgtRow = document.getElementById("react-target-row");
  const wordRow = document.getElementById("react-word-row");
  const descEl = document.getElementById("react-game-desc");

  if (vsBoard) vsBoard.classList.toggle("hidden", !isVs);
  if (stdDisp) stdDisp.classList.toggle("hidden", isVs);
  if (tgtRow) tgtRow.classList.toggle("hidden", hideTarget);
  if (wordRow) wordRow.classList.toggle("hidden", !isWord);
  if (descEl) descEl.textContent = REACT_GAME_DESCRIPTIONS[val] || "";
}

const reactSelectEl = document.getElementById("react-game-type");
if (reactSelectEl) {
  reactSelectEl.addEventListener("change", updateReactGameUI);
  updateReactGameUI();
}

let fairNodeDeck = [];
let fairDeckIndex = 0;
let lastGeneratedFairDeck = [];
let lastGeneratedGameType = "";
let useRepeatSequence = false;

function buildBalancedNodeSequence(nodes, totalSteps) {
  if (!nodes || nodes.length === 0) return [];
  if (nodes.length === 1) return new Array(totalSteps).fill(nodes[0]);

  const seq = [];
  let prev = null;
  while (seq.length < totalSteps) {
    let bag = [...nodes].sort(() => Math.random() - 0.5);
    if (prev !== null && bag[0] === prev) {
      const swapIdx = bag.findIndex(id => id !== prev);
      if (swapIdx > 0) {
        [bag[0], bag[swapIdx]] = [bag[swapIdx], bag[0]];
      }
    }
    for (const id of bag) {
      if (seq.length < totalSteps) {
        seq.push(id);
        prev = id;
      }
    }
  }
  return seq;
}

function getNextFairTargetNode() {
  if (fairDeckIndex < fairNodeDeck.length) {
    return fairNodeDeck[fairDeckIndex++];
  }
  const candidates = activeNodes.filter(id => id !== reactTargetNode);
  const pool = candidates.length > 0 ? candidates : activeNodes;
  return pool[Math.floor(Math.random() * pool.length)];
}

const btnRepeatReact = document.getElementById("btn-repeat-react");
if (btnRepeatReact) {
  btnRepeatReact.addEventListener("click", () => {
    useRepeatSequence = true;
    const startBtn = document.getElementById("btn-start-react");
    if (startBtn) startBtn.click();
  });
}

let arrowCurrentDir = null;
let numberOrderNodes = [];
let numberNextIndex = 0;
let targetWordChars = [];
let targetWordIndex = 0;

let flashLevel = 1;
let flashDurationMs = 800;
let flashTargetsSet = new Set();
let flashRemainingSet = new Set();
let isFlashingNow = false;
let flashTimerHandle = null;

function getSelectedWordArray() {
  const inputEl = document.getElementById("react-word-custom");
  let raw = inputEl ? inputEl.value : "SPEED";
  raw = (raw || "SPEED").toUpperCase().replace(/[^A-Z]/g, "");
  return raw.length > 0 ? raw.split("") : ["S", "P", "E", "E", "D"];
}


function startReactionGame() {
  const game = document.getElementById("react-game-type").value;
  const targetHits = parseInt(document.getElementById("react-target-hits").value) || 15;
  sendEspCommand("ALL_OFF");
  clearTimeout(flashTimerHandle);

  const repBtn = document.getElementById("btn-repeat-react");
  if (repBtn) repBtn.classList.add("hidden");

  if (game === "word") {
    targetWordChars = getSelectedWordArray();
    targetWordIndex = 0;
  }

  const stepsNeeded = game === "word" ? targetWordChars.length + 2 : targetHits + 10;
  if (useRepeatSequence && lastGeneratedGameType === game && lastGeneratedFairDeck.length > 0) {
    fairNodeDeck = [...lastGeneratedFairDeck];
  } else {
    fairNodeDeck = buildBalancedNodeSequence(activeNodes, stepsNeeded);
    lastGeneratedFairDeck = [...fairNodeDeck];
    lastGeneratedGameType = game;
  }
  fairDeckIndex = 0;
  useRepeatSequence = false;

  if (game === "classic" || game === "feint" || game === "arrows" || game === "oddone" || game === "word") {
    timerInterval = setInterval(updateStandardClock, 16);
    nextReactionStep();
  } else if (game === "flash") {
    timerInterval = setInterval(updateStandardClock, 16);
    flashLevel = 1;
    flashDurationMs = 800;
    nextFlashRound();
  } else if (game === "numbers") {
    timerInterval = setInterval(updateStandardClock, 16);
    nextNumberRound();
  } else if (game === "1vs1") {
    vsScores = { blue: 0, yellow: 0 };
    document.getElementById("score-blue").textContent = "0";
    document.getElementById("score-yellow").textContent = "0";
    spawn1vs1Target("blue");
    spawn1vs1Target("yellow");

    timerInterval = setInterval(() => {
      const rem = 30 - (performance.now() - startTime) / 1000;
      if (rem <= 0) {
        document.getElementById("vs-countdown").textContent = "0.0s";
        stopSession(true, false);
      } else {
        document.getElementById("vs-countdown").textContent = rem.toFixed(1) + "s";
      }
    }, 50);
  } else if (game === "memory") {
    timerInterval = setInterval(updateStandardClock, 16);
    memorySequence = [];
    nextMemoryRound();
  }
}

function nextReactionStep() {
  const game = document.getElementById("react-game-type").value;
  const targetHits = parseInt(document.getElementById("react-target-hits").value) || 15;

  if (game === "word") {
    if (targetWordIndex >= targetWordChars.length) return stopSession(true, false);
  } else if (splits.length >= targetHits) {
    return stopSession(true, false);
  }

  sendEspCommand("ALL_OFF");
  resetNodesVisual();

  const chosenNode = getNextFairTargetNode();
  reactTargetNode = chosenNode;
  reactStepStartTime = performance.now();

  if (game === "classic") {
    reactTargetColor = "G";
    sendEspCommand(`LED:${chosenNode}:G`);
    setNodeVisual(chosenNode, "lit-green");
  } else if (game === "feint") {
    const isGreen = Math.random() < 0.7;
    reactTargetColor = isGreen ? "G" : "R";
    sendEspCommand(`LED:${chosenNode}:${reactTargetColor}`);
    setNodeVisual(chosenNode, isGreen ? "lit-green" : "lit-red");

    if (!isGreen) {
      setTimeout(() => {
        if (isRunning && reactTargetNode === chosenNode && reactTargetColor === "R") {
          nextReactionStep();
        }
      }, 1200);
    }
  } else if (game === "arrows") {
    const dirs = [
      { code: "<", color: "B", cls: "lit-blue", label: "⬅️ Mano SX" },
      { code: ">", color: "Y", cls: "lit-yellow", label: "➡️ Mano DX" },
      { code: "^", color: "G", cls: "lit-green", label: "⬆️ Due Mani" }
    ];
    const pick = dirs[Math.floor(Math.random() * dirs.length)];
    arrowCurrentDir = pick;
    reactTargetColor = pick.color;
    sendEspCommand(`SHAPE:${chosenNode}:${pick.color}:${pick.code}`);
    setNodeVisual(chosenNode, pick.cls);
    document.getElementById("react-status-text").textContent = `${pick.label} su P${chosenNode}`;
  } else if (game === "oddone") {
    reactTargetColor = "G";
    sendEspCommand(`SHAPE:${chosenNode}:G:#`);
    setNodeVisual(chosenNode, "lit-green");

    activeNodes.filter(id => id !== chosenNode).forEach(otherId => {
      sendEspCommand(`SHAPE:${otherId}:Y:+`);
      setNodeVisual(otherId, "lit-yellow");
    });
    document.getElementById("react-status-text").textContent = "Trova il Cerchio Verde (O)!";
  } else if (game === "word") {
    const targetLetter = targetWordChars[targetWordIndex];
    reactTargetColor = "G";
    sendEspCommand(`SHAPE:${chosenNode}:G:${targetLetter}`);
    setNodeVisual(chosenNode, "lit-green");

    const progressHtml = targetWordChars.map((ch, idx) => {
      if (idx < targetWordIndex) return `<span style="color:#22c55e;">${ch}</span>`;
      if (idx === targetWordIndex) return `<span style="color:#facc15; text-decoration:underline; font-size:1.15rem;">[${ch}]</span>`;
      return `<span style="color:#64748b;">${ch}</span>`;
    }).join(" ");
    document.getElementById("react-status-text").innerHTML = `Cerca: ${progressHtml}`;

    const alphabetPool = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").filter(c => c !== targetLetter);
    const shuffledDecoys = alphabetPool.sort(() => Math.random() - 0.5);
    let dIdx = 0;
    activeNodes.filter(id => id !== chosenNode).forEach(otherId => {
      const decoyChar = shuffledDecoys[dIdx++ % shuffledDecoys.length];
      sendEspCommand(`SHAPE:${otherId}:B:${decoyChar}`);
      setNodeVisual(otherId, "lit-blue");
    });
  }
}

function nextFlashRound() {
  sendEspCommand("ALL_OFF");
  resetNodesVisual();
  clearTimeout(flashTimerHandle);

  const desiredCount = Math.min(6, activeNodes.length, Math.floor((flashLevel + 1) / 2));
  const shuffled = [...activeNodes].sort(() => Math.random() - 0.5).slice(0, desiredCount);

  flashTargetsSet = new Set(shuffled);
  flashRemainingSet = new Set(shuffled);
  isFlashingNow = true;

  document.getElementById("react-status-text").textContent = `Liv. ${flashLevel} • Flash ${flashDurationMs}ms (${desiredCount} pod)...`;

  shuffled.forEach(id => {
    sendEspCommand(`LED:${id}:G`);
    setNodeVisual(id, "lit-green");
  });

  flashTimerHandle = setTimeout(() => {
    if (!isRunning) return;
    isFlashingNow = false;
    resetNodesVisual();
    activeNodes.forEach(id => sendEspCommand(`LED:${id}:M`));
    reactStepStartTime = performance.now();
    document.getElementById("react-status-text").textContent = `Colpisci i ${desiredCount} pod illuminati!`;
  }, flashDurationMs);
}

function nextNumberRound() {
  const targetHits = parseInt(document.getElementById("react-target-hits").value) || 15;
  if (splits.length >= targetHits) return stopSession(true, false);

  sendEspCommand("ALL_OFF");
  resetNodesVisual();

  const count = Math.min(4, activeNodes.length);
  const shuffled = [...activeNodes].sort(() => Math.random() - 0.5).slice(0, count);
  numberOrderNodes = shuffled;
  numberNextIndex = 0;
  reactStepStartTime = performance.now();

  shuffled.forEach((id, idx) => {
    const numChar = String(idx + 1);
    sendEspCommand(`SHAPE:${id}:B:${numChar}`);
    setNodeVisual(id, "lit-blue");
  });
  document.getElementById("react-status-text").textContent = `Colpisci in ordine: 1 → ${count}`;
}

function spawn1vs1Target(player) {
  const prevNode = player === "blue" ? vsNodeBlue : vsNodeYellow;
  const available = activeNodes.filter(id => id !== vsNodeBlue && id !== vsNodeYellow);
  const noRepeat = available.filter(id => id !== prevNode);
  const pool = noRepeat.length > 0 ? noRepeat : (available.length > 0 ? available : activeNodes);
  const chosen = pool[Math.floor(Math.random() * pool.length)];

  if (player === "blue") {
    vsNodeBlue = chosen;
    sendEspCommand(`LED:${chosen}:B`);
    setNodeVisual(chosen, "lit-blue");
  } else {
    vsNodeYellow = chosen;
    sendEspCommand(`LED:${chosen}:Y`);
    setNodeVisual(chosen, "lit-yellow");
  }
}

let isShowingMemorySeq = false;
async function nextMemoryRound() {
  isShowingMemorySeq = true;
  memoryUserIndex = 0;
  sendEspCommand("ALL_OFF");
  resetNodesVisual();

  const nextNode = activeNodes[Math.floor(Math.random() * activeNodes.length)];
  memorySequence.push(nextNode);
  document.getElementById("react-status-text").textContent = `Livello ${memorySequence.length}: Osserva!`;

  for (const id of memorySequence) {
    await new Promise(r => setTimeout(r, 400));
    sendEspCommand(`LED:${id}:B`);
    setNodeVisual(id, "lit-blue");
    playBeep(520, 0.15);
    await new Promise(r => setTimeout(r, 450));
    sendEspCommand(`LED:${id}:O`);
    resetNodesVisual();
  }

  isShowingMemorySeq = false;
  activeNodes.forEach(id => sendEspCommand(`LED:${id}:M`));
  document.getElementById("react-status-text").textContent = "Tocca a te!";
}

function handleReactionHit(nodeId, nowSec) {
  const game = document.getElementById("react-game-type").value;

  if (game === "classic" || game === "feint") {
    if (nodeId !== reactTargetNode) return;
    const reactionTime = (performance.now() - reactStepStartTime) / 1000;

    if (reactTargetColor === "R") {
      playBeep(200, 0.3, "sawtooth");
      splits.push({
        index: splits.length + 1,
        label: `❌ FINTA P${nodeId} (+1s)`,
        timeSec: nowSec,
        deltaSec: reactionTime + 1.0,
        bpm: liveBpm
      });
    } else {
      playBeep(700, 0.08);
      splits.push({
        index: splits.length + 1,
        label: `⚡ Pod P${nodeId}`,
        timeSec: nowSec,
        deltaSec: reactionTime,
        bpm: liveBpm
      });
    }
    renderSplitsTable();
    nextReactionStep();

  } else if (game === "arrows") {
    if (nodeId !== reactTargetNode) return;
    const reactionTime = (performance.now() - reactStepStartTime) / 1000;
    const dirLabel = arrowCurrentDir ? arrowCurrentDir.label : "Freccia";
    playBeep(720, 0.08);
    splits.push({
      index: splits.length + 1,
      label: `${dirLabel} P${nodeId}`,
      timeSec: nowSec,
      deltaSec: reactionTime,
      bpm: liveBpm
    });
    renderSplitsTable();
    nextReactionStep();

  } else if (game === "oddone") {
    const reactionTime = (performance.now() - reactStepStartTime) / 1000;
    if (nodeId === reactTargetNode) {
      playBeep(750, 0.08);
      splits.push({
        index: splits.length + 1,
        label: `⭕ Intruso P${nodeId}`,
        timeSec: nowSec,
        deltaSec: reactionTime,
        bpm: liveBpm
      });
    } else {
      playBeep(200, 0.3, "sawtooth");
      splits.push({
        index: splits.length + 1,
        label: `❌ Croce P${nodeId} (+1s)`,
        timeSec: nowSec,
        deltaSec: reactionTime + 1.0,
        bpm: liveBpm
      });
    }
    renderSplitsTable();
    nextReactionStep();

  } else if (game === "word") {
    const reactionTime = (performance.now() - reactStepStartTime) / 1000;
    const expectedLetter = targetWordChars[targetWordIndex];

    if (nodeId === reactTargetNode) {
      playBeep(760, 0.08);
      splits.push({
        index: splits.length + 1,
        label: `🔤 Lettera "${expectedLetter}" (P${nodeId})`,
        timeSec: nowSec,
        deltaSec: reactionTime,
        bpm: liveBpm
      });
      targetWordIndex++;
      renderSplitsTable();
      nextReactionStep();
    } else {
      playBeep(200, 0.3, "sawtooth");
      splits.push({
        index: splits.length + 1,
        label: `❌ Lettera errata P${nodeId} (+1s)`,
        timeSec: nowSec,
        deltaSec: reactionTime + 1.0,
        bpm: liveBpm
      });
      renderSplitsTable();
      nextReactionStep();
    }


  } else if (game === "flash") {
    if (isFlashingNow) return;

    if (flashRemainingSet.has(nodeId)) {
      flashRemainingSet.delete(nodeId);
      playBeep(700, 0.08);
      setNodeVisual(nodeId, "lit-green");
      setTimeout(() => {
        if (isRunning && !isFlashingNow) {
          setNodeVisual(nodeId, "");
          sendEspCommand(`LED:${nodeId}:M`);
        }
      }, 220);

      if (flashRemainingSet.size === 0) {
        const roundTime = (performance.now() - reactStepStartTime) / 1000;
        const count = flashTargetsSet.size;
        splits.push({
          index: flashLevel,
          label: `📸 Liv.${flashLevel} (${flashDurationMs}ms • ${count} pod)`,
          timeSec: nowSec,
          deltaSec: roundTime,
          bpm: liveBpm
        });
        renderSplitsTable();

        flashLevel++;
        flashDurationMs = Math.max(120, Math.round(flashDurationMs * 0.84));
        setTimeout(() => nextFlashRound(), 450);
      }
    } else {
      playBeep(180, 0.4, "sawtooth");
      alert(`Errore! Hai raggiunto il Livello ${flashLevel} (Flash ${flashDurationMs}ms)`);
      stopSession(true, false);
    }

  } else if (game === "numbers") {
    const expectedId = numberOrderNodes[numberNextIndex];
    if (!expectedId) return;

    if (nodeId === expectedId) {
      playBeep(600 + numberNextIndex * 90, 0.08);
      sendEspCommand(`LED:${nodeId}:O`);
      setNodeVisual(nodeId, "hit");
      numberNextIndex++;

      if (numberNextIndex >= numberOrderNodes.length) {
        const seqDuration = (performance.now() - reactStepStartTime) / 1000;
        splits.push({
          index: splits.length + 1,
          label: `🔢 Sequenza 1→${numberOrderNodes.length}`,
          timeSec: nowSec,
          deltaSec: seqDuration,
          bpm: liveBpm
        });
        renderSplitsTable();
        setTimeout(() => nextNumberRound(), 250);
      }
    } else if (numberOrderNodes.includes(nodeId)) {
      playBeep(200, 0.3, "sawtooth");
      const errTime = (performance.now() - reactStepStartTime) / 1000;
      splits.push({
        index: splits.length + 1,
        label: `❌ Ordine errato P${nodeId} (+1s)`,
        timeSec: nowSec,
        deltaSec: errTime + 1.0,
        bpm: liveBpm
      });
      renderSplitsTable();
      nextNumberRound();
    }

  } else if (game === "1vs1") {
    if (nodeId === vsNodeBlue) {
      playBeep(600, 0.07);
      vsScores.blue++;
      document.getElementById("score-blue").textContent = vsScores.blue;
      sendEspCommand(`LED:${nodeId}:O`);
      setNodeVisual(nodeId, "");
      spawn1vs1Target("blue");
    } else if (nodeId === vsNodeYellow) {
      playBeep(800, 0.07);
      vsScores.yellow++;
      document.getElementById("score-yellow").textContent = vsScores.yellow;
      sendEspCommand(`LED:${nodeId}:O`);
      setNodeVisual(nodeId, "");
      spawn1vs1Target("yellow");
    }

  } else if (game === "memory") {
    if (isShowingMemorySeq) return;
    const expected = memorySequence[memoryUserIndex];
    if (nodeId === expected) {
      playBeep(660, 0.1);
      setNodeVisual(nodeId, "hit");
      setTimeout(() => {
        resetNodesVisual();
        if (isRunning && !isShowingMemorySeq) sendEspCommand(`LED:${nodeId}:M`);
      }, 250);

      memoryUserIndex++;
      if (memoryUserIndex >= memorySequence.length) {
        sendEspCommand("ALL_OFF");
        splits.push({
          index: memorySequence.length,
          label: `🧠 Sequenza ${memorySequence.length} completata`,
          timeSec: nowSec,
          deltaSec: nowSec,
          bpm: liveBpm
        });
        renderSplitsTable();
        setTimeout(() => nextMemoryRound(), 600);
      }
    } else {
      playBeep(180, 0.4, "sawtooth");
      alert(`Errore! Hai raggiunto il livello ${memorySequence.length - 1}`);
      stopSession(true, false);
    }
  }
}

function stopSession(completed, isSlipPenalty = false) {
  isRunning = false;
  clearInterval(timerInterval);
  clearTimeout(flashTimerHandle);
  sendEspCommand("ALL_OFF");
  document.getElementById("btn-start").classList.remove("hidden");
  document.getElementById("running-controls").classList.add("hidden");

  const btnStartReact = document.getElementById("btn-start-react");
  const btnStopReact = document.getElementById("btn-stop-react");
  const btnRepeat = document.getElementById("btn-repeat-react");
  if (btnStartReact) btnStartReact.classList.remove("hidden");
  if (btnStopReact) btnStopReact.classList.add("hidden");

  if (currentMode === "react") {
    const reactStatus = document.getElementById("react-status-text");
    if (reactStatus) reactStatus.textContent = completed ? "✅ Serie completata!" : "Test interrotto";
    if (completed) playBeep(980, 0.35);
    if (btnRepeat && lastGeneratedFairDeck.length > 0) btnRepeat.classList.remove("hidden");
    return;
  }

  if (currentMode === "speed" && speedSubMode === "sector_rep") {
    document.getElementById("save-panel").classList.add("hidden");
    if (!altimeterEnabled && typeof stopAutoVideoRecording === "function") {
      stopAutoVideoRecording(false, 0);
    }
    return;
  }

  const finalTime = parseFloat(document.getElementById("main-clock").textContent);

  if (typeof stopAutoVideoRecording === "function") {
    stopAutoVideoRecording(completed && splits.length > 0, finalTime);
  }

  if (completed && splits.length > 0) {
    playBeep(isSlipPenalty ? 250 : 980, 0.4);

    if (currentMode === "speed" && speedSubMode === "challenge" && challengeState.active) {
      recordChallengeRunResult(finalTime, isSlipPenalty);
      return;
    }

    document.getElementById("save-panel").classList.remove("hidden");
    const outcomeRadios = document.querySelectorAll('input[name="outcome"]');
    outcomeRadios.forEach(r => { if (r.value === (isSlipPenalty ? "Scivolata" : "Valida")) r.checked = true; });

    if (currentMode === "speed" && currentAthlete && currentAthlete.pb && !isSlipPenalty) {
      const diff = finalTime - currentAthlete.pb;
      const diffEl = document.getElementById("pb-diff");
      if (diff < 0) {
        diffEl.innerHTML = `<span class="pb-better">NUOVO RECORD! (${diff.toFixed(3)}s)</span>`;
      } else {
        diffEl.innerHTML = `<span class="pb-worse">+${diff.toFixed(3)}s dal PB</span>`;
      }
    } else if (isSlipPenalty) {
      document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">⚠️ Scivolata - Penalità assegnata</span>`;
    }

    if (liveBpm > 0) startHeartRateRecovery(liveBpm);
  }
}
function startHeartRateRecovery(peakBpm) {
  let sec = 60;
  const badge = document.getElementById("hrr-badge");
  badge.classList.remove("hidden");
  hrrInterval = setInterval(() => {
    sec--;
    document.getElementById("hrr-timer").textContent = sec + "s";
    document.getElementById("hrr-drop").textContent = Math.max(0, peakBpm - liveBpm);
    if (sec <= 0) clearInterval(hrrInterval);
  }, 1000);
}
// === FINE SEZIONE 8: GIOCHI REATTIVITÀ 5x5, SEQUENZE EQUE & FLASH VISIVO ===



// === INIZIO SEZIONE 9: AGGIORNAMENTO UI E IMPOSTAZIONI HARDWARE ===
let raceSectorsMap = JSON.parse(localStorage.getItem("mst_race_sectors") || "null") || [
  { name: "Partenza", height: 3.5 },
  { name: "Cambio Mano", height: 7.0 },
  { name: "Lancio Chiave", height: 11.0 },
  { name: "Finale Top", height: 15.0 }
];

function saveHoldsMapToStorage() {
  localStorage.setItem("mst_holds_map", JSON.stringify(holdsMap));
}

function saveRaceSectorsToStorage() {
  localStorage.setItem("mst_race_sectors", JSON.stringify(raceSectorsMap));
  if (typeof renderSectorsSetupPreview === "function") renderSectorsSetupPreview();
}

function renderRaceSectors() {
  const list = document.getElementById("race-sectors-list");
  if (!list) return;
  if (raceSectorsMap.length === 0) {
    list.innerHTML = `<p class="empty-msg">Nessun settore configurato. Aggiungine almeno 1.</p>`;
    return;
  }
  list.innerHTML = raceSectorsMap.map((s, i) => `
    <div class="history-item">
      <span><strong>S${i + 1} - ${s.name}</strong>: fino a ${s.height.toFixed(2)} m</span>
      <button class="btn btn-small btn-danger" onclick="removeRaceSector(${i})">X</button>
    </div>
  `).join("");
  if (typeof renderSectorsSetupPreview === "function") renderSectorsSetupPreview();
}

const btnReadLiveSector = document.getElementById("btn-read-live-sector");
if (btnReadLiveSector) {
  btnReadLiveSector.addEventListener("click", () => {
    if (!altimeterEnabled) return alert("Attiva prima il sensore BMP581 nella barra in alto!");
    const hInput = document.getElementById("new-sector-height");
    if (hInput) hInput.value = currentAltitude.toFixed(2);
  });
}

const btnAddSector = document.getElementById("btn-add-sector");
if (btnAddSector) {
  btnAddSector.addEventListener("click", () => {
    const nameEl = document.getElementById("new-sector-name");
    const heightEl = document.getElementById("new-sector-height");
    if (!nameEl || !heightEl) return;
    const name = nameEl.value.trim();
    const height = parseFloat(heightEl.value);
    if (!name || isNaN(height) || height <= 0) return alert("Inserisci nome e quota in metri valida!");
    raceSectorsMap.push({ name, height });
    raceSectorsMap.sort((a, b) => a.height - b.height);
    nameEl.value = "";
    heightEl.value = "";
    saveRaceSectorsToStorage();
    renderRaceSectors();
  });
}

window.removeRaceSector = (idx) => {
  raceSectorsMap.splice(idx, 1);
  saveRaceSectorsToStorage();
  renderRaceSectors();
};

function renderNodesGrid() {
  const gridId = currentMode === "react" ? "react-nodes-status-grid" : "nodes-status-grid";
  const grid = document.getElementById(gridId);
  if (!grid) return;

  if (activeNodes.length === 0) {
    grid.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }

  grid.classList.remove("hidden");
  grid.innerHTML = "";
  activeNodes.forEach(id => {
    const bat = nodeBatteries[id] !== undefined ? `🔋${nodeBatteries[id]}%` : "🔋--";
    grid.innerHTML += `<div id="node-pill-${id}" class="node-pill">P${id}<small>${bat}</small></div>`;
  });
}

function setNodeVisual(id, cls) {
  document.querySelectorAll(`#node-pill-${id}`).forEach(el => {
    el.className = "node-pill " + cls;
  });
}

function resetNodesVisual() {
  [2, 3, 4, 5, 6, 7].forEach(id => setNodeVisual(id, ""));
}

function renderSplitsTable() {
  const tbodyId = currentMode === "react" ? "react-splits-body" : "splits-body";
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  if (splits.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-msg">Nessun passaggio registrato</td></tr>`;
    return;
  }
  tbody.innerHTML = splits.map(s => `
    <tr>
      <td>${s.index}</td>
      <td>${s.label}</td>
      <td><strong>${s.timeSec.toFixed(3)}s</strong></td>
      <td>+${s.deltaSec.toFixed(3)}s</td>
      <td>${s.bpm || "--"}</td>
    </tr>
  `).join("");
}

function renderSettingsNodes() {
  const container = document.getElementById("active-nodes-config");
  if (!container) return;
  container.innerHTML = [2, 3, 4, 5, 6, 7].map(id => `
    <label>
      <input type="checkbox" value="${id}" ${activeNodes.includes(id) ? "checked" : ""} onchange="toggleActiveNode(${id}, this.checked)" />
      Pod P${id}
    </label>
  `).join("");
}

window.toggleActiveNode = (id, checked) => {
  if (checked && !activeNodes.includes(id)) activeNodes.push(id);
  if (!checked) activeNodes = activeNodes.filter(n => n !== id);
  activeNodes.sort();
  renderNodesGrid();
};

const distSliderEl = document.getElementById("dist-slider");
if (distSliderEl) {
  distSliderEl.addEventListener("input", (e) => {
    const vl = document.getElementById("dist-val");
    if (vl) vl.textContent = e.target.value + " mm";
  });
}

window.sendSensorDistance = (mm) => {
  const sl = document.getElementById("dist-slider");
  const vl = document.getElementById("dist-val");
  if (sl) sl.value = mm;
  if (vl) vl.textContent = mm + " mm";
  sendEspCommand(`DIST:${mm}`);
};
function renderHoldsMap() {
  const list = document.getElementById("holds-map-list");
  if (!list) return;
  list.innerHTML = holdsMap.map((h, i) => `
    <div class="history-item">
      <span><strong>${h.name}</strong></span>
      <div style="display:flex; align-items:center; gap:6px;">
        <input type="number" step="0.01" value="${h.height.toFixed(2)}" onchange="updateHoldHeight(${i}, this.value)" style="width:74px; padding:4px; margin:0; font-size:0.85rem; text-align:center;" />
        <span style="font-size:0.8rem;">m</span>
        <button class="btn btn-small btn-danger" onclick="removeHold(${i})">X</button>
      </div>
    </div>
  `).join("");
}

window.updateHoldHeight = (idx, val) => {
  const h = parseFloat(val);
  if (isNaN(h) || h <= 0) return;
  holdsMap[idx].height = parseFloat(h.toFixed(2));
  holdsMap.sort((a, b) => a.height - b.height);
  saveHoldsMapToStorage();
  renderHoldsMap();
};

const btnResetHoldsIfsc = document.getElementById("btn-reset-holds-ifsc");
if (btnResetHoldsIfsc) {
  btnResetHoldsIfsc.addEventListener("click", () => {
    if (!confirm("Ripristinare le 20 prese ufficiali IFSC + Top (15.00m)?")) return;
    holdsMap = JSON.parse(JSON.stringify(OFFICIAL_IFSC_HOLDS));
    saveHoldsMapToStorage();
    renderHoldsMap();
  });
}

const btnReadLiveAlt = document.getElementById("btn-read-live-alt");
if (btnReadLiveAlt) {
  btnReadLiveAlt.addEventListener("click", () => {
    if (!altimeterEnabled) return alert("Attiva prima il sensore BMP581 nella barra in alto!");
    document.getElementById("new-hold-height").value = currentAltitude.toFixed(2);
  });
}

const btnAddHold = document.getElementById("btn-add-hold");
if (btnAddHold) {
  btnAddHold.addEventListener("click", () => {
    const name = document.getElementById("new-hold-name").value.trim();
    const height = parseFloat(document.getElementById("new-hold-height").value);
    if (!name || isNaN(height)) return;
    holdsMap.push({ name, height: parseFloat(height.toFixed(2)) });
    holdsMap.sort((a, b) => a.height - b.height);
    document.getElementById("new-hold-name").value = "";
    document.getElementById("new-hold-height").value = "";
    saveHoldsMapToStorage();
    renderHoldsMap();
  });
}

window.removeHold = (idx) => {
  holdsMap.splice(idx, 1);
  saveHoldsMapToStorage();
  renderHoldsMap();
};

function renderManageAthletes() {
  const container = document.getElementById("manage-athletes-list");
  if (!container) return;

  if (athletesList.length === 0) {
    container.innerHTML = `<p class="empty-msg">Nessun atleta registrato.</p>`;
    return;
  }

  container.innerHTML = athletesList.map(a => `
    <div style="background:var(--bg-dark); border:1px solid var(--border); border-radius:10px; padding:10px; margin-bottom:10px;">
      <div class="form-row" style="margin-bottom:6px;">
        <input type="text" id="edit-name-${a.id}" value="${a.name}" placeholder="Nome" style="flex:2; padding:8px; font-size:0.9rem;" />
        <input type="number" id="edit-year-${a.id}" value="${a.birthYear || 2005}" placeholder="Anno" style="flex:1; padding:8px; font-size:0.9rem;" />
      </div>
      <div class="form-row">
        <input type="number" step="0.001" id="edit-pb-${a.id}" value="${a.pb ? a.pb.toFixed(3) : ""}" placeholder="PB (s)" style="flex:1; padding:8px; font-size:0.85rem;" title="Personal Best" />
        <input type="number" id="edit-hr-${a.id}" value="${a.targetHr || 120}" placeholder="BPM" style="flex:1; padding:8px; font-size:0.85rem;" title="Soglia BPM" />
        <input type="number" step="0.01" id="edit-harness-${a.id}" value="${(a.harnessHeight ?? 1.05).toFixed(2)}" placeholder="Imbr. m" style="flex:1; padding:8px; font-size:0.85rem;" title="Altezza Imbrago (m)" />
        <button class="btn btn-small btn-primary" onclick="saveEditedAthlete('${a.id}')">💾</button>
        <button class="btn btn-small btn-danger" onclick="deleteAthlete('${a.id}')">🗑️</button>
      </div>
    </div>
  `).join("");
}

window.saveEditedAthlete = async (id) => {
  const ath = athletesList.find(a => a.id === id);
  if (!ath) return;

  const newName = document.getElementById(`edit-name-${id}`).value.trim();
  const newYear = parseInt(document.getElementById(`edit-year-${id}`).value) || 2005;
  const pbRaw = parseFloat(document.getElementById(`edit-pb-${id}`).value);
  const newPb = (!isNaN(pbRaw) && pbRaw > 0) ? parseFloat(pbRaw.toFixed(3)) : null;
  const newHr = parseInt(document.getElementById(`edit-hr-${id}`).value) || 120;
  const harnessRaw = parseFloat(document.getElementById(`edit-harness-${id}`).value);
  const newHarness = (!isNaN(harnessRaw) && harnessRaw >= 0) ? parseFloat(harnessRaw.toFixed(2)) : 1.05;

  if (!newName) return alert("Il nome non può essere vuoto!");

  ath.name = newName;
  ath.birthYear = newYear;
  ath.pb = newPb;
  ath.targetHr = newHr;
  ath.harnessHeight = newHarness;

  if (!isDemoMode && db) {
    await db.collection("athletes").doc(id).update({
      name: newName,
      birthYear: newYear,
      pb: newPb,
      targetHr: newHr,
      harnessHeight: newHarness
    });
  }

  await loadAthletes();
  if (currentAthlete && currentAthlete.id === id) {
    document.getElementById("select-athlete").value = id;
    document.getElementById("select-athlete").dispatchEvent(new Event("change"));
  }
  alert(`Dati di ${newName} aggiornati!`);
};

window.deleteAthlete = async (id) => {
  const ath = athletesList.find(a => a.id === id);
  if (!ath) return;
  if (!confirm(`Vuoi davvero eliminare l'atleta "${ath.name}"?`)) return;

  if (!isDemoMode && db) {
    await db.collection("athletes").doc(id).delete();
  }

  athletesList = athletesList.filter(a => a.id !== id);
  if (currentAthlete && currentAthlete.id === id) {
    currentAthlete = null;
  }

  await loadAthletes();
  alert("Atleta eliminato.");
};
// === GESTIONE SCANSIONE WI-FI & AGGIORNAMENTO WIRELESS OTA ===
function populateWifiOtaNetworks(payload) {
  const sel = document.getElementById("select-wifi-ota");
  const st = document.getElementById("ota-status-msg");
  const btnScan = document.getElementById("btn-scan-wifi-ota");
  if (btnScan) btnScan.textContent = "🔍 Cerca Reti Wi-Fi";
  if (!sel) return;

  if (!payload || payload.trim().length === 0) {
    sel.innerHTML = `<option value="">Nessuna rete trovata</option>`;
    if (st) st.textContent = "Nessuna rete Wi-Fi rilevata intorno al Master.";
    return;
  }

  const items = payload.split("|");
  sel.innerHTML = items.map(item => {
    const cleanSsid = item.replace(/\s*\(-?\d+\s*dBm\)\s*$/, "").trim();
    return `<option value="${cleanSsid}">${item}</option>`;
  }).join("");

  if (st) st.innerHTML = `<span style="color:#22c55e;">✅ Trovate ${items.length} reti Wi-Fi. Seleziona e inserisci password.</span>`;
}

const btnScanWifiOta = document.getElementById("btn-scan-wifi-ota");
if (btnScanWifiOta) {
  btnScanWifiOta.addEventListener("click", async () => {
    if (!espRxChar) return alert("Connetti prima l'ESP32 Master in alto!");
    btnScanWifiOta.textContent = "⏳ Scansione...";
    const st = document.getElementById("ota-status-msg");
    if (st) st.textContent = "Ricerca reti Wi-Fi intorno al Master in corso...";
    await sendEspCommand("WIFI_SCAN");
  });
}

const btnStartWifiOta = document.getElementById("btn-start-wifi-ota");
if (btnStartWifiOta) {
  btnStartWifiOta.addEventListener("click", async () => {
    if (!espRxChar) return alert("Connetti prima l'ESP32 Master in alto!");
    const sel = document.getElementById("select-wifi-ota");
    const passEl = document.getElementById("input-wifi-ota-pass");
    const ssid = sel ? sel.value.trim() : "";
    const pass = passEl ? passEl.value : "";

    if (!ssid) return alert("Cerca e seleziona prima una rete Wi-Fi dal menu!");
    if (!confirm(`Avviare l'aggiornamento wireless OTA su tutte le schede accese tramite "${ssid}"?\n\nNota: per tornare all'allenamento dopo l'aggiornamento basterà riavviare le schede.`)) return;

    const st = document.getElementById("ota-status-msg");
    if (st) st.innerHTML = `<span style="color:#facc15;">📡 Invio credenziali Wi-Fi a Master, Nodo 8 e Pod...</span>`;
    await sendEspCommand(`OTA_START:${ssid}:${pass}`);
  });
}
// === FINE SEZIONE 9: AGGIORNAMENTO UI E IMPOSTAZIONI HARDWARE ===




// === INIZIO SEZIONE 10: FIREBASE CRUD, GRAFICI E CSV ===
let championshipCache = new Array();

async function loadAthletes() {
  if (!isDemoMode && db) {
    try {
      const snap = await db.collection("athletes").orderBy("name").get();
      athletesList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (err) {
      console.error("Errore scaricamento atleti Firebase:", err);
    }
  }
  const sel = document.getElementById("select-athlete");
  if (sel) {
    sel.innerHTML = `<option value="">-- Seleziona Atleta --</option>` +
      athletesList.map(a => `<option value="${a.id}">${a.name}</option>`).join("");
  }

  if (typeof renderChallengeAthletesSelector === "function") {
    renderChallengeAthletesSelector();
  }
  if (typeof renderManageAthletes === "function") {
    renderManageAthletes();
  }
}

document.getElementById("select-athlete").addEventListener("change", (e) => {
  currentAthlete = athletesList.find(a => a.id === e.target.value) || null;
  updateHrReadinessBar();

  if (altimeterEnabled) {
    const hInit = getActiveHarnessHeight();
    currentAltitude = hInit;
    const bmpTxt = document.getElementById("bmp-badge-text");
    if (bmpTxt) bmpTxt.textContent = hInit.toFixed(2) + "m";
  }

  if (typeof syncAthleteSectorLines === "function") {
    syncAthleteSectorLines();
  }

  loadAthleteHistory();
});

document.getElementById("btn-new-athlete").addEventListener("click", () => {
  document.getElementById("modal-athlete").classList.remove("hidden");
});
document.getElementById("btn-cancel-athlete").addEventListener("click", () => {
  document.getElementById("modal-athlete").classList.add("hidden");
});

document.getElementById("btn-confirm-athlete").addEventListener("click", async () => {
  const name = document.getElementById("new-athlete-name").value.trim();
  const birthYear = parseInt(document.getElementById("new-athlete-year").value) || 2005;
  const pbRaw = parseFloat(document.getElementById("new-athlete-pb").value);
  const pb = (!isNaN(pbRaw) && pbRaw > 0) ? parseFloat(pbRaw.toFixed(3)) : null;
  const targetHr = parseInt(document.getElementById("new-athlete-target-hr").value) || 120;
  const harnessRaw = parseFloat(document.getElementById("new-athlete-harness")?.value);
  const harnessHeight = (!isNaN(harnessRaw) && harnessRaw >= 0) ? parseFloat(harnessRaw.toFixed(2)) : 1.05;
  if (!name) return;

  const newAth = {
    name,
    birthYear,
    pb,
    targetHr,
    harnessHeight,
    sectorStartM: 3.5,
    sectorEndM: 9.5,
    champPoints: 0,
    champWins: 0,
    champPodiums: 0
  };
  if (!isDemoMode && db) {
    const docRef = await db.collection("athletes").add(newAth);
    newAth.id = docRef.id;
  } else {
    newAth.id = "demo_" + Date.now();
  }
  athletesList.push(newAth);
  await loadAthletes();
  document.getElementById("select-athlete").value = newAth.id;
  currentAthlete = newAth;
  updateHrReadinessBar();
  if (typeof syncAthleteSectorLines === "function") syncAthleteSectorLines();

  document.getElementById("new-athlete-name").value = "";
  document.getElementById("new-athlete-year").value = "";
  document.getElementById("new-athlete-pb").value = "";
  document.getElementById("modal-athlete").classList.add("hidden");
});

document.getElementById("btn-save-run").addEventListener("click", async () => {
  if (!currentAthlete) return alert("Seleziona prima un atleta!");
  const totalTime = parseFloat(document.getElementById("main-clock").textContent);
  const outcome = document.querySelector('input[name="outcome"]:checked').value;
  const notes = document.getElementById("run-notes").value.trim();

  const runData = {
    id: "run_" + Date.now(),
    athleteId: currentAthlete.id,
    athleteName: currentAthlete.name,
    mode: currentMode,
    totalTime,
    outcome,
    notes,
    maxBpm: maxRunBpm,
    splits,
    telemetry: typeof telemetrySamples !== "undefined" ? telemetrySamples.map(s => ({ t: s.t, h: s.h, v: s.v })) : [],
    hrTrace: typeof liveHrTrace !== "undefined" ? [...liveHrTrace] : [],
    timestamp: new Date().toISOString()
  };

  if (!isDemoMode && db) {
    const docRef = await db.collection("runs").add(runData);
    runData.id = docRef.id;
    if (currentMode === "speed" && outcome === "Valida" && (!currentAthlete.pb || totalTime < currentAthlete.pb)) {
      currentAthlete.pb = totalTime;
      await db.collection("athletes").doc(currentAthlete.id).update({ pb: totalTime });
      if (typeof renderManageAthletes === "function") renderManageAthletes();
    }
  } else {
    currentRunsHistory.unshift(runData);
  }

  alert("Prova salvata con successo!");
  document.getElementById("save-panel").classList.add("hidden");
  document.getElementById("run-notes").value = "";
  loadAthleteHistory();
});


async function loadChampionshipLeaderboard() {
  const tbody = document.getElementById("championship-body");
  if (!tbody) return;

  if (!isDemoMode && db) {
    const snap = await db.collection("athletes").get();
    athletesList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }

  const ranked = [...athletesList]
    .filter(a => (a.champPoints || 0) > 0)
    .sort((a, b) => (b.champPoints || 0) - (a.champPoints || 0) || (b.champWins || 0) - (a.champWins || 0));

  if (ranked.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-msg">Nessuna gara salvata nel campionato.</td></tr>`;
    return;
  }

  tbody.innerHTML = ranked.map((a, idx) => {
    const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}°`;
    return `
      <tr>
        <td><strong>${medal}</strong></td>
        <td><strong>${a.name}</strong></td>
        <td>${a.champWins || 0}</td>
        <td>${a.champPodiums || 0}</td>
        <td><strong style="color:var(--primary)">${a.champPoints || 0} pt</strong></td>
      </tr>
    `;
  }).join("");
}

const btnRefreshChamp = document.getElementById("btn-refresh-champ");
if (btnRefreshChamp) btnRefreshChamp.addEventListener("click", loadChampionshipLeaderboard);

async function loadAthleteHistory() {
  if (!currentAthlete) return;
  if (!isDemoMode && db) {
    try {
      const snap = await db.collection("runs")
        .where("athleteId", "==", currentAthlete.id)
        .limit(60)
        .get();
      currentRunsHistory = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    } catch (err) {
      console.error("Errore lettura storico:", err);
    }
  }
  if (typeof populateTelemetryRunSelectors === "function") populateTelemetryRunSelectors();
  updateHistoryView();
}

let perfChart = null;
function updateHistoryView() {
  const listEl = document.getElementById("history-list");
  if (!listEl) return;
  if (currentRunsHistory.length === 0) {
    listEl.innerHTML = `<p class="empty-msg">Nessuna prova salvata per questo atleta.</p>`;
    document.getElementById("kpi-best").textContent = "--.---s";
    document.getElementById("kpi-avg").textContent = "--.---s";
    document.getElementById("kpi-max-hr").textContent = "-- bpm";
    return;
  }

  const validSpeed = currentRunsHistory.filter(r => r.mode === "speed" && r.outcome === "Valida");
  if (validSpeed.length > 0) {
    const best = Math.min(...validSpeed.map(r => r.totalTime));
    const avg = validSpeed.reduce((acc, r) => acc + r.totalTime, 0) / validSpeed.length;
    document.getElementById("kpi-best").textContent = best.toFixed(3) + "s";
    document.getElementById("kpi-avg").textContent = avg.toFixed(3) + "s";
  } else {
    document.getElementById("kpi-best").textContent = "--.---s";
    document.getElementById("kpi-avg").textContent = "--.---s";
  }
  const maxHr = Math.max(...currentRunsHistory.map(r => r.maxBpm || 0));
  document.getElementById("kpi-max-hr").textContent = maxHr > 0 ? maxHr + " bpm" : "--";

  listEl.innerHTML = currentRunsHistory.map(r => `
    <div class="history-item">
      <div>
        <strong>${r.totalTime.toFixed(3)}s</strong> (${r.mode === "speed" ? "Speed" : "Reattività"} - ${r.outcome})<br/>
        <small style="color:var(--text-muted)">${new Date(r.timestamp).toLocaleString()} ${r.notes ? "• " + r.notes : ""}</small>
      </div>
      <span>❤️ ${r.maxBpm || "--"}</span>
    </div>
  `).join("");

  if (typeof Chart !== "undefined") {
    const ctx = document.getElementById("performance-chart").getContext("2d");
    if (perfChart) perfChart.destroy();
    const chartData = [...validSpeed].reverse();
    perfChart = new Chart(ctx, {
      type: "line",
      data: {
        labels: chartData.map(r => new Date(r.timestamp).toLocaleDateString()),
        datasets: [{
          label: "Tempo Salita (s)",
          data: chartData.map(r => r.totalTime),
          borderColor: "#3b82f6",
          backgroundColor: "rgba(59, 130, 246, 0.2)",
          tension: 0.3,
          fill: true
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: {
          y: { ticks: { color: "#94a3b8" }, grid: { color: "#334155" } },
          x: { ticks: { color: "#94a3b8" }, grid: { display: false } }
        }
      }
    });
  }
}

document.getElementById("btn-export-csv").addEventListener("click", () => {
  if (currentRunsHistory.length === 0) return alert("Nessun dato da esportare.");
  let csv = "Data,Atleta,Modalita,TempoTotale,Esito,MaxBPM,Note\n";
  currentRunsHistory.forEach(r => {
    csv += `"${r.timestamp}","${r.athleteName}","${r.mode}",${r.totalTime},"${r.outcome}",${r.maxBpm || 0},"${r.notes || ""}"\n`;
  });
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `storico_${currentAthlete ? currentAthlete.name.replace(/\s+/g, "_") : "atleta"}.csv`;
  a.click();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
// === FINE SEZIONE 10: FIREBASE CRUD, GRAFICI E CSV ===



// === INIZIO SEZIONE 11: MOTORE SFIDA SPEED, COPPIE E CAMPIONATO ===
let challengeState = {
  active: false,
  format: "pure",
  phase: "setup",
  qualRound: 1,
  maxQualRounds: 2,
  sectorsConfig: new Array(),
  pendingSectorRun: null,
  jollyActiveThisTurn: false,
  lastAnnouncedKey: "",
  entries: new Array(),
  turnIndex: 0,
  subMemberIdx: 0,
  pendingMember1Time: 0,
  matches: new Array(),
  currentMatchIdx: 0,
  currentMatchSide: "A"
};

let builtPairs = new Array();

function renderSectorsSetupPreview() {
  const box = document.getElementById("sectors-setup-preview");
  if (!box) return;
  if (!raceSectorsMap || raceSectorsMap.length === 0) {
    box.innerHTML = `<span style="color:var(--danger)">⚠️ Nessun settore configurato! Vai in ⚙️ Impostazioni -> Settori Gara.</span>`;
    return;
  }
  let prev = 0;
  box.innerHTML = `<strong>Settori attivi (${raceSectorsMap.length}):</strong><br/>` +
    raceSectorsMap.map((s, idx) => {
      const line = `• S${idx + 1} <strong>${s.name}</strong> (${prev.toFixed(1)}m → ${s.height.toFixed(1)}m)`;
      prev = s.height;
      return line;
    }).join("<br/>");
}

async function autoSaveIndividualTournamentRun(climber, rawTime, outcomeLabel, phaseNote) {
  if (!climber) return;
  const runData = {
    athleteId: climber.id,
    athleteName: climber.name,
    mode: "speed",
    totalTime: parseFloat(rawTime.toFixed(3)),
    outcome: outcomeLabel,
    notes: phaseNote,
    maxBpm: maxRunBpm || liveBpm || 0,
    splits: [...splits],
    timestamp: new Date().toISOString()
  };

  if (!isDemoMode && db) {
    try {
      await db.collection("runs").add(runData);
      if (outcomeLabel === "Valida" && (!climber.pb || rawTime < climber.pb)) {
        climber.pb = parseFloat(rawTime.toFixed(3));
        await db.collection("athletes").doc(climber.id).update({ pb: climber.pb });
        if (currentAthlete && currentAthlete.id === climber.id) {
          document.getElementById("athlete-pb").textContent = climber.pb.toFixed(3) + " s";
        }
        if (typeof renderManageAthletes === "function") renderManageAthletes();
      }
    } catch (e) {
      console.error("Errore salvataggio automatico salita torneo:", e);
    }
  } else if (currentAthlete && currentAthlete.id === climber.id) {
    currentRunsHistory.unshift(runData);
  }
}

function renderChallengeAthletesSelector() {
  const container = document.getElementById("challenge-athletes-list");
  if (!container) return;
  if (athletesList.length === 0) {
    container.innerHTML = `<p class="hint">Aggiungi prima degli atleti in ⚙️ Impostazioni -> Atleti Palestra.</p>`;
    return;
  }
  container.innerHTML = athletesList.map(a => `
    <label style="font-size:0.82rem;">
      <input type="checkbox" class="chal-ath-chk" value="${a.id}" onchange="onChallengeSelectionChange()" />
      ${a.name}
    </label>
  `).join("");
  builtPairs = new Array();
  renderPairsPreview();
  renderSectorsSetupPreview();
}

document.getElementById("challenge-format").addEventListener("change", (e) => {
  const val = e.target.value;
  document.getElementById("pairs-builder-box").classList.toggle("hidden", val !== "pairs");
  document.getElementById("sectors-builder-box").classList.toggle("hidden", val !== "sectors");
  if (val === "pairs") buildPairs("balanced");
  if (val === "sectors") renderSectorsSetupPreview();
});

window.onChallengeSelectionChange = () => {
  if (document.getElementById("challenge-format").value === "pairs") {
    buildPairs("balanced");
  }
};

document.getElementById("btn-pairs-balanced").addEventListener("click", () => buildPairs("balanced"));
document.getElementById("btn-pairs-random").addEventListener("click", () => buildPairs("random"));

function getSelectedChallengeAthletes() {
  const checkedIds = Array.from(document.querySelectorAll(".chal-ath-chk:checked")).map(el => el.value);
  return athletesList.filter(a => checkedIds.includes(a.id));
}

function buildPairs(strategy) {
  const selected = getSelectedChallengeAthletes();
  builtPairs = new Array();
  if (selected.length < 4) {
    renderPairsPreview();
    return;
  }
  let pool = [...selected];
  if (strategy === "random") {
    pool.sort(() => Math.random() - 0.5);
    for (let i = 0; i + 1 < pool.length; i += 2) builtPairs.push([pool[i], pool[i + 1]]);
  } else {
    pool.sort((a, b) => (a.pb || 15.0) - (b.pb || 15.0));
    while (pool.length >= 2) {
      builtPairs.push([pool.shift(), pool.pop()]);
    }
  }
  renderPairsPreview();
}

function renderPairsPreview() {
  const box = document.getElementById("pairs-preview-list");
  if (!box) return;
  const selected = getSelectedChallengeAthletes();
  if (selected.length < 4) {
    box.innerHTML = `<span style="color:var(--warning)">Seleziona almeno 4 atleti (numero pari) per formare le coppie.</span>`;
    return;
  }
  box.innerHTML = builtPairs.map((pair, idx) => `
    <div style="padding:4px 0; border-bottom:1px solid var(--border);">
      <strong>Coppia ${idx + 1}:</strong> ${pair[0].name} + ${pair[1].name}
    </div>
  `).join("") + (selected.length % 2 !== 0 ? `<small style="color:var(--danger)">⚠️ Numero dispari: 1 atleta resta escluso.</small>` : "");
}

document.getElementById("btn-play-jolly").addEventListener("click", () => {
  const st = challengeState;
  if (!st.active || st.format !== "sectors") return;
  const entry = st.entries[st.turnIndex];
  if (!entry || entry.jollyUsed) return;
  st.jollyActiveThisTurn = !st.jollyActiveThisTurn;
  const btn = document.getElementById("btn-play-jolly");
  if (st.jollyActiveThisTurn) {
    btn.textContent = "🃏 JOLLY ATTIVO SU QUESTA SALITA! (Annulla)";
    btn.style.background = "#22c55e";
    speakItalian("Jolly attivato!");
  } else {
    btn.textContent = "🃏 GIOCA JOLLY (PUNTI x2)";
    btn.style.background = "";
  }
});

document.getElementById("btn-announce-turn").addEventListener("click", () => {
  const name = document.getElementById("turn-athlete-name").textContent;
  if (name && name !== "--") speakItalian(`In pedana: ${name}`, true);
});

document.getElementById("btn-start-challenge").addEventListener("click", () => {
  const format = document.getElementById("challenge-format").value;
  const selected = getSelectedChallengeAthletes();
  let entries = new Array();
  let maxQualRounds = 2;
  let sectorsConfig = new Array();

  if (format === "sectors") {
    if (selected.length < 2) return alert("Seleziona almeno 2 atleti per la Gara a Settori!");
    if (!raceSectorsMap || raceSectorsMap.length === 0) return alert("Configura prima almeno 1 settore in ⚙️ Impostazioni!");
    maxQualRounds = parseInt(document.getElementById("sectors-rounds-count").value) || 2;
    let prevH = 0.0;
    sectorsConfig = raceSectorsMap.map(s => {
      const obj = { name: s.name, startH: prevH, endH: s.height };
      prevH = s.height;
      return obj;
    });
    entries = selected.map(a => ({
      id: a.id, name: a.name, members: new Array(a), pbSum: a.pb || 15.0,
      run1: null, run2: null, bestScore: null,
      bestSectors: new Array(sectorsConfig.length).fill(null),
      sectorPoints: 0, jollyUsed: false, finalRank: 99
    }));
  } else if (format === "pairs") {
    if (builtPairs.length < 2) return alert("Seleziona almeno 4 atleti per formare almeno 2 coppie!");
    entries = builtPairs.map((pair, idx) => ({
      id: `pair_${idx}`, name: `${pair[0].name.split(" ")[0]} & ${pair[1].name.split(" ")[0]}`,
      members: pair, pbSum: (pair[0].pb || 15.0) + (pair[1].pb || 15.0),
      run1: null, run2: null, bestScore: null, finalRank: 99
    }));
  } else {
    if (selected.length < 2) return alert("Seleziona almeno 2 atleti per avviare la sfida!");
    entries = selected.map(a => ({
      id: a.id, name: a.name, members: new Array(a), pbSum: a.pb || 15.0,
      run1: null, run2: null, bestScore: null, finalRank: 99
    }));
  }

  challengeState = {
    active: true, format, phase: "qualifying", qualRound: 1, maxQualRounds,
    sectorsConfig, pendingSectorRun: null, jollyActiveThisTurn: false, lastAnnouncedKey: "",
    entries, turnIndex: 0, subMemberIdx: 0, pendingMember1Time: 0,
    matches: new Array(), currentMatchIdx: 0, currentMatchSide: "A"
  };

  document.getElementById("challenge-setup").classList.add("hidden");
  document.getElementById("challenge-active").classList.remove("hidden");
  document.getElementById("btn-generate-finals").classList.add("hidden");
  document.getElementById("btn-save-championship").classList.add("hidden");
  updateChallengeUI();
});

document.getElementById("btn-abort-challenge").addEventListener("click", () => {
  if (!confirm("Vuoi chiudere la sfida in corso?")) return;
  challengeState.active = false;
  document.getElementById("challenge-active").classList.add("hidden");
  document.getElementById("challenge-setup").classList.remove("hidden");
});

function computeScoreValue(rawTime, entry) {
  return challengeState.format === "handicap"
    ? parseFloat((rawTime - entry.pbSum).toFixed(3))
    : parseFloat(rawTime.toFixed(3));
}

function formatScoreDisplay(val) {
  if (val === null || val === undefined) return "--";
  if (val >= 900) return "FS (Squal.)";
  if (challengeState.format === "handicap") return (val >= 0 ? "+" : "") + val.toFixed(3) + "s";
  return val.toFixed(3) + "s";
}
function processSectorRunFromTelemetry(samples) {
  const st = challengeState;
  if (!st.active || st.format !== "sectors" || !st.pendingSectorRun) return;

  const { entry, rawTime, isSlip, usedJolly } = st.pendingSectorRun;
  st.pendingSectorRun = null;

  const numSec = st.sectorsConfig.length;
  let prevT = 0;

  for (let i = 0; i < numSec; i++) {
    const secCfg = st.sectorsConfig[i];
    let tCross = (i === numSec - 1) ? rawTime : interpolateTimeAtHeight(secCfg.endH);
    if (tCross === null || tCross < prevT) {
      tCross = prevT + (rawTime / numSec);
    }
    const splitSec = isSlip ? 99.0 : parseFloat((tCross - prevT).toFixed(3));
    if (entry.bestSectors[i] === null || splitSec < entry.bestSectors[i]) {
      entry.bestSectors[i] = splitSec;
    }
    prevT = tCross;
  }

  recalculateAllSectorPoints(entry, usedJolly);
  updateChallengeUI();
}

function recalculateAllSectorPoints(lastEntry, usedJolly) {
  const st = challengeState;
  const n = st.entries.length;
  const numSec = st.sectorsConfig.length;
  st.entries.forEach(e => e.sectorPoints = 0);

  for (let s = 0; s < numSec; s++) {
    const valid = st.entries.filter(e => e.bestSectors[s] !== null && e.bestSectors[s] < 90);
    valid.sort((a, b) => a.bestSectors[s] - b.bestSectors[s]);
    valid.forEach((e, rank) => { e.sectorPoints += Math.max(1, n - rank); });
  }

  const validTotal = st.entries.filter(e => e.bestScore !== null && e.bestScore < 90);
  validTotal.sort((a, b) => a.bestScore - b.bestScore);
  validTotal.forEach((e, rank) => {
    const bonus = rank === 0 ? 4 : (rank === 1 ? 2 : (rank === 2 ? 1 : 0));
    e.sectorPoints += bonus;
  });

  if (usedJolly && lastEntry) lastEntry.sectorPoints += 4;
  st.entries.sort((a, b) => b.sectorPoints - a.sectorPoints || (a.bestScore || 999) - (b.bestScore || 999));
  st.entries.forEach((e, i) => e.finalRank = i + 1);
}

function handleChallengeFalseStart(reactSec) {
  const st = challengeState;
  const customPen = parseFloat(document.getElementById("slip-penalty-sec").value) || 25.0;

  if (st.phase === "qualifying") {
    const entry = st.entries[st.turnIndex];
    const climber = entry.members[st.subMemberIdx];
    autoSaveIndividualTournamentRun(climber, customPen, "Falsa Partenza", `Torneo - Round ${st.qualRound} (FS ${reactSec.toFixed(3)}s)`);
    alert(`⚖️ Regola IFSC: Falsa partenza per ${climber.name}! Tentativo annullato (${customPen.toFixed(1)}s).`);
    recordChallengeRunResult(customPen, true, true);
  } else if (st.phase === "finals") {
    const match = st.matches[st.currentMatchIdx];
    const activeEntry = st.currentMatchSide === "A" ? match.entryA : match.entryB;
    const otherEntry = st.currentMatchSide === "A" ? match.entryB : match.entryA;
    const climber = activeEntry.members[st.subMemberIdx];

    autoSaveIndividualTournamentRun(climber, customPen, "Falsa Partenza", `Torneo - ${match.roundName} (Squalifica FS)`);
    alert(`⚖️ Regola IFSC: Falsa partenza in ${match.roundName} per ${climber.name}! Vince lo scontro ${otherEntry.name}.`);

    st.subMemberIdx = 0;
    st.pendingMember1Time = 0;
    if (st.currentMatchSide === "A") { match.scoreA = 999; match.scoreB = match.scoreB ?? 0; }
    else { match.scoreB = 999; }
    match.winner = otherEntry;
    match.loser = activeEntry;
    advanceFinalsBracket();
    updateChallengeUI();
  }
}

function recordChallengeRunResult(rawTime, isSlip, skipAutoSave = false) {
  const st = challengeState;

  if (st.phase === "qualifying") {
    const entry = st.entries[st.turnIndex];
    const climber = entry.members[st.subMemberIdx];

    if (!skipAutoSave) {
      autoSaveIndividualTournamentRun(climber, rawTime, isSlip ? "Scivolata" : "Valida", `Torneo - Round ${st.qualRound}`);
    }

    if (st.format === "pairs" && st.subMemberIdx === 0) {
      st.pendingMember1Time = rawTime;
      st.subMemberIdx = 1;
      updateChallengeUI();
      return;
    }

    const totalEntryTime = st.format === "pairs" ? (st.pendingMember1Time + rawTime) : rawTime;
    st.subMemberIdx = 0;
    st.pendingMember1Time = 0;

    const score = computeScoreValue(totalEntryTime, entry);
    if (st.qualRound === 1) { entry.run1 = score; entry.bestScore = score; }
    else { entry.run2 = score; entry.bestScore = Math.min(entry.bestScore ?? 9999, score); }

    if (st.format === "sectors") {
      const usedJolly = st.jollyActiveThisTurn && !entry.jollyUsed && !isSlip;
      if (st.jollyActiveThisTurn) { entry.jollyUsed = true; st.jollyActiveThisTurn = false; }
      st.pendingSectorRun = { entry, rawTime: totalEntryTime, isSlip, usedJolly };
      if (isSlip) processSectorRunFromTelemetry(new Array());
    }

    st.turnIndex++;
    if (st.turnIndex >= st.entries.length) {
      if (st.qualRound < st.maxQualRounds) {
        st.qualRound++;
        st.turnIndex = 0;
      } else if (st.format === "sectors") {
        st.phase = "finished";
        document.getElementById("btn-save-championship").classList.remove("hidden");
      } else {
        st.entries.sort((a, b) => a.bestScore - b.bestScore);
        st.entries.forEach((e, i) => e.finalRank = i + 1);
        document.getElementById("btn-generate-finals").classList.remove("hidden");
      }
    }
    updateChallengeUI();

  } else if (st.phase === "finals") {
    const match = st.matches[st.currentMatchIdx];
    const activeEntry = st.currentMatchSide === "A" ? match.entryA : match.entryB;
    const climber = activeEntry.members[st.subMemberIdx];

    if (!skipAutoSave) {
      autoSaveIndividualTournamentRun(climber, rawTime, isSlip ? "Scivolata" : "Valida", `Torneo - ${match.roundName}`);
    }

    if (st.format === "pairs" && st.subMemberIdx === 0) {
      st.pendingMember1Time = rawTime;
      st.subMemberIdx = 1;
      updateChallengeUI();
      return;
    }

    const totalEntryTime = st.format === "pairs" ? (st.pendingMember1Time + rawTime) : rawTime;
    st.subMemberIdx = 0;
    st.pendingMember1Time = 0;

    const score = computeScoreValue(totalEntryTime, activeEntry);
    if (st.currentMatchSide === "A") {
      match.scoreA = score;
      st.currentMatchSide = "B";
    } else {
      match.scoreB = score;
      if (match.scoreA <= match.scoreB) { match.winner = match.entryA; match.loser = match.entryB; }
      else { match.winner = match.entryB; match.loser = match.entryA; }
      advanceFinalsBracket();
    }
    updateChallengeUI();
  }
}

document.getElementById("btn-generate-finals").addEventListener("click", () => {
  const st = challengeState;
  st.entries.sort((a, b) => a.bestScore - b.bestScore);
  st.phase = "finals";
  st.matches = new Array();
  st.currentMatchIdx = 0;
  st.currentMatchSide = "A";
  st.subMemberIdx = 0;

  let bracketPool = [...st.entries];
  if (bracketPool.length % 2 !== 0) {
    const topSeed = bracketPool.shift();
    st.matches.push({ roundName: "Turno Eliminatorio (Bye)", entryA: topSeed, entryB: { name: "BYE (Passa il turno)", members: new Array(), pbSum: 0 }, scoreA: topSeed.bestScore, scoreB: 9999, winner: topSeed, loser: null });
  }

  const roundLabel = bracketPool.length === 2 ? "FINALE 1°/2° POSTO" : (bracketPool.length <= 4 ? "SEMIFINALI" : "QUARTI DI FINALE");
  while (bracketPool.length >= 2) {
    st.matches.push({ roundName: roundLabel, entryA: bracketPool.shift(), entryB: bracketPool.pop(), scoreA: null, scoreB: null, winner: null, loser: null });
  }
  while (st.currentMatchIdx < st.matches.length && st.matches[st.currentMatchIdx].winner !== null) st.currentMatchIdx++;

  document.getElementById("btn-generate-finals").classList.add("hidden");
  updateChallengeUI();
});

function advanceFinalsBracket() {
  const st = challengeState;
  st.currentMatchIdx++;
  while (st.currentMatchIdx < st.matches.length && st.matches[st.currentMatchIdx].winner !== null) st.currentMatchIdx++;
  if (st.currentMatchIdx < st.matches.length) { st.currentMatchSide = "A"; return; }

  const roundWinners = st.matches.map(m => m.winner);
  const roundLosers = st.matches.filter(m => m.loser !== null).map(m => m.loser);
  roundLosers.forEach((loser, idx) => { loser.finalRank = roundWinners.length + idx + 1; });

  if (roundWinners.length === 1) {
    roundWinners[0].finalRank = 1;
    st.phase = "finished";
    document.getElementById("btn-save-championship").classList.remove("hidden");
  } else {
    const nextLabel = roundWinners.length === 2 ? "FINALE 1°/2° POSTO" : "SEMIFINALI";
    st.matches = new Array();
    st.currentMatchIdx = 0;
    st.currentMatchSide = "A";
    let pool = [...roundWinners];
    if (pool.length % 2 !== 0) {
      const byeEntry = pool.shift();
      st.matches.push({ roundName: nextLabel + " (Bye)", entryA: byeEntry, entryB: { name: "BYE", members: new Array() }, scoreA: 0, scoreB: 9999, winner: byeEntry, loser: null });
    }
    while (pool.length >= 2) {
      st.matches.push({ roundName: nextLabel, entryA: pool.shift(), entryB: pool.pop(), scoreA: null, scoreB: null, winner: null, loser: null });
    }
    while (st.currentMatchIdx < st.matches.length && st.matches[st.currentMatchIdx].winner !== null) st.currentMatchIdx++;
  }
}
function updateChallengeUI() {
  const st = challengeState;
  const badge = document.getElementById("challenge-phase-badge");
  const nameEl = document.getElementById("turn-athlete-name");
  const infoEl = document.getElementById("turn-athlete-info");
  const standingsBox = document.getElementById("challenge-standings-box");
  const jollyBtn = document.getElementById("btn-play-jolly");

  jollyBtn.classList.add("hidden");
  jollyBtn.textContent = "🃏 GIOCA JOLLY (PUNTI x2)";
  jollyBtn.style.background = "";

  if (st.phase === "qualifying") {
    const isQualDone = !document.getElementById("btn-generate-finals").classList.contains("hidden");
    if (isQualDone) {
      badge.textContent = "QUALIFICHE COMPLETATE";
      nameEl.textContent = "Classifica Pronta!";
      infoEl.textContent = "Premi 'GENERA TABELLONE FINALI' qui sotto";
    } else {
      const entry = st.entries[st.turnIndex];
      const climber = entry.members[st.subMemberIdx];
      badge.textContent = st.format === "sectors"
        ? `SETTORI - SALITA ${st.qualRound} DI ${st.maxQualRounds}`
        : `QUALIFICHE - SALITA ${st.qualRound} DI ${st.maxQualRounds}`;
      nameEl.textContent = climber.name;
      infoEl.textContent = st.format === "pairs"
        ? `Coppia: ${entry.name} (${st.subMemberIdx + 1}° frazionista)`
        : (st.format === "handicap" ? `PB di riferimento: ${entry.pbSum.toFixed(3)}s` : (st.format === "sectors" ? `Punti attuali: ${entry.sectorPoints || 0} pt` : "Salita individuale"));

      if (st.format === "sectors" && !entry.jollyUsed) {
        jollyBtn.classList.remove("hidden");
      }

      const sel = document.getElementById("select-athlete");
      if (sel) {
        sel.value = climber.id;
        sel.dispatchEvent(new Event("change"));
      }

      const turnKey = `Q_${st.qualRound}_${st.turnIndex}_${st.subMemberIdx}`;
      if (st.lastAnnouncedKey !== turnKey) {
        st.lastAnnouncedKey = turnKey;
        speakItalian(`In pedana: ${climber.name}`);
      }
    }

    if (st.format === "sectors") {
      const sorted = [...st.entries].sort((a, b) => (b.sectorPoints || 0) - (a.sectorPoints || 0) || (a.bestScore ?? 9999) - (b.bestScore ?? 9999));
      const headersHtml = st.sectorsConfig.map(s => `<th>${s.name}</th>`).join("");
      standingsBox.innerHTML = `
        <table>
          <thead>
            <tr><th>#</th><th>Atleta</th>${headersHtml}<th>Pt</th></tr>
          </thead>
          <tbody>
            ${sorted.map((e, i) => `
              <tr>
                <td>${i + 1}°</td>
                <td><strong>${e.name.split(" ")[0]}</strong>${e.jollyUsed ? "🃏" : ""}</td>
                ${st.sectorsConfig.map((_, sIdx) => `<td>${e.bestSectors[sIdx] !== null ? e.bestSectors[sIdx].toFixed(2) + "s" : "--"}</td>`).join("")}
                <td><strong style="color:var(--success)">${e.sectorPoints || 0}</strong></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else {
      const sorted = [...st.entries].sort((a, b) => (a.bestScore ?? 9999) - (b.bestScore ?? 9999));
      standingsBox.innerHTML = `
        <table>
          <thead>
            <tr><th>#</th><th>Partecipante</th><th>Salita 1</th><th>Salita 2</th><th>Migliore</th></tr>
          </thead>
          <tbody>
            ${sorted.map((e, i) => `
              <tr>
                <td>${i + 1}°</td>
                <td><strong>${e.name}</strong></td>
                <td>${formatScoreDisplay(e.run1)}</td>
                <td>${formatScoreDisplay(e.run2)}</td>
                <td><strong style="color:var(--success)">${formatScoreDisplay(e.bestScore)}</strong></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    }

  } else if (st.phase === "finals") {
    const match = st.matches[st.currentMatchIdx];
    const activeEntry = st.currentMatchSide === "A" ? match.entryA : match.entryB;
    const climber = activeEntry.members[st.subMemberIdx];

    badge.textContent = match.roundName;
    nameEl.textContent = climber.name;
    infoEl.textContent = `Sfida: ${match.entryA.name} vs ${match.entryB.name}`;

    const sel = document.getElementById("select-athlete");
    if (sel) {
      sel.value = climber.id;
      sel.dispatchEvent(new Event("change"));
    }

    const turnKey = `F_${match.roundName}_${st.currentMatchIdx}_${st.currentMatchSide}_${st.subMemberIdx}`;
    if (st.lastAnnouncedKey !== turnKey) {
      st.lastAnnouncedKey = turnKey;
      speakItalian(`In pedana: ${climber.name}`);
    }

    standingsBox.innerHTML = st.matches.map((m, idx) => `
      <div class="match-card ${idx === st.currentMatchIdx ? "active-match" : ""}">
        <div style="font-size:0.72rem; color:var(--text-muted); margin-bottom:4px;">${m.roundName}</div>
        <div class="match-row ${m.winner === m.entryA ? "match-winner" : ""}">
          <span>${m.entryA.name}</span>
          <strong>${formatScoreDisplay(m.scoreA)}</strong>
        </div>
        <div class="match-row ${m.winner === m.entryB ? "match-winner" : ""}">
          <span>${m.entryB.name}</span>
          <strong>${formatScoreDisplay(m.scoreB)}</strong>
        </div>
      </div>
    `).join("");

  } else if (st.phase === "finished") {
    const podium = st.format === "sectors"
      ? [...st.entries].sort((a, b) => (b.sectorPoints || 0) - (a.sectorPoints || 0) || (a.bestScore ?? 9999) - (b.bestScore ?? 9999))
      : [...st.entries].sort((a, b) => a.finalRank - b.finalRank);

    podium.forEach((e, i) => e.finalRank = i + 1);
    badge.textContent = "🏆 GARA TERMINATA";
    nameEl.textContent = `🥇 Vincitore: ${podium[0].name}`;
    infoEl.textContent = "Salva i punti per aggiornare il Campionato della Palestra";

    if (st.lastAnnouncedKey !== "FINISHED") {
      st.lastAnnouncedKey = "FINISHED";
      speakItalian(`Gara terminata! Vince ${podium[0].name}`);
    }

    standingsBox.innerHTML = podium.map((e, idx) => `
      <div class="history-item">
        <span><strong>${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : (idx + 1) + "°"} ${e.name}</strong></span>
        <span>${st.format === "sectors" ? `Punti: ${e.sectorPoints} pt (Top: ${formatScoreDisplay(e.bestScore)})` : `Migliore: ${formatScoreDisplay(e.bestScore)}`}</span>
      </div>
    `).join("");
  }
}

document.getElementById("btn-save-championship").addEventListener("click", async () => {
  const podium = [...challengeState.entries].sort((a, b) => a.finalRank - b.finalRank);
  const pointsTable = new Array(25, 18, 15, 12, 10, 8, 6, 5);

  for (let i = 0; i < podium.length; i++) {
    const pts = pointsTable[i] || 5;
    const isWin = i === 0 ? 1 : 0;
    const isPodium = i <= 2 ? 1 : 0;

    for (const member of podium[i].members) {
      const ath = athletesList.find(a => a.id === member.id);
      if (ath) {
        ath.champPoints = (ath.champPoints || 0) + pts;
        ath.champWins = (ath.champWins || 0) + isWin;
        ath.champPodiums = (ath.champPodiums || 0) + isPodium;

        if (!isDemoMode && db) {
          await db.collection("athletes").doc(ath.id).update({
            champPoints: ath.champPoints,
            champWins: ath.champWins,
            champPodiums: ath.champPodiums
          });
        }
      }
    }
  }

  alert("🏆 Punti salvati nella Classifica Generale del Campionato!");
  document.getElementById("btn-save-championship").classList.add("hidden");
  loadChampionshipLeaderboard();
});
// === FINE SEZIONE 11: MOTORE SFIDA SPEED, COPPIE E CAMPIONATO ===

// === INIZIO SEZIONE 12: TELEMETRIA ALTIMETRO BMP581, FILTRO VELOCITÀ & F1 ===
let telemetrySamples = new Array();
let telemetryChart = null;
let sectorRepHistory = new Array();
let activeSectorStartM = 3.5;
let activeSectorEndM = 9.5;
let altBatchAlreadyFinalized = false;

function getWallMaxHeight() {
  const el = document.getElementById("wall-total-height-input");
  return el ? (parseFloat(el.value) || 15.0) : 15.0;
}

function syncAthleteSectorLines() {
  const maxH = getWallMaxHeight();
  if (currentAthlete) {
    activeSectorStartM = typeof currentAthlete.sectorStartM === "number" ? currentAthlete.sectorStartM : 3.5;
    activeSectorEndM = typeof currentAthlete.sectorEndM === "number" ? currentAthlete.sectorEndM : 9.5;
  } else {
    const saved = JSON.parse(localStorage.getItem("mst_default_sec_lines") || "null");
    if (saved) {
      activeSectorStartM = saved.start;
      activeSectorEndM = saved.end;
    }
  }
  activeSectorStartM = Math.max(0.1, Math.min(maxH - 0.3, activeSectorStartM));
  activeSectorEndM = Math.max(activeSectorStartM + 0.2, Math.min(maxH, activeSectorEndM));
  updateSectorLinesVisual();
}

function updateSectorLinesVisual() {
  const maxH = getWallMaxHeight();
  const lineStart = document.getElementById("drag-line-start");
  const lineEnd = document.getElementById("drag-line-end");
  const inStart = document.getElementById("input-sec-start-m");
  const inEnd = document.getElementById("input-sec-end-m");

  const pctStart = Math.max(2, Math.min(95, (activeSectorStartM / maxH) * 100));
  const pctEnd = Math.max(5, Math.min(98, (activeSectorEndM / maxH) * 100));

  if (lineStart) lineStart.style.bottom = pctStart + "%";
  if (lineEnd) lineEnd.style.bottom = pctEnd + "%";
  if (inStart && document.activeElement !== inStart) inStart.value = activeSectorStartM.toFixed(2);
  if (inEnd && document.activeElement !== inEnd) inEnd.value = activeSectorEndM.toFixed(2);
}

async function persistAthleteSectorLines() {
  localStorage.setItem("mst_default_sec_lines", JSON.stringify({ start: activeSectorStartM, end: activeSectorEndM }));
  if (currentAthlete) {
    currentAthlete.sectorStartM = parseFloat(activeSectorStartM.toFixed(2));
    currentAthlete.sectorEndM = parseFloat(activeSectorEndM.toFixed(2));
    if (!isDemoMode && db) {
      try {
        await db.collection("athletes").doc(currentAthlete.id).update({
          sectorStartM: currentAthlete.sectorStartM,
          sectorEndM: currentAthlete.sectorEndM
        });
      } catch (e) {
        console.error("Errore salvataggio righe settore atleta:", e);
      }
    }
  }
}

function initSectorRepDraggers() {
  const inStart = document.getElementById("input-sec-start-m");
  const inEnd = document.getElementById("input-sec-end-m");

  if (inStart) {
    inStart.addEventListener("change", () => {
      const maxH = getWallMaxHeight();
      let val = parseFloat(inStart.value);
      if (isNaN(val)) val = 0.5;
      activeSectorStartM = Math.max(0.1, Math.min(maxH - 0.3, val));
      if (activeSectorEndM <= activeSectorStartM) activeSectorEndM = Math.min(maxH, activeSectorStartM + 0.5);
      updateSectorLinesVisual();
      persistAthleteSectorLines();
    });
  }

  if (inEnd) {
    inEnd.addEventListener("change", () => {
      const maxH = getWallMaxHeight();
      let val = parseFloat(inEnd.value);
      if (isNaN(val)) val = maxH;
      activeSectorEndM = Math.max(activeSectorStartM + 0.2, Math.min(maxH, val));
      updateSectorLinesVisual();
      persistAthleteSectorLines();
    });
  }

  const btnClearReps = document.getElementById("btn-clear-sector-reps");
  if (btnClearReps) {
    btnClearReps.addEventListener("click", () => {
      sectorRepHistory = new Array();
      renderSectorRepsTable();
    });
  }

  syncAthleteSectorLines();
}

function renderSectorRepsTable() {
  const tbody = document.getElementById("sector-reps-body");
  if (!tbody) return;
  if (sectorRepHistory.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-msg">Nessun tentativo</td></tr>`;
    return;
  }
  const bestTime = Math.min(...sectorRepHistory.map(r => r.timeSec));
  tbody.innerHTML = sectorRepHistory.map((r, idx) => {
    const diff = r.timeSec - bestTime;
    const diffStr = diff === 0 ? `<strong style="color:var(--success)">BEST</strong>` : `<span style="color:var(--warning)">+${diff.toFixed(3)}s</span>`;
    return `
      <tr>
        <td>#${idx + 1}</td>
        <td><strong>${r.timeSec.toFixed(3)}s</strong></td>
        <td>${r.speedMs.toFixed(2)} m/s</td>
        <td>${diffStr}</td>
      </tr>
    `;
  }).join("");
}

function evaluateSectorRepetitionFromSamples() {
  if (currentMode !== "speed" || speedSubMode !== "sector_rep") return;
  if (!telemetrySamples || telemetrySamples.length < 2) return;

  const foundAttempts = new Array();
  let tCrossStart = null;
  const distM = Math.max(0.1, activeSectorEndM - activeSectorStartM);

  for (let i = 1; i < telemetrySamples.length; i++) {
    const p0 = telemetrySamples[i - 1];
    const p1 = telemetrySamples[i];
    const dh = p1.h - p0.h;

    if (p0.h <= activeSectorStartM && p1.h >= activeSectorStartM && dh > 0.0001) {
      const ratio = (activeSectorStartM - p0.h) / dh;
      tCrossStart = p0.t + ratio * (p1.t - p0.t);
    }

    if (tCrossStart !== null && p0.h <= activeSectorEndM && p1.h >= activeSectorEndM && dh > 0.0001) {
      const ratio = (activeSectorEndM - p0.h) / dh;
      const tCrossEnd = p0.t + ratio * (p1.t - p0.t);
      const duration = parseFloat((tCrossEnd - tCrossStart).toFixed(3));
      if (duration >= 0.15) {
        foundAttempts.push({ timeSec: duration, speedMs: distM / duration, distM });
      }
      tCrossStart = null;
    }

    if (p1.h < activeSectorStartM - 0.15) tCrossStart = null;
  }

  if (foundAttempts.length === 0) {
    document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">⚠️ Quote Riga 1 (${activeSectorStartM.toFixed(2)}m) → Riga 2 (${activeSectorEndM.toFixed(2)}m) non attraversate</span>`;
    if (typeof stopAutoVideoRecording === "function") stopAutoVideoRecording(false, 0);
    return;
  }

  foundAttempts.forEach(att => sectorRepHistory.push(att));
  renderSectorRepsTable();

  const bestInRun = foundAttempts.reduce((best, cur) => cur.timeSec < best.timeSec ? cur : best, foundAttempts[0]);
  document.getElementById("main-clock").textContent = bestInRun.timeSec.toFixed(3);
  document.getElementById("pb-diff").innerHTML = foundAttempts.length === 1
    ? `<span class="pb-better">🎯 Tratto: ${bestInRun.timeSec.toFixed(3)}s (${bestInRun.speedMs.toFixed(2)} m/s)</span>`
    : `<span class="pb-better">🎯 Rilevati ${foundAttempts.length} tentativi! Migliore: ${bestInRun.timeSec.toFixed(3)}s</span>`;

  if (typeof stopAutoVideoRecording === "function") stopAutoVideoRecording(true, bestInRun.timeSec);
}
function ingestAltimeterBatch(payload) {
  altBatchAlreadyFinalized = false;
  const harnessH = getActiveHarnessHeight();
  const pairs = payload.split("|");
  for (const p of pairs) {
    const parts = p.split(",");
    if (parts.length === 2) {
      const t = parseFloat(parts[0]);
      const rawH = parseFloat(parts[1]);
      if (!isNaN(t) && !isNaN(rawH)) {
        telemetrySamples.push({ t, h: parseFloat((rawH + harnessH).toFixed(3)), v: 0 });
      }
    }
  }
}

function trimDescentSamples(samplesArr) {
  if (!samplesArr || samplesArr.length < 4) return samplesArr;
  let peakIdx = 0;
  for (let i = 1; i < samplesArr.length; i++) {
    if (samplesArr[i].h > samplesArr[peakIdx].h) {
      peakIdx = i;
    }
  }
  const endIdx = Math.min(samplesArr.length - 1, peakIdx + 2);
  return endIdx >= 2 ? samplesArr.slice(0, endIdx + 1) : samplesArr;
}

function finalizeAltimeterBatch() {
  if (typeof altDumpTimeout !== "undefined") clearTimeout(altDumpTimeout);
  if (altBatchAlreadyFinalized) return;
  altBatchAlreadyFinalized = true;

  if (telemetrySamples.length < 2) {
    if (currentMode === "speed" && speedSubMode === "sector_rep") {
      document.getElementById("pb-diff").innerHTML = `<span class="pb-worse">⚠️ Salita troppo breve per il BMP581</span>`;
      if (typeof stopAutoVideoRecording === "function") stopAutoVideoRecording(false, 0);
    }
    return;
  }

  telemetrySamples.sort((a, b) => a.t - b.t);
  telemetrySamples = trimDescentSamples(telemetrySamples);
  computeVerticalVelocities(telemetrySamples);
  populateTelemetryRunSelectors(true);
  renderTelemetryView();
  evaluateSectorRepetitionFromSamples();

  if (typeof processSectorRunFromTelemetry === "function") {
    processSectorRunFromTelemetry(telemetrySamples);
  }
}

function computeVerticalVelocities(samplesArr) {
  if (!samplesArr || samplesArr.length < 2) return;

  const tStart = samplesArr[0].t;
  const tEnd = samplesArr[samplesArr.length - 1].t;
  const totalDur = tEnd - tStart;
  if (totalDur <= 0.05) return;

  // Passo calibrato a 0.12s con smoothing leggero per non schiacciare i picchi reali
  const step = 0.12;
  const regGrid = [];
  let srcIdx = 0;

  for (let t = tStart; t <= tEnd + 0.001; t += step) {
    while (srcIdx < samplesArr.length - 2 && samplesArr[srcIdx + 1].t < t) {
      srcIdx++;
    }
    const p0 = samplesArr[srcIdx];
    const p1 = samplesArr[Math.min(samplesArr.length - 1, srcIdx + 1)];
    const span = p1.t - p0.t;
    const hInterp = span > 0.0001
      ? p0.h + ((t - p0.t) / span) * (p1.h - p0.h)
      : p0.h;
    regGrid.push({ t, h: hInterp, v: 0 });
  }

  for (let i = 0; i < regGrid.length; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(regGrid.length - 1, i + 1);
    const dt = regGrid[i1].t - regGrid[i0].t;
    const dh = regGrid[i1].h - regGrid[i0].h;
    regGrid[i].v = dt > 0.04 ? Math.max(0, dh / dt) : 0;
  }

  const alpha = 0.45;
  for (let i = 1; i < regGrid.length; i++) {
    regGrid[i].v = alpha * regGrid[i].v + (1 - alpha) * regGrid[i - 1].v;
  }
  for (let i = regGrid.length - 2; i >= 0; i--) {
    regGrid[i].v = alpha * regGrid[i].v + (1 - alpha) * regGrid[i + 1].v;
  }

  let gIdx = 0;
  for (let i = 0; i < samplesArr.length; i++) {
    const t = samplesArr[i].t;
    while (gIdx < regGrid.length - 2 && regGrid[gIdx + 1].t < t) {
      gIdx++;
    }
    const g0 = regGrid[gIdx];
    const g1 = regGrid[Math.min(regGrid.length - 1, gIdx + 1)];
    const span = g1.t - g0.t;
    const vSmooth = span > 0.0001
      ? g0.v + ((t - g0.t) / span) * (g1.v - g0.v)
      : g0.v;
    samplesArr[i].v = parseFloat(Math.max(0, vSmooth).toFixed(3));
  }
}

function interpolateTimeAtHeight(targetH, samplesArr = telemetrySamples) {
  if (!samplesArr || samplesArr.length === 0) return null;
  for (let i = 1; i < samplesArr.length; i++) {
    const p0 = samplesArr[i - 1];
    const p1 = samplesArr[i];
    if (p0.h <= targetH && p1.h >= targetH) {
      const dh = p1.h - p0.h;
      if (dh <= 0.0001) return p1.t;
      const ratio = (targetH - p0.h) / dh;
      return p0.t + ratio * (p1.t - p0.t);
    }
  }
  return null;
}

function interpolateHeightAtTime(targetT, samplesArr) {
  if (!samplesArr || samplesArr.length === 0) return null;
  if (targetT <= samplesArr[0].t) return samplesArr[0].h;
  if (targetT >= samplesArr[samplesArr.length - 1].t) return samplesArr[samplesArr.length - 1].h;
  for (let i = 1; i < samplesArr.length; i++) {
    const p0 = samplesArr[i - 1];
    const p1 = samplesArr[i];
    if (p0.t <= targetT && p1.t >= targetT) {
      const dt = p1.t - p0.t;
      if (dt <= 0.0001) return p1.h;
      const ratio = (targetT - p0.t) / dt;
      return p0.h + ratio * (p1.h - p0.h);
    }
  }
  return null;
}

function computeSectorSplitsForRun(samplesArr, sortedHolds) {
  if (!samplesArr || samplesArr.length < 2) return [];
  let prevH = 0;
  let prevT = 0;
  return sortedHolds.map(hold => {
    const tAtHold = interpolateTimeAtHeight(hold.height, samplesArr);
    if (tAtHold === null) return null;
    const dt = Math.max(0.001, tAtHold - prevT);
    const dh = Math.max(0.01, hold.height - prevH);
    const speed = dh / dt;
    prevH = hold.height;
    prevT = tAtHold;
    return { t: tAtHold, dt, speed };
  });
}

function populateTelemetryRunSelectors(forceLive = false) {
  const selA = document.getElementById("select-telemetry-run-a");
  const selB = document.getElementById("select-telemetry-run-b");
  if (!selA || !selB) return;

  const prevA = selA.value;
  const prevB = selB.value;
  const teleRuns = currentRunsHistory.filter(r => r.telemetry && r.telemetry.length >= 2);

  const opts = teleRuns.map((r, idx) => {
    const dt = new Date(r.timestamp);
    const dayStr = dt.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" });
    const timeStr = dt.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
    return `<option value="${idx}">${r.totalTime.toFixed(3)}s (${dayStr} • ${timeStr})</option>`;
  }).join("");

  const hasLive = telemetrySamples && telemetrySamples.length >= 2;
  selA.innerHTML = (hasLive ? `<option value="live">📡 Ultima Salita Live</option>` : "") + opts;
  if (!selA.innerHTML) selA.innerHTML = `<option value="live">📡 Nessuna salita BMP581</option>`;
  selB.innerHTML = `<option value="">-- Confronta con --</option>` + opts;

  if (forceLive && hasLive) {
    selA.value = "live";
  } else if (prevA && Array.from(selA.options).some(o => o.value === prevA)) {
    selA.value = prevA;
  } else if (hasLive) {
    selA.value = "live";
  }

  if (prevB && Array.from(selB.options).some(o => o.value === prevB)) selB.value = prevB;
}


const selTelA = document.getElementById("select-telemetry-run-a");
const selTelB = document.getElementById("select-telemetry-run-b");
if (selTelA) selTelA.addEventListener("change", renderTelemetryView);
if (selTelB) selTelB.addEventListener("change", renderTelemetryView);
let expandedHoldIdx = null;
let currentGhostSamples = [];

window.toggleTelemetryHoldCard = (idx) => {
  expandedHoldIdx = (expandedHoldIdx === idx) ? null : idx;
  renderTelemetryView();
};

function getSelectedTelemetryData(selectorValue) {
  if (selectorValue === "live") {
    const trimmedLive = trimDescentSamples(telemetrySamples.map(p => ({ ...p })));
    computeVerticalVelocities(trimmedLive);
    return { samples: trimmedLive, hrTrace: liveHrTrace };
  }
  const idx = parseInt(selectorValue);
  const teleRuns = currentRunsHistory.filter(r => r.telemetry && r.telemetry.length >= 2);
  const run = teleRuns[idx];
  if (!run) return { samples: [], hrTrace: [] };
  const cloned = trimDescentSamples(run.telemetry.map(p => ({ ...p })));
  computeVerticalVelocities(cloned);
  return { samples: cloned, hrTrace: run.hrTrace || [] };
}

function getShortHoldLabel(holdName, idx) {
  if (!holdName) return `${idx + 1}`;
  if (holdName.toLowerCase().includes("top")) return "Top";
  const numMatch = holdName.match(/\d+/);
  return numMatch ? numMatch[0] : holdName;
}

function renderTelemetryView() {
  const overlaysEl = document.getElementById("wall-overlays");
  const heatmapEl = document.getElementById("wall-f1-heatmap");
  const segListEl = document.getElementById("telemetry-segments-list");
  if (!overlaysEl || !segListEl) return;

  overlaysEl.innerHTML = "";
  if (heatmapEl) heatmapEl.innerHTML = "";

  const sortedHolds = [...holdsMap].sort((a, b) => a.height - b.height);
  const wallMaxH = getWallMaxHeight();

  const valA = selTelA ? selTelA.value : "live";
  const valB = selTelB ? selTelB.value : "";
  const dataA = getSelectedTelemetryData(valA);
  const dataB = valB !== "" ? getSelectedTelemetryData(valB) : { samples: [], hrTrace: [] };
  const activeSamples = dataA.samples;
  currentGhostSamples = dataB.samples;

  if (!activeSamples || activeSamples.length < 2) {
    document.getElementById("replay-control-box").classList.add("hidden");
    document.getElementById("wall-replay-cursor").classList.add("hidden");
    const ghostEl = document.getElementById("wall-ghost-cursor");
    if (ghostEl) ghostEl.classList.add("hidden");

    segListEl.innerHTML = sortedHolds.length === 0
      ? `<p class="empty-msg" style="font-size:0.8rem;">Nessuna presa mappata in ⚙️ Impostazioni.</p>`
      : sortedHolds.map((hold, idx) => `
        <div class="tel-seg-card">
          <div class="tel-seg-top">
            <span class="tel-hold-num">${getShortHoldLabel(hold.name, idx)}</span>
            <span style="color:var(--text-muted); font-size:0.75rem;">--</span>
          </div>
        </div>
      `).join("");
    return;
  }

  const totalTime = activeSamples[activeSamples.length - 1].t - activeSamples[0].t;
  const maxHeightReached = Math.max(...activeSamples.map(s => s.h));
  const avgSpeed = totalTime > 0 ? (maxHeightReached / totalTime) : 0;

  const splitsA = computeSectorSplitsForRun(activeSamples, sortedHolds);
  const splitsB = dataB.samples.length >= 2 ? computeSectorSplitsForRun(dataB.samples, sortedHolds) : [];
  const allHistoricalRuns = currentRunsHistory.filter(r => r.telemetry && r.telemetry.length >= 2 && r.outcome === "Valida");
  const allHistoricalSplits = allHistoricalRuns.map(r => computeSectorSplitsForRun(r.telemetry, sortedHolds));

  // Allinea Picco Max alla velocita' massima reale raggiunta nei settori/curva
  const curvePeak = Math.max(...activeSamples.map(s => s.v));
  const splitsPeak = splitsA.reduce((m, s) => (s && s.speed > m ? s.speed : m), 0);
  const maxSpeed = Math.max(curvePeak, splitsPeak);

  document.getElementById("tel-avg-speed").textContent = avgSpeed.toFixed(2) + " m/s";
  document.getElementById("tel-max-speed").textContent = maxSpeed.toFixed(2) + " m/s";
  document.getElementById("tel-total-height").textContent = maxHeightReached.toFixed(2) + " m";

  let prevH = 0;
  let heatmapHtml = "";

  segListEl.innerHTML = sortedHolds.map((hold, idx) => {
    const shortLabel = getShortHoldLabel(hold.name, idx);
    const sA = splitsA[idx];
    const segBottomPct = Math.max(0, Math.min(100, (prevH / wallMaxH) * 100));
    const segTopPct = Math.max(0, Math.min(100, (hold.height / wallMaxH) * 100));
    const segHeightPct = Math.max(0.5, segTopPct - segBottomPct);
    prevH = hold.height;

    if (!sA) {
      return `
        <div class="tel-seg-card">
          <div class="tel-seg-top">
            <span class="tel-hold-num">${shortLabel}</span>
            <span style="color:var(--text-muted); font-size:0.75rem;">--</span>
          </div>
        </div>
      `;
    }

    const bestHistDt = allHistoricalSplits.reduce((minDt, runSplits) => {
      return (runSplits[idx] && runSplits[idx].dt < minDt) ? runSplits[idx].dt : minDt;
    }, Infinity);

    const sB = splitsB[idx];
    let f1Class = "f1-green";

    if (sA.dt <= bestHistDt + 0.002 && allHistoricalSplits.length > 0) {
      f1Class = "f1-purple";
    } else if (sB) {
      f1Class = (sA.dt <= sB.dt) ? "f1-green" : "f1-yellow";
    } else if (sA.speed >= avgSpeed * 1.02) {
      f1Class = "f1-green";
    } else {
      f1Class = "f1-yellow";
    }

    heatmapHtml += `<div class="wall-f1-seg ${f1Class}" style="bottom:${segBottomPct}%; height:${segHeightPct}%;"></div>`;

    // Distacco cumulativo (Gap) rispetto alla salita selezionata in Confronto
    let cumGapHtml = "";
    if (sB) {
      const cumGap = sA.t - sB.t;
      const sign = cumGap >= 0 ? "+" : "";
      const gapCls = cumGap <= 0 ? "ahead" : "behind";
      cumGapHtml = `<span class="tel-gap-badge ${gapCls}">${sign}${cumGap.toFixed(2)}s</span>`;
    }

    const isExpanded = (expandedHoldIdx === idx);
    const deltaTrattoStr = sB ? ` (${(sA.dt - sB.dt >= 0 ? "+" : "") + (sA.dt - sB.dt).toFixed(3)}s)` : "";

    return `
      <div class="tel-seg-card ${f1Class}" onclick="toggleTelemetryHoldCard(${idx})">
        <div class="tel-seg-top">
          <strong class="tel-hold-num" style="font-size:0.9rem;">${shortLabel}</strong>
          <div>
            <strong>${sA.t.toFixed(3)}s</strong>
            ${cumGapHtml}
          </div>
        </div>
        ${isExpanded ? `
          <div class="tel-seg-details-drawer">
            <span>Tratto: <strong>+${sA.dt.toFixed(3)}s</strong>${deltaTrattoStr}</span>
            <span>Vel: <strong style="color:var(--text-main)">${sA.speed.toFixed(2)} m/s</strong></span>
          </div>
        ` : ""}
      </div>
    `;
  }).join("");

  if (heatmapEl) heatmapEl.innerHTML = heatmapHtml;

  const replayBox = document.getElementById("replay-control-box");
  const slider = document.getElementById("telemetry-replay-slider");
  const cursor = document.getElementById("wall-replay-cursor");
  replayBox.classList.remove("hidden");
  cursor.classList.remove("hidden");

  const tMin = activeSamples[0].t;
  const tMax = activeSamples[activeSamples.length - 1].t;
  slider.min = tMin.toFixed(2);
  slider.max = tMax.toFixed(2);
  slider.step = "0.02";
  slider.value = tMin.toFixed(2);

  updateReplayCursorAtTime(tMin, activeSamples);
  slider.oninput = (e) => updateReplayCursorAtTime(parseFloat(e.target.value), activeSamples);

  renderTelemetryChart(activeSamples, dataA.hrTrace);
}

function interpolateVelocityAtTime(targetT, samplesArr) {
  if (!samplesArr || samplesArr.length === 0) return 0;
  if (targetT <= samplesArr[0].t) return samplesArr[0].v || 0;
  if (targetT >= samplesArr[samplesArr.length - 1].t) return samplesArr[samplesArr.length - 1].v || 0;
  for (let i = 1; i < samplesArr.length; i++) {
    const p0 = samplesArr[i - 1];
    const p1 = samplesArr[i];
    if (p0.t <= targetT && p1.t >= targetT) {
      const dt = p1.t - p0.t;
      if (dt <= 0.0001) return p1.v || 0;
      const ratio = (targetT - p0.t) / dt;
      return (p0.v || 0) + ratio * ((p1.v || 0) - (p0.v || 0));
    }
  }
  return 0;
}

function updateReplayCursorAtTime(targetT, samplesArr = telemetrySamples) {
  if (!samplesArr || samplesArr.length < 2) return;
  const interpH = interpolateHeightAtTime(targetT, samplesArr);
  const interpV = interpolateVelocityAtTime(targetT, samplesArr);
  if (interpH === null) return;

  const wallMaxH = getWallMaxHeight();
  const pctBottom = Math.max(0, Math.min(98, (interpH / wallMaxH) * 100));
  const cursor = document.getElementById("wall-replay-cursor");
  const label = document.getElementById("replay-cursor-label");
  const readout = document.getElementById("replay-readout");
  const ghostCursor = document.getElementById("wall-ghost-cursor");

  if (cursor) cursor.style.bottom = pctBottom + "%";
  if (label) label.textContent = targetT.toFixed(2) + "s";

  let ghostInfo = "";
  if (ghostCursor && currentGhostSamples && currentGhostSamples.length >= 2) {
    const ghostH = interpolateHeightAtTime(targetT, currentGhostSamples);
    if (ghostH !== null) {
      const ghostPct = Math.max(0, Math.min(98, (ghostH / wallMaxH) * 100));
      ghostCursor.classList.remove("hidden");
      ghostCursor.style.bottom = ghostPct + "%";
      const diffM = interpH - ghostH;
      const signM = diffM >= 0 ? "+" : "";
      ghostInfo = ` • ${signM}${diffM.toFixed(2)} m vs Rif. B`;
    } else {
      ghostCursor.classList.add("hidden");
    }
  } else if (ghostCursor) {
    ghostCursor.classList.add("hidden");
  }

  if (readout) {
    readout.textContent = `${targetT.toFixed(2)}s • ${interpH.toFixed(2)} m (${interpV.toFixed(2)} m/s)${ghostInfo}`;
  }
}


function interpolateHrAtTime(tSec, hrTrace) {
  if (!hrTrace || hrTrace.length === 0) return null;
  let closest = hrTrace[0].bpm;
  for (let i = 0; i < hrTrace.length; i++) {
    if (hrTrace[i].t <= tSec) closest = hrTrace[i].bpm;
    else break;
  }
  return closest;
}
function renderTelemetryChart(samplesArr = telemetrySamples, hrTrace = liveHrTrace) {
  if (typeof Chart === "undefined" || !samplesArr || samplesArr.length < 2) return;
  const ctx = document.getElementById("telemetry-chart").getContext("2d");
  if (telemetryChart) telemetryChart.destroy();

  const datasets = [
    {
      label: "Quota (m)",
      data: samplesArr.map(s => s.h),
      borderColor: "#3b82f6",
      backgroundColor: "rgba(59, 130, 246, 0.12)",
      yAxisID: "y",
      tension: 0.35,
      pointRadius: 0,
      fill: true
    },
    {
      label: "Velocità (m/s)",
      data: samplesArr.map(s => s.v),
      borderColor: "#22c55e",
      backgroundColor: "transparent",
      yAxisID: "y1",
      tension: 0.35,
      pointRadius: 0
    }
  ];

  const hasHr = hrTrace && hrTrace.length > 0;
  if (hasHr) {
    datasets.push({
      label: "Battiti (BPM)",
      data: samplesArr.map(s => interpolateHrAtTime(s.t, hrTrace)),
      borderColor: "#ef4444",
      backgroundColor: "transparent",
      yAxisID: "y2",
      tension: 0.3,
      pointRadius: 0
    });
  }

  telemetryChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: samplesArr.map(s => s.t.toFixed(2) + "s"),
      datasets
    },
    options: {
      responsive: true,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { color: "#f8fafc", boxWidth: 12, font: { size: 11 } } } },
      scales: {
        x: { ticks: { color: "#94a3b8", maxTicksLimit: 8 }, grid: { display: false } },
        y: {
          type: "linear",
          position: "left",
          min: 0,
          suggestedMax: 15,
          title: { display: true, text: "Metri (m)", color: "#3b82f6" },
          ticks: { color: "#94a3b8" },
          grid: { color: "#334155" }
        },
        y1: {
          type: "linear",
          position: "right",
          min: 0,
          suggestedMax: 4.5,
          title: { display: true, text: "m/s", color: "#22c55e" },
          ticks: { color: "#94a3b8", stepSize: 0.5 },
          grid: { drawOnChartArea: false }
        },
        y2: {
          type: "linear",
          position: "right",
          display: hasHr,
          title: { display: true, text: "BPM", color: "#ef4444" },
          ticks: { color: "#fca5a5" },
          grid: { drawOnChartArea: false }
        }
      }
    }
  });
}
// === FINE SEZIONE 12: TELEMETRIA ALTIMETRO BMP581, FILTRO VELOCITÀ & F1 ===



// === INIZIO SEZIONE 13: STUDIO VIDEO & CONFRONTO AFFIANCATO (COACH'S EYE) ===
let videoStream = null;
let mediaRecorder = null;
let recordedChunks = new Array();
let shouldSaveCurrentVideo = false;
let pendingVideoFinalTime = 0;
let sessionVideos = new Array();

const toggleAutoVideoEl = document.getElementById("toggle-auto-video");
const pipBoxEl = document.getElementById("pip-camera-box");
const pipVideoEl = document.getElementById("pip-video-preview");
const btnTogglePipEl = document.getElementById("btn-toggle-pip");

if (toggleAutoVideoEl) {
  toggleAutoVideoEl.addEventListener("change", async (e) => {
    if (e.target.checked) {
      try {
        videoStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 60, max: 60 }
          },
          audio: false
        });
        if (pipVideoEl) pipVideoEl.srcObject = videoStream;
        if (pipBoxEl) pipBoxEl.classList.remove("hidden");
        if (btnTogglePipEl) btnTogglePipEl.classList.remove("hidden");
      } catch (err) {
        e.target.checked = false;
        alert("Impossibile avviare la fotocamera: " + err.message);
      }
    } else {
      if (videoStream) {
        videoStream.getTracks().forEach(t => t.stop());
        videoStream = null;
      }
      if (pipVideoEl) pipVideoEl.srcObject = null;
      if (pipBoxEl) pipBoxEl.classList.add("hidden");
      if (btnTogglePipEl) btnTogglePipEl.classList.add("hidden");
    }
  });
}

if (btnTogglePipEl) {
  btnTogglePipEl.addEventListener("click", () => {
    if (pipBoxEl) pipBoxEl.classList.toggle("hidden");
  });
}

function startAutoVideoRecording() {
  if (!toggleAutoVideoEl || !toggleAutoVideoEl.checked || !videoStream) return;
  if (mediaRecorder && mediaRecorder.state === "recording") return;

  recordedChunks = new Array();
  shouldSaveCurrentVideo = false;

  let options = { mimeType: "video/webm;codecs=vp8", videoBitsPerSecond: 2500000 };
  if (!MediaRecorder.isTypeSupported(options.mimeType)) {
    options = { videoBitsPerSecond: 2500000 };
  }

  try {
    mediaRecorder = new MediaRecorder(videoStream, options);
  } catch (e) {
    mediaRecorder = new MediaRecorder(videoStream);
  }

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    const recBadge = document.getElementById("rec-live-badge");
    if (recBadge) recBadge.classList.add("hidden");

    if (!shouldSaveCurrentVideo || recordedChunks.length === 0) {
      recordedChunks = new Array();
      return;
    }

    const mimeType = mediaRecorder.mimeType || "video/webm";
    const ext = mimeType.includes("mp4") ? "mp4" : "webm";
    const blob = new Blob(recordedChunks, { type: mimeType });
    const url = URL.createObjectURL(blob);
    const athName = currentAthlete ? currentAthlete.name : "Atleta";
    const timeLabel = pendingVideoFinalTime > 0 ? pendingVideoFinalTime.toFixed(3) + "s" : "Clip";

    addVideoToSessionLibrary(`${athName} — ${timeLabel}`, url, blob, ext);
    recordedChunks = new Array();
  };

  mediaRecorder.start(250);
  const recBadge = document.getElementById("rec-live-badge");
  if (recBadge) recBadge.classList.remove("hidden");
}

function stopAutoVideoRecording(saveClip, finalTimeSec) {
  if (!mediaRecorder || mediaRecorder.state !== "recording") return;
  shouldSaveCurrentVideo = saveClip;
  pendingVideoFinalTime = finalTimeSec || 0;
  mediaRecorder.stop();
}

function addVideoToSessionLibrary(title, url, blob, ext) {
  if (sessionVideos.length >= 8) {
    const removed = sessionVideos.pop();
    if (removed && removed.url) URL.revokeObjectURL(removed.url);
  }

  const clip = {
    id: "vid_" + Date.now() + "_" + Math.floor(Math.random() * 100),
    title,
    url,
    blob,
    ext
  };
  sessionVideos.unshift(clip);
  renderVideoLibraryAndSelectors();
}

function renderVideoLibraryAndSelectors() {
  const listEl = document.getElementById("video-library-list");
  const selA = document.getElementById("select-video-a");
  const selB = document.getElementById("select-video-b");
  if (!listEl || !selA || !selB) return;

  const prevA = selA.value;
  const prevB = selB.value;

  const optionsHtml = sessionVideos.map(v => `<option value="${v.id}">${v.title}</option>`).join("");
  selA.innerHTML = `<option value="">-- Video A (Sinistra) --</option>` + optionsHtml;
  selB.innerHTML = `<option value="">-- Video B (Destra) --</option>` + optionsHtml;

  if (sessionVideos.some(v => v.id === prevA)) selA.value = prevA;
  else if (sessionVideos.length >= 1) {
    selA.value = sessionVideos[0].id;
    loadVideoIntoPlayer("A", sessionVideos[0].id);
  }

  if (sessionVideos.some(v => v.id === prevB)) selB.value = prevB;
  else if (sessionVideos.length >= 2) {
    selB.value = sessionVideos[1].id;
    loadVideoIntoPlayer("B", sessionVideos[1].id);
  }

  if (sessionVideos.length === 0) {
    listEl.innerHTML = `<p class="empty-msg">Nessun video registrato. Attiva "🎥 Video Auto" nella scheda Allenamento.</p>`;
    return;
  }

  listEl.innerHTML = sessionVideos.map(v => `
    <div class="history-item">
      <span><strong>🎬 ${v.title}</strong></span>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-small btn-primary" onclick="loadVideoIntoPlayer('A', '${v.id}')">A</button>
        <button class="btn btn-small btn-warning" style="color:#0f172a;" onclick="loadVideoIntoPlayer('B', '${v.id}')">B</button>
        <a href="${v.url}" download="${v.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.${v.ext}" class="btn btn-small btn-secondary" style="text-decoration:none;">⬇️</a>
      </div>
    </div>
  `).join("");
}
window.loadVideoIntoPlayer = (slot, vidId) => {
  const clip = sessionVideos.find(v => v.id === vidId);
  const player = document.getElementById(slot === "A" ? "player-video-a" : "player-video-b");
  const sel = document.getElementById(slot === "A" ? "select-video-a" : "select-video-b");
  if (!player) return;

  if (sel && sel.value !== vidId) sel.value = vidId;
  resetVideoZoomPan(slot);
  delete player._virtualTime;
  delete player._targetSeekTime;

  if (!clip) {
    player.removeAttribute("src");
    player.load();
    return;
  }
  player.loop = true;
  player.muted = true;
  player.playsInline = true;
  player.src = clip.url;
  player.playbackRate = currentVideoPlaybackRate;
  player.load();
};

const selVidA = document.getElementById("select-video-a");
if (selVidA) selVidA.addEventListener("change", (e) => loadVideoIntoPlayer("A", e.target.value));
const selVidB = document.getElementById("select-video-b");
if (selVidB) selVidB.addEventListener("change", (e) => loadVideoIntoPlayer("B", e.target.value));

const uploadVidEl = document.getElementById("input-upload-video");
if (uploadVidEl) {
  uploadVidEl.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const ext = file.name.split(".").pop() || "mp4";
    addVideoToSessionLibrary(file.name.replace(/\.[^/.]+$/, ""), url, file, ext);
    e.target.value = "";
  });
}

const clearVidsBtn = document.getElementById("btn-clear-videos");
if (clearVidsBtn) {
  clearVidsBtn.addEventListener("click", () => {
    if (!confirm("Svuotare tutte le clip video della sessione?")) return;
    sessionVideos.forEach(v => { if (v.url) URL.revokeObjectURL(v.url); });
    sessionVideos = new Array();
    loadVideoIntoPlayer("A", "");
    loadVideoIntoPlayer("B", "");
    renderVideoLibraryAndSelectors();
  });
}

const videoZoomState = {
  A: { scale: 1, x: 0, y: 0 },
  B: { scale: 1, x: 0, y: 0 }
};

function applyVideoTransform(slot) {
  const player = document.getElementById(slot === "A" ? "player-video-a" : "player-video-b");
  const st = videoZoomState[slot];
  if (!player || !st) return;
  player.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.scale})`;
}

function resetVideoZoomPan(slot) {
  videoZoomState[slot] = { scale: 1, x: 0, y: 0 };
  const btn = document.getElementById(slot === "A" ? "btn-zoom-a" : "btn-zoom-b");
  if (btn) btn.textContent = "🔍 1x";
  applyVideoTransform(slot);
}

function setupVideoZoomAndPan(slot) {
  const btn = document.getElementById(slot === "A" ? "btn-zoom-a" : "btn-zoom-b");
  const viewport = document.getElementById(slot === "A" ? "viewport-video-a" : "viewport-video-b");
  if (!btn || !viewport) return;

  btn.addEventListener("click", () => {
    const st = videoZoomState[slot];
    if (st.scale === 1) st.scale = 2;
    else if (st.scale === 2) st.scale = 3;
    else { st.scale = 1; st.x = 0; st.y = 0; }
    btn.textContent = `🔍 ${st.scale}x`;
    applyVideoTransform(slot);
  });

  let isPanning = false;
  let startX = 0, startY = 0;

  viewport.addEventListener("pointerdown", (e) => {
    if (videoZoomState[slot].scale <= 1) return;
    isPanning = true;
    startX = e.clientX - videoZoomState[slot].x;
    startY = e.clientY - videoZoomState[slot].y;
    viewport.setPointerCapture(e.pointerId);
  });

  viewport.addEventListener("pointermove", (e) => {
    if (!isPanning) return;
    const st = videoZoomState[slot];
    const maxOffset = (st.scale - 1) * 90;
    st.x = Math.max(-maxOffset, Math.min(maxOffset, e.clientX - startX));
    st.y = Math.max(-maxOffset * 1.4, Math.min(maxOffset * 1.4, e.clientY - startY));
    applyVideoTransform(slot);
  });

  viewport.addEventListener("pointerup", () => { isPanning = false; });
}

setupVideoZoomAndPan("A");
setupVideoZoomAndPan("B");
let isVideoSyncLocked = true;
let currentVideoPlaybackRate = 1.0;

const playerA = document.getElementById("player-video-a");
const playerB = document.getElementById("player-video-b");
const seekA = document.getElementById("seek-video-a");
const seekB = document.getElementById("seek-video-b");
const timeTagA = document.getElementById("time-video-a");
const timeTagB = document.getElementById("time-video-b");

function wrapLoopTime(timeSec, duration) {
  if (!duration || isNaN(duration) || duration <= 0) return 0;
  return ((timeSec % duration) + duration) % duration;
}

// Seek anti-coda pilotato dall'evento 'seeked' (zero scatti su Safari/iPhone)
function queueSmoothVideoSeek(player, targetTime, seekEl, timeTagEl) {
  if (!player || !player.src || isNaN(player.duration) || player.duration <= 0) return;
  const wrapped = wrapLoopTime(targetTime, player.duration);
  player._virtualTime = wrapped;
  player._targetSeekTime = wrapped;

  if (seekEl && !seekEl.dataset.dragging) seekEl.value = wrapped;
  if (timeTagEl) timeTagEl.textContent = wrapped.toFixed(2) + "s";

  if (!player._isSeekingNow) {
    player._isSeekingNow = true;
    player.currentTime = wrapped;
  }
}

function bindVideoScrubber(player, seekEl, timeTagEl) {
  if (!player || !seekEl) return;

  player.addEventListener("loadedmetadata", () => {
    player.loop = true;
    seekEl.max = player.duration || 10;
    seekEl.value = 0;
    player._virtualTime = 0;
    if (timeTagEl) timeTagEl.textContent = "0.00s";
  });

  player.addEventListener("seeked", () => {
    if (player._targetSeekTime !== undefined && Math.abs(player.currentTime - player._targetSeekTime) > 0.015) {
      player.currentTime = player._targetSeekTime;
    } else {
      player._isSeekingNow = false;
    }
  });

  player.addEventListener("timeupdate", () => {
    if (!player.paused) {
      player._virtualTime = player.currentTime;
      if (!seekEl.dataset.dragging) seekEl.value = player.currentTime;
      if (timeTagEl) timeTagEl.textContent = player.currentTime.toFixed(2) + "s";
    }
  });

  // Fallback loop se il browser ignora player.loop su blob locali
  player.addEventListener("ended", () => {
    if (player.loop) {
      player.currentTime = 0;
      player.play().catch(() => {});
    }
  });

  seekEl.addEventListener("input", () => {
    seekEl.dataset.dragging = "1";
    player.pause();
    const prevTime = player._virtualTime !== undefined ? player._virtualTime : player.currentTime;
    const newTime = parseFloat(seekEl.value);
    const delta = newTime - prevTime;
    queueSmoothVideoSeek(player, newTime, seekEl, timeTagEl);

    if (isVideoSyncLocked) {
      const otherPlayer = (player === playerA) ? playerB : playerA;
      const otherSeek = (player === playerA) ? seekB : seekA;
      const otherTag = (player === playerA) ? timeTagB : timeTagA;
      if (otherPlayer && otherPlayer.src && !isNaN(otherPlayer.duration)) {
        otherPlayer.pause();
        const otherBase = otherPlayer._virtualTime !== undefined ? otherPlayer._virtualTime : otherPlayer.currentTime;
        queueSmoothVideoSeek(otherPlayer, otherBase + delta, otherSeek, otherTag);
      }
    }
  });

  seekEl.addEventListener("change", () => {
    delete seekEl.dataset.dragging;
  });
}

bindVideoScrubber(playerA, seekA, timeTagA);
bindVideoScrubber(playerB, seekB, timeTagB);

function bindJogWheel(wheelId, ridgesId, primaryPlayer, primarySeek, primaryTag, secondaryPlayer, secondarySeek, secondaryTag) {
  const wheelEl = document.getElementById(wheelId);
  const ridgesEl = document.getElementById(ridgesId);
  if (!wheelEl) return;

  let isJogging = false;
  let lastX = 0;
  let ridgeOffset = 0;

  wheelEl.addEventListener("pointerdown", (e) => {
    isJogging = true;
    lastX = e.clientX;
    if (primaryPlayer) {
      primaryPlayer.pause();
      if (primaryPlayer._virtualTime === undefined) primaryPlayer._virtualTime = primaryPlayer.currentTime;
    }
    if (secondaryPlayer && isVideoSyncLocked) {
      secondaryPlayer.pause();
      if (secondaryPlayer._virtualTime === undefined) secondaryPlayer._virtualTime = secondaryPlayer.currentTime;
    }
    wheelEl.setPointerCapture(e.pointerId);
  });

  wheelEl.addEventListener("pointermove", (e) => {
    if (!isJogging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;

    ridgeOffset = (ridgeOffset + dx) % 40;
    if (ridgesEl) ridgesEl.style.transform = `translateX(${ridgeOffset}px)`;

    const dt = dx * 0.005;
    if (primaryPlayer && primaryPlayer.src && !isNaN(primaryPlayer.duration)) {
      const base1 = primaryPlayer._virtualTime !== undefined ? primaryPlayer._virtualTime : primaryPlayer.currentTime;
      queueSmoothVideoSeek(primaryPlayer, base1 + dt, primarySeek, primaryTag);
    }
    if (secondaryPlayer && secondaryPlayer.src && !isNaN(secondaryPlayer.duration) && isVideoSyncLocked) {
      const base2 = secondaryPlayer._virtualTime !== undefined ? secondaryPlayer._virtualTime : secondaryPlayer.currentTime;
      queueSmoothVideoSeek(secondaryPlayer, base2 + dt, secondarySeek, secondaryTag);
    }
  });

  wheelEl.addEventListener("pointerup", () => { isJogging = false; });
  wheelEl.addEventListener("pointercancel", () => { isJogging = false; });
}

bindJogWheel("jog-wheel-a", "jog-ridges-a", playerA, seekA, timeTagA, playerB, seekB, timeTagB);
bindJogWheel("jog-wheel-b", "jog-ridges-b", playerB, seekB, timeTagB, playerA, seekA, timeTagA);

const btnLockEl = document.getElementById("btn-video-lock");
if (btnLockEl) {
  btnLockEl.addEventListener("click", () => {
    isVideoSyncLocked = !isVideoSyncLocked;
    if (isVideoSyncLocked) {
      btnLockEl.textContent = "🔗 Sincronizzati (Loop)";
      btnLockEl.classList.remove("btn-secondary");
      btnLockEl.classList.add("btn-primary");
    } else {
      btnLockEl.textContent = "🔓 Sbloccati (Allinea Start)";
      btnLockEl.classList.remove("btn-primary");
      btnLockEl.classList.add("btn-secondary");
    }
  });
}

const btnPlayPauseEl = document.getElementById("btn-video-play-pause");
if (btnPlayPauseEl) {
  btnPlayPauseEl.addEventListener("click", () => {
    const isAnyPlaying = (playerA && !playerA.paused) || (playerB && !playerB.paused);
    if (isAnyPlaying) {
      if (playerA) playerA.pause();
      if (playerB) playerB.pause();
    } else {
      if (playerA && playerA.src) {
        playerA._isSeekingNow = false;
        playerA.loop = true;
        playerA.playbackRate = currentVideoPlaybackRate;
        playerA.play().catch(() => {});
      }
      if (playerB && playerB.src && isVideoSyncLocked) {
        playerB._isSeekingNow = false;
        playerB.loop = true;
        playerB.playbackRate = currentVideoPlaybackRate;
        playerB.play().catch(() => {});
      }
    }
  });
}

function stepVideoFrames(deltaSec) {
  if (playerA) playerA.pause();
  if (playerB) playerB.pause();
  if (playerA && playerA.src && !isNaN(playerA.duration)) {
    const baseA = playerA._virtualTime !== undefined ? playerA._virtualTime : playerA.currentTime;
    queueSmoothVideoSeek(playerA, baseA + deltaSec, seekA, timeTagA);
  }
  if (playerB && playerB.src && !isNaN(playerB.duration) && isVideoSyncLocked) {
    const baseB = playerB._virtualTime !== undefined ? playerB._virtualTime : playerB.currentTime;
    queueSmoothVideoSeek(playerB, baseB + deltaSec, seekB, timeTagB);
  }
}

const btnFrameBackEl = document.getElementById("btn-frame-back");
if (btnFrameBackEl) btnFrameBackEl.addEventListener("click", () => stepVideoFrames(-0.033));
const btnFrameFwdEl = document.getElementById("btn-frame-fwd");
if (btnFrameFwdEl) btnFrameFwdEl.addEventListener("click", () => stepVideoFrames(0.033));

document.querySelectorAll(".speed-rate-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    currentVideoPlaybackRate = parseFloat(btn.dataset.rate) || 1.0;
    document.querySelectorAll(".speed-rate-btn").forEach(b => {
      b.classList.remove("btn-primary");
      b.classList.add("btn-secondary");
    });
    btn.classList.remove("btn-secondary");
    btn.classList.add("btn-primary");

    if (playerA) playerA.playbackRate = currentVideoPlaybackRate;
    if (playerB) playerB.playbackRate = currentVideoPlaybackRate;
  });
});
// === FINE SEZIONE 13: STUDIO VIDEO & CONFRONTO AFFIANCATO (COACH'S EYE) ===

// === INIZIO SEZIONE 14: TEST ATLETICI A SECCO (IMBRAGO IMU) ===
const ATHLETIC_TEST_DESCS = {
  "10": "Indossa l'imbrago con il Nodo 8 acceso. Premi Avvia, resta fermo 1 secondo in piedi ed esegui un salto verticale esplosivo verso l'alto (CMJ).",
  "11": "Esegui 5 balzi verticali consecutivi sul posto riducendo al minimo il tempo di contatto a terra per massimizzare l'indice di reattività RSI.",
  "12": "Appeso alla sbarra o al Campus Board, esegui una serie di trazioni esplosive massimali, poi premi STOP al termine della serie per vedere velocità e calo fatica.",
  "13": "Posizionati in partenza con l'imbrago. Al segnale acustico esegui lo stacco esplosivo per misurare l'accelerazione del bacino nei primi 0.6 secondi.",
  "14": "Sali su un box (30-50cm) con l'imbrago. Premi Avvia, lasciati cadere a terra e rimbalza subito verso l'alto riducendo al minimo il tempo di contatto al suolo."
};

let currentPendingTestResult = null;
let currentAthleticTestsHistory = [];

const selTestTypeEl = document.getElementById("athletic-test-type");
if (selTestTypeEl) {
  selTestTypeEl.addEventListener("change", () => {
    const descEl = document.getElementById("athletic-test-desc");
    if (descEl) descEl.textContent = ATHLETIC_TEST_DESCS[selTestTypeEl.value] || "";
    resetTestDisplayUI();
    renderAthleticTestsHistory();
  });
}

function resetTestDisplayUI() {
  const code = selTestTypeEl ? selTestTypeEl.value : "10";
  const mainEl = document.getElementById("test-main-value");
  const subEl = document.getElementById("test-sub-metrics");
  const saveBtn = document.getElementById("btn-save-test");
  if (saveBtn) saveBtn.classList.add("hidden");
  currentPendingTestResult = null;

  if (mainEl) mainEl.textContent = (code === "10" || code === "11" || code === "14") ? "--.- cm" : (code === "12" ? "--.-- m/s" : "--.-- G");
  if (subEl) subEl.innerHTML = `<span>--</span><span>--</span>`;
}


const btnStartTestEl = document.getElementById("btn-start-test");
const btnStopTestEl = document.getElementById("btn-stop-test");

if (btnStartTestEl) {
  btnStartTestEl.addEventListener("click", async () => {
    if (!espRxChar) return alert("Connetti prima l'ESP32 Master in alto!");
    const code = selTestTypeEl ? selTestTypeEl.value : "10";
    resetTestDisplayUI();

    btnStartTestEl.classList.add("hidden");
    if (btnStopTestEl) btnStopTestEl.classList.remove("hidden");

    document.getElementById("test-status-text").innerHTML = `<span style="color:#facc15">⏳ Calibrazione 1s... Resta fermo!</span>`;
    playBeep(520, 0.15);
    await new Promise(r => setTimeout(r, 900));

    playBeep(880, 0.25);
    document.getElementById("test-status-text").innerHTML = `<span style="color:#22c55e">🔥 ESEGUI IL TEST ORA!</span>`;
    await sendEspCommand(`TEST:${code}`);
  });
}

if (btnStopTestEl) {
  btnStopTestEl.addEventListener("click", async () => {
    await sendEspCommand("TEST_STOP");
    btnStopTestEl.classList.add("hidden");
    if (btnStartTestEl) btnStartTestEl.classList.remove("hidden");
    document.getElementById("test-status-text").textContent = "Test fermato";
  });
}

function handleIncomingTestResult(msg) {
  // Formato: TEST_RES:<testType>:<v1>:<v2>:<v3>
  const parts = msg.split(":");
  const tType = parseInt(parts[1]);
  const v1 = parseFloat(parts[2]);
  const v2 = parseFloat(parts[3]);
  const v3 = parseFloat(parts[4]);

  if (btnStopTestEl) btnStopTestEl.classList.add("hidden");
  if (btnStartTestEl) btnStartTestEl.classList.remove("hidden");
  playBeep(980, 0.3);

  const mainEl = document.getElementById("test-main-value");
  const subEl = document.getElementById("test-sub-metrics");
  const statusEl = document.getElementById("test-status-text");
  const saveBtn = document.getElementById("btn-save-test");

  let labelName = "Salto CMJ";
  let unit = "cm";
  if (tType === 1) {
    labelName = "Salto CMJ"; unit = "cm";
    if (mainEl) mainEl.textContent = `${v1.toFixed(1)} cm`;
    if (subEl) subEl.innerHTML = `<span>🚀 Decollo: <strong>${v2.toFixed(2)} m/s</strong></span><span>⚡ Spinta: <strong>${v3.toFixed(2)} G</strong></span>`;
  } else if (tType === 2) {
    labelName = "Balzi Pliometrici"; unit = "cm";
    if (mainEl) mainEl.textContent = `${v1.toFixed(1)} cm`;
    if (subEl) subEl.innerHTML = `<span>⏱️ Contatto: <strong>${Math.round(v2)} ms</strong></span><span>📈 RSI: <strong>${v3.toFixed(2)}</strong></span>`;
  } else if (tType === 3) {
    labelName = "Trazioni Esplosive"; unit = "m/s";
    if (mainEl) mainEl.textContent = `${v1.toFixed(2)} m/s`;
    if (subEl) subEl.innerHTML = `<span>📉 Calo Fatica: <strong>${v2.toFixed(1)}%</strong></span><span>📏 Corsa: <strong>${Math.round(v3)} cm</strong></span>`;
  } else if (tType === 4) {
    labelName = "Esplosività Start"; unit = "G";
    if (mainEl) mainEl.textContent = `${v1.toFixed(2)} G`;
    if (subEl) subEl.innerHTML = `<span>⚡ Vel. 0.6s: <strong>${v2.toFixed(2)} m/s</strong></span><span>⏱️ Finestra: <strong>650 ms</strong></span>`;
  } else if (tType === 5) {
  labelName = "Drop Jump (Box)"; unit = "cm";
  if (mainEl) mainEl.textContent = `${v1.toFixed(1)} cm`;
  if (subEl) subEl.innerHTML = `<span>⏱️ Contatto: <strong>${Math.round(v2)} ms</strong></span><span>📈 RSI: <strong>${v3.toFixed(2)}</strong></span>`;
  }

  if (statusEl) statusEl.innerHTML = `<span class="pb-better">✅ ${labelName} rilevato!</span>`;
  if (saveBtn) saveBtn.classList.remove("hidden");

  currentPendingTestResult = {
    testCode: String(tType + 9),
    testName: labelName,
    mainValue: v1,
    unit,
    v2,
    v3,
    timestamp: new Date().toISOString()
  };
}

const btnSaveTestEl = document.getElementById("btn-save-test");
if (btnSaveTestEl) {
  btnSaveTestEl.addEventListener("click", async () => {
    if (!currentAthlete) return alert("Seleziona prima un atleta in alto!");
    if (!currentPendingTestResult) return;

    const record = {
      athleteId: currentAthlete.id,
      athleteName: currentAthlete.name,
      ...currentPendingTestResult
    };

    if (!isDemoMode && db) {
      await db.collection("athletic_tests").add(record);
    }
    currentAthleticTestsHistory.unshift(record);
    btnSaveTestEl.classList.add("hidden");
    alert("✅ Risultato test salvato nello storico dell'atleta!");
    renderAthleticTestsHistory();
  });
}

async function loadAthleticTestsHistory() {
  if (!currentAthlete) {
    currentAthleticTestsHistory = [];
    renderAthleticTestsHistory();
    return;
  }
  if (!isDemoMode && db) {
    try {
      const snap = await db.collection("athletic_tests")
        .where("athleteId", "==", currentAthlete.id)
        .limit(40)
        .get();
      currentAthleticTestsHistory = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    } catch (e) {
      console.error("Errore lettura test atletici:", e);
    }
  }
  renderAthleticTestsHistory();
}

function renderAthleticTestsHistory() {
  const listEl = document.getElementById("athletic-tests-history");
  const pbEl = document.getElementById("test-pb-display");
  if (!listEl) return;

  const activeCode = selTestTypeEl ? selTestTypeEl.value : "10";
  const filtered = currentAthleticTestsHistory.filter(t => t.testCode === activeCode);

  if (filtered.length === 0) {
    if (pbEl) pbEl.textContent = "--";
    listEl.innerHTML = `<p class="empty-msg">Nessun risultato salvato per questo test.</p>`;
    return;
  }

  const bestVal = Math.max(...filtered.map(t => t.mainValue));
  if (pbEl) pbEl.textContent = `${bestVal.toFixed(activeCode === "10" || activeCode === "11" || activeCode === "14" ? 1 : 2)} ${filtered[0].unit}`;

  listEl.innerHTML = filtered.map(t => {
    const dt = new Date(t.timestamp);
    const dateStr = dt.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" }) + " " +
                    dt.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
    return `
      <div class="history-item">
        <div>
          <strong>${t.mainValue.toFixed(activeCode === "10" || activeCode === "11" || activeCode === "14" ? 1 : 2)} ${t.unit}</strong> (${t.testName})<br/>
          <small style="color:var(--text-muted)">${dateStr}</small>
        </div>
        <span style="font-size:0.78rem; color:var(--text-muted);">${t.v2.toFixed(2)} / ${t.v3.toFixed(2)}</span>
      </div>
    `;
  }).join("");
}

// Aggancia il caricamento dei test atletici quando si cambia atleta o scheda
const origSelectAthEl = document.getElementById("select-athlete");
if (origSelectAthEl) {
  origSelectAthEl.addEventListener("change", () => {
    resetTestDisplayUI();
    loadAthleticTestsHistory();
  });
}
// === FINE SEZIONE 14: TEST ATLETICI A SECCO (IMBRAGO IMU) ===
