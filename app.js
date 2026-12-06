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

let activeNodes = new Array(2, 3, 4, 5, 6, 7); // ID pulsanti attivi
let nodeBatteries = {}; // { 2: 95, 3: 88, ... }
let currentAthlete = null;
let athletesList = [];
let currentRunsHistory = [];

let liveBpm = 0;
let maxRunBpm = 0;
let splits = []; // { index, label, timeSec, deltaSec, bpm }
let hitNodesInRun = new Set();

// Altimetro BMP390 (Abilitabile/Disabilitabile)
let altimeterEnabled = false;
let currentAltitude = 0.0;
let holdsMap = [
  { name: "Partenza", height: 1.2 },
  { name: "Metà Parete", height: 5.0 },
  { name: "Lancio Chiave", height: 7.5 },
  { name: "Top", height: 10.0 }
];
let triggeredHolds = new Set();

// Variabili Giochi Reattività
let reactTargetNode = null;
let reactTargetColor = "G";
let reactStepStartTime = 0;
let memorySequence = [];
let memoryUserIndex = 0;
let vsScores = { blue: 0, yellow: 0 };
let vsNodeBlue = null, vsNodeYellow = null;
// === FINE SEZIONE 3: STATO GLOBALE APPLICAZIONE ===


// === INIZIO SEZIONE 4: AUDIO SYNTH (BEEP PARTENZA E FEEDBACK) ===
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
// === FINE SEZIONE 4: AUDIO SYNTH (BEEP PARTENZA E FEEDBACK) ===

// === INIZIO SEZIONE 5: LOGIN E NAVIGAZIONE ===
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
  athletesList = [
    { id: "demo1", name: "Marco Rossi (Demo)", birthYear: 2006, pb: 6.420 },
    { id: "demo2", name: "Giulia Bianchi (Demo)", birthYear: 2008, pb: 7.150 }
  ];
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
  loadAthletes();
}

document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(t => t.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
    if (btn.dataset.tab === "tab-history") updateHistoryView();
  });
});

document.getElementById("mode-speed-btn").addEventListener("click", () => {
  if (isRunning) return;
  currentMode = "speed";
  document.getElementById("mode-speed-btn").classList.add("active");
  document.getElementById("mode-react-btn").classList.remove("active");
  document.getElementById("react-options").classList.add("hidden");
  document.getElementById("vs-scoreboard").classList.add("hidden");
  document.getElementById("standard-timer-display").classList.remove("hidden");
  document.getElementById("splits-title").textContent = "Dettaglio Intertempi & Split";
});

document.getElementById("mode-react-btn").addEventListener("click", () => {
  if (isRunning) return;
  currentMode = "react";
  document.getElementById("mode-react-btn").classList.add("active");
  document.getElementById("mode-speed-btn").classList.remove("active");
  document.getElementById("react-options").classList.remove("hidden");
  document.getElementById("splits-title").textContent = "Tempi di Reazione";
});

document.getElementById("react-game-type").addEventListener("change", (e) => {
  const isVs = e.target.value === "1vs1";
  document.getElementById("vs-scoreboard").classList.toggle("hidden", !isVs);
  document.getElementById("standard-timer-display").classList.toggle("hidden", isVs);
  document.getElementById("react-target-row").classList.toggle("hidden", isVs || e.target.value === "memory");
});

document.getElementById("toggle-altimeter").addEventListener("change", (e) => {
  altimeterEnabled = e.target.checked;
  sendEspCommand(altimeterEnabled ? "ALT:1" : "ALT:0");
});
// === FINE SEZIONE 5: LOGIN E NAVIGAZIONE ===


// === INIZIO SEZIONE 6: CONNESSIONI BLUETOOTH BLE ===
let respondedPongNodes = new Set();

function updateHrReadinessBar() {
  const box = document.getElementById("hr-readiness-box");
  const textEl = document.getElementById("hr-readiness-text");
  const fillEl = document.getElementById("hr-bar-fill");
  if (!box || !textEl || !fillEl) return;

  const targetHr = parseInt(document.getElementById("athlete-target-hr").value) || 120;

  if (!liveBpm || liveBpm <= 0) {
    box.className = "hr-readiness-box waiting";
    textEl.textContent = "❤️ Connetti fascia cardio per stato recupero";
    fillEl.style.width = "0%";
    return;
  }

  if (liveBpm <= targetHr) {
    box.className = "hr-readiness-box ready";
    textEl.textContent = `✅ PRONTO A PARTIRE: ${liveBpm} / ${targetHr} BPM`;
    fillEl.style.width = "100%";
  } else {
    box.className = "hr-readiness-box recovering";
    const diff = liveBpm - targetHr;
    textEl.textContent = `⏳ RECUPERO IN CORSO: ${liveBpm} / ${targetHr} BPM (-${diff} al via)`;
    // Barra proporzionale: scende verso il 100% man mano che il cuore si avvicina al target
    const pct = Math.max(10, Math.min(95, Math.round((targetHr / liveBpm) * 100)));
    fillEl.style.width = pct + "%";
  }
}

