import { Game } from './game/Game.js';

const canvas = document.getElementById('game-canvas');

const ui = {
  startOverlay: document.getElementById('start-overlay'),
  startBtn: document.getElementById('start-btn'),
  startBestRow: document.getElementById('start-best-row'),
  startBestTime: document.getElementById('start-best-time'),

  hud: document.getElementById('hud'),
  hudCheckpoint: document.getElementById('hud-checkpoint'),
  hudProgressFill: document.getElementById('hud-progress-fill'),
  hudTimer: document.getElementById('hud-timer'),
  hudSplitDelta: document.getElementById('hud-split-delta'),
  hudToast: document.getElementById('hud-toast'),
  hudHints: document.getElementById('hud-hints'),
  hudSpeed: document.getElementById('hud-speed'),
  hudDrop: document.getElementById('hud-drop'),
  hopMeterWrap: document.getElementById('hop-meter-wrap'),
  hopMeterFill: document.getElementById('hop-meter-fill'),

  inclinometer: document.getElementById('inclinometer'),
  inclinometerTarget: document.getElementById('inclinometer-target'),
  inclinometerBike: document.getElementById('inclinometer-bike'),
  inclinometerLabel: document.getElementById('inclinometer-label'),
  inclinometerDeg: document.getElementById('inclinometer-deg'),

  speedVignette: document.getElementById('speed-vignette'),
  crashFlash: document.getElementById('crash-flash'),

  btnMute: document.getElementById('btn-mute'),
  btnReset: document.getElementById('btn-reset'),
  iconAudioOn: document.getElementById('icon-audio-on'),
  iconAudioOff: document.getElementById('icon-audio-off'),

  finishOverlay: document.getElementById('finish-overlay'),
  finishTime: document.getElementById('finish-time'),
  finishBest: document.getElementById('finish-best'),
  finishNewBest: document.getElementById('finish-new-best'),
  finishTopSpeed: document.getElementById('finish-top-speed'),
  finishClean: document.getElementById('finish-clean'),
  finishCrashes: document.getElementById('finish-crashes'),
  finishSplits: document.getElementById('finish-splits'),
  restartBtn: document.getElementById('restart-btn'),
};

const game = new Game(canvas, ui);

ui.startBtn.addEventListener('click', () => game.start());
ui.restartBtn.addEventListener('click', () => game.start());
ui.btnReset.addEventListener('click', () => game.resetToCheckpoint());
ui.btnMute.addEventListener('click', () => game.toggleMute());

// Expose lightweight debug hook for automated browser inspection if needed
window.__RIDGEFALL__ = game;