document.getElementById("btn-ble-esp").addEventListener("click", async () => {
  try {
    espDevice = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: "SpeedClimb" }],
      optionalServices: [ESP_SERVICE_UUID]
    });
    const server = await espDevice.gatt.connect();
    const service = await server.getPrimaryService(ESP_SERVICE_UUID);
    const txChar = await service.getCharacteristic(ESP_CHAR_TX_UUID);
    espRxChar = await service.getCharacteristic(ESP_CHAR_RX_UUID);

    await txChar.startNotifications();
    txChar.addEventListener("characteristicvaluechanged", handleEspNotification);

    const btn = document.getElementById("btn-ble-esp");
    btn.classList.remove("disconnected");
    btn.classList.add("connected");
    document.getElementById("esp-status").textContent = "OK";
    
    sendEspCommand(altimeterEnabled ? "ALT:1" : "ALT:0");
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

    if (msg.startsWith("PONG:")) {
      const nodeId = parseInt(msg.split(":")[1]);
      if (!isNaN(nodeId)) {
        respondedPongNodes.add(nodeId);
        setNodeVisual(nodeId, "lit-green");
      }
    } else if (msg.startsWith("HIT:")) {
      const nodeId = parseInt(msg.split(":")[1]);
      if (!isNaN(nodeId)) onSensorTriggered(nodeId);
    } else if (msg.startsWith("ALT:") && altimeterEnabled) {
      currentAltitude = parseFloat(msg.split(":")[1]);
      document.getElementById("live-altitude").textContent = currentAltitude.toFixed(2) + " m";
      if (isRunning && currentMode === "speed") checkAltimeterHolds(currentAltitude);
    } else if (msg.startsWith("BAT:")) {
      const parts = msg.split(":");
      nodeBatteries[parseInt(parts[1])] = parseInt(parts[2]);
      renderNodesGrid();
    }
  }
}

document.getElementById("btn-ble-hr").addEventListener("click", async () => {
  try {
    hrDevice = await navigator.bluetooth.requestDevice({
      filters: [{ services: [HR_SERVICE_UUID] }]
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
      if (isRunning && liveBpm > maxRunBpm) maxRunBpm = liveBpm;
      updateHrReadinessBar();
    });

    const btn = document.getElementById("btn-ble-hr");
    btn.classList.remove("disconnected");
    btn.classList.add("connected");
  } catch (err) {
    alert("Connessione Fascia Cardio non riuscita: " + err.message);
  }
});
// === FINE SEZIONE 6: CONNESSIONI BLUETOOTH BLE ===


// === INIZIO SEZIONE 7: LOGICA CRONOMETRO, SPEED PARETE E ALTIMETRO ===
document.getElementById("btn-start").addEventListener("click", async () => {
  if (activeNodes.length === 0) return alert("Seleziona almeno un pulsante attivo nelle impostazioni!");
  
  clearInterval(hrrInterval);
  document.getElementById("hrr-badge").classList.add("hidden");
  document.getElementById("save-panel").classList.add("hidden");

  splits = [];
  hitNodesInRun.clear();
  triggeredHolds.clear();
  maxRunBpm = liveBpm;
  renderSplitsTable();
  resetNodesVisual();

  // TEST AUTOMATICO DI CONNESSIONE PULSANTI (450ms)
  if (espRxChar) {
    document.getElementById("pb-diff").textContent = "Verifica pulsanti...";
    respondedPongNodes.clear();
    await sendEspCommand("CHECK");
    await new Promise(r => setTimeout(r, 450));

    const missingNodes = activeNodes.filter(id => !respondedPongNodes.has(id));
    if (missingNodes.length > 0) {
      missingNodes.forEach(id => setNodeVisual(id, "lit-red"));
      playBeep(220, 0.3, "sawtooth");
      document.getElementById("pb-diff").textContent = "Errore connessione pulsanti!";
      alert(`⚠️ Pulsanti non collegati: ${missingNodes.map(id => "P" + id).join(", ")}.\nControlla che siano accesi oppure disattivali in ⚙️ Hardware.`);
      return;
    }
    document.getElementById("pb-diff").textContent = `Tutti i ${activeNodes.length} pulsanti OK!`;
    await new Promise(r => setTimeout(r, 300));
  }

  // Sequenza acustica "Pronti - Via"
  document.getElementById("pb-diff").textContent = "Pronti...";
  playBeep(440, 0.2);
  await new Promise(r => setTimeout(r, 900));
  playBeep(440, 0.2);
  await new Promise(r => setTimeout(r, 900));
  playBeep(880, 0.35);

  isRunning = true;
  startTime = performance.now();
  document.getElementById("btn-start").classList.add("hidden");
  document.getElementById("btn-stop").classList.remove("hidden");
  document.getElementById("pb-diff").textContent = "In corso...";

  if (altimeterEnabled) sendEspCommand("ALT_ZERO");

  if (currentMode === "speed") {
    activeNodes.forEach(id => {
      sendEspCommand(`LED:${id}:G`);
      setNodeVisual(id, "lit-green");
    });
    timerInterval = setInterval(updateStandardClock, 16);
  } else {
    startReactionGame();
  }
});

document.getElementById("btn-stop").addEventListener("click", () => stopSession(false));

function updateStandardClock() {
  const elapsed = (performance.now() - startTime) / 1000;
  document.getElementById("main-clock").textContent = elapsed.toFixed(3);
}

function onSensorTriggered(nodeId) {
  if (!isRunning || !activeNodes.includes(nodeId)) return;
  const nowSec = (performance.now() - startTime) / 1000;

  if (currentMode === "speed") {
    if (hitNodesInRun.has(nodeId)) return;
    hitNodesInRun.add(nodeId);
    playBeep(660, 0.1);
    setNodeVisual(nodeId, "hit");
    sendEspCommand(`LED:${nodeId}:O`);

    const prevTime = splits.length > 0 ? splits[splits.length - 1].timeSec : 0;
    splits.push({
      index: splits.length + 1,
      label: `Pulsante P${nodeId}`,
      timeSec: nowSec,
      deltaSec: nowSec - prevTime,
      bpm: liveBpm
    });
    renderSplitsTable();

    if (hitNodesInRun.size >= activeNodes.length) {
      stopSession(true);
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
      splits.push({
        index: splits.length + 1,
        label: `📏 ${hold.name} (${hold.height}m)`,
        timeSec: nowSec,
        deltaSec: nowSec - prevTime,
        bpm: liveBpm
      });
      renderSplitsTable();
    }
  });
}
// === FINE SEZIONE 7: LOGICA CRONOMETRO, SPEED PARETE E ALTIMETRO ===

// === INIZIO SEZIONE 8: GIOCHI REATTIVITÀ RGB ===
function startReactionGame() {
  const game = document.getElementById("react-game-type").value;
  sendEspCommand("ALL_OFF");

  if (game === "classic" || game === "feint") {
    timerInterval = setInterval(updateStandardClock, 16);
    nextReactionStep();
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
        stopSession(true);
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
  const targetHits = parseInt(document.getElementById("react-target-hits").value);
  if (splits.length >= targetHits) return stopSession(true);

  sendEspCommand("ALL_OFF");
  resetNodesVisual();

  const randNode = activeNodes[Math.floor(Math.random() * activeNodes.length)];
  reactTargetNode = randNode;
  reactStepStartTime = performance.now();

  if (game === "classic") {
    reactTargetColor = "G";
    sendEspCommand(`LED:${randNode}:G`);
    setNodeVisual(randNode, "lit-green");
  } else if (game === "feint") {
    const isGreen = Math.random() < 0.7;
    reactTargetColor = isGreen ? "G" : "R";
    sendEspCommand(`LED:${randNode}:${reactTargetColor}`);
    setNodeVisual(randNode, isGreen ? "lit-green" : "lit-red");

    if (!isGreen) {
      setTimeout(() => {
        if (isRunning && reactTargetNode === randNode && reactTargetColor === "R") {
          nextReactionStep();
        }
      }, 1200);
    }
  }
}

function spawn1vs1Target(player) {
  const available = activeNodes.filter(id => id !== vsNodeBlue && id !== vsNodeYellow);
  const pool = available.length > 0 ? available : activeNodes;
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
  document.getElementById("pb-diff").textContent = `Livello ${memorySequence.length}: Osserva!`;

  for (const id of memorySequence) {
    await new Promise(r => setTimeout(r, 400));
    sendEspCommand(`LED:${id}:B`);
    setNodeVisual(id, "lit-blue");
    playBeep(520, 0.15);
    await new Promise(r => setTimeout(r, 450));
    sendEspCommand(`LED:${id}:O`);
    resetNodesVisual();
  }

  // Arma tutti i pulsanti in modalità silenziosa 'M' (LED spenti ma laser attivi)
  isShowingMemorySeq = false;
  activeNodes.forEach(id => sendEspCommand(`LED:${id}:M`));
  document.getElementById("pb-diff").textContent = "Tocca a te!";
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
        label: `⚡ Pulsante P${nodeId}`,
        timeSec: nowSec,
        deltaSec: reactionTime,
        bpm: liveBpm
      });
    }
    renderSplitsTable();
    nextReactionStep();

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
      // Ri-arma il pulsante colpito nel caso nella sequenza ci sia due volte di fila lo stesso pulsante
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
      stopSession(true);
    }
  }
}

function stopSession(completed) {
  isRunning = false;
  clearInterval(timerInterval);
  sendEspCommand("ALL_OFF");
  document.getElementById("btn-start").classList.remove("hidden");
  document.getElementById("btn-stop").classList.add("hidden");

  const finalTime = parseFloat(document.getElementById("main-clock").textContent);

  if (completed && splits.length > 0) {
    playBeep(980, 0.4);
    document.getElementById("save-panel").classList.remove("hidden");

    if (currentMode === "speed" && currentAthlete && currentAthlete.pb) {
      const diff = finalTime - currentAthlete.pb;
      const diffEl = document.getElementById("pb-diff");
      if (diff < 0) {
        diffEl.innerHTML = `<span class="pb-better">NUOVO RECORD! (${diff.toFixed(3)}s)</span>`;
      } else {
        diffEl.innerHTML = `<span class="pb-worse">+${diff.toFixed(3)}s dal PB</span>`;
      }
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
// === FINE SEZIONE 8: GIOCHI REATTIVITÀ RGB ===


// === INIZIO SEZIONE 9: AGGIORNAMENTO UI E IMPOSTAZIONI HARDWARE ===
function renderNodesGrid() {
  const grid = document.getElementById("nodes-status-grid");
  grid.innerHTML = "";
  [2, 3, 4, 5, 6, 7].forEach(id => {
    const bat = nodeBatteries[id] !== undefined ? `🔋${nodeBatteries[id]}%` : "🔋--";
    const active = activeNodes.includes(id) ? "" : "style='opacity:0.3'";
    grid.innerHTML += `<div id="node-pill-${id}" class="node-pill" ${active}>P${id}<small>${bat}</small></div>`;
  });
}

function setNodeVisual(id, cls) {
  const el = document.getElementById(`node-pill-${id}`);
  if (!el) return;
  el.className = "node-pill " + cls;
}

function resetNodesVisual() {
  [2, 3, 4, 5, 6, 7].forEach(id => setNodeVisual(id, ""));
}

function renderSplitsTable() {
  const tbody = document.getElementById("splits-body");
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
  container.innerHTML = [2, 3, 4, 5, 6, 7].map(id => `
    <label>
      <input type="checkbox" value="${id}" ${activeNodes.includes(id) ? "checked" : ""} onchange="toggleActiveNode(${id}, this.checked)" />
      Pulsante P${id}
    </label>
  `).join("");
}

window.toggleActiveNode = (id, checked) => {
  if (checked && !activeNodes.includes(id)) activeNodes.push(id);
  if (!checked) activeNodes = activeNodes.filter(n => n !== id);
  activeNodes.sort();
  renderNodesGrid();
};

document.getElementById("dist-slider").addEventListener("input", (e) => {
  document.getElementById("dist-val").textContent = e.target.value + " mm";
});

window.sendSensorDistance = (mm) => {
  document.getElementById("dist-slider").value = mm;
  document.getElementById("dist-val").textContent = mm + " mm";
  sendEspCommand(`DIST:${mm}`);
};

function renderHoldsMap() {
  const list = document.getElementById("holds-map-list");
  list.innerHTML = holdsMap.map((h, i) => `
    <div class="history-item">
      <span><strong>${h.name}</strong>: ${h.height.toFixed(2)} m</span>
      <button class="btn btn-small btn-danger" onclick="removeHold(${i})">X</button>
    </div>
  `).join("");
}

document.getElementById("btn-add-hold").addEventListener("click", () => {
  const name = document.getElementById("new-hold-name").value.trim();
  const height = parseFloat(document.getElementById("new-hold-height").value);
  if (!name || isNaN(height)) return;
  holdsMap.push({ name, height });
  holdsMap.sort((a, b) => a.height - b.height);
  document.getElementById("new-hold-name").value = "";
  document.getElementById("new-hold-height").value = "";
  renderHoldsMap();
});

window.removeHold = (idx) => {
  holdsMap.splice(idx, 1);
  renderHoldsMap();
};
// === FINE SEZIONE 9: AGGIORNAMENTO UI E IMPOSTAZIONI HARDWARE ===

// === INIZIO SEZIONE 10: FIREBASE CRUD, GRAFICI E CSV ===
async function loadAthletes() {
  if (!isDemoMode && db) {
    const snap = await db.collection("athletes").orderBy("name").get();
    athletesList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  const sel = document.getElementById("select-athlete");
  sel.innerHTML = `<option value="">-- Seleziona Atleta --</option>` +
    athletesList.map(a => `<option value="${a.id}">${a.name}</option>`).join("");
}

document.getElementById("select-athlete").addEventListener("change", (e) => {
  currentAthlete = athletesList.find(a => a.id === e.target.value) || null;
  document.getElementById("athlete-pb").textContent = currentAthlete && currentAthlete.pb
    ? currentAthlete.pb.toFixed(3) + " s" : "--.--- s";
  
  const savedTarget = (currentAthlete && currentAthlete.targetHr) ? currentAthlete.targetHr : 120;
  document.getElementById("athlete-target-hr").value = savedTarget;
  updateHrReadinessBar();
  loadAthleteHistory();
});

// Salva automaticamente su Firebase quando modifichi la soglia BPM nella barra atleta
document.getElementById("athlete-target-hr").addEventListener("change", async (e) => {
  const newTarget = parseInt(e.target.value) || 120;
  updateHrReadinessBar();
  if (currentAthlete) {
    currentAthlete.targetHr = newTarget;
    if (!isDemoMode && db) {
      await db.collection("athletes").doc(currentAthlete.id).update({ targetHr: newTarget });
    }
  }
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
  const targetHr = parseInt(document.getElementById("new-athlete-target-hr").value) || 120;
  if (!name) return;

  const newAth = { name, birthYear, pb: null, targetHr };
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
  document.getElementById("athlete-target-hr").value = targetHr;
  updateHrReadinessBar();
  document.getElementById("modal-athlete").classList.add("hidden");
});

document.getElementById("btn-save-run").addEventListener("click", async () => {
  if (!currentAthlete) return alert("Seleziona prima un atleta!");
  const totalTime = parseFloat(document.getElementById("main-clock").textContent);
  const outcome = document.querySelector('input[name="outcome"]:checked').value;
  const notes = document.getElementById("run-notes").value.trim();

  const runData = {
    athleteId: currentAthlete.id,
    athleteName: currentAthlete.name,
    mode: currentMode,
    totalTime,
    outcome,
    notes,
    maxBpm: maxRunBpm,
    splits,
    timestamp: new Date().toISOString()
  };

  if (!isDemoMode && db) {
    await db.collection("runs").add(runData);
    if (currentMode === "speed" && outcome === "Valida" && (!currentAthlete.pb || totalTime < currentAthlete.pb)) {
      currentAthlete.pb = totalTime;
      await db.collection("athletes").doc(currentAthlete.id).update({ pb: totalTime });
      document.getElementById("athlete-pb").textContent = totalTime.toFixed(3) + " s";
    }
  } else {
    currentRunsHistory.unshift(runData);
  }

  alert("Prova salvata con successo!");
  document.getElementById("save-panel").classList.add("hidden");
  document.getElementById("run-notes").value = "";
  loadAthleteHistory();
});

async function loadAthleteHistory() {
  if (!currentAthlete) return;
  if (!isDemoMode && db) {
    const snap = await db.collection("runs")
      .where("athleteId", "==", currentAthlete.id)
      .orderBy("timestamp", "desc")
      .limit(30)
      .get();
    currentRunsHistory = snap.docs.map(d => d.data());
  }
  updateHistoryView();
}

let perfChart = null;
function updateHistoryView() {
  const listEl = document.getElementById("history-list");
  if (currentRunsHistory.length === 0) {
    listEl.innerHTML = `<p class="empty-msg">Nessuna prova salvata per questo atleta.</p>`;
    return;
  }

  const validSpeed = currentRunsHistory.filter(r => r.mode === "speed" && r.outcome === "Valida");
  if (validSpeed.length > 0) {
    const best = Math.min(...validSpeed.map(r => r.totalTime));
    const avg = validSpeed.reduce((acc, r) => acc + r.totalTime, 0) / validSpeed.length;
    document.getElementById("kpi-best").textContent = best.toFixed(3) + "s";
    document.getElementById("kpi-avg").textContent = avg.toFixed(3) + "s";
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


