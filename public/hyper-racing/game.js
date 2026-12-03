const SUPABASE_URL = 'https://ehgkvthcwfullihgfxym.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVoZ2t2dGhjd2Z1bGxpaGdmeHltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE5MjUxNDksImV4cCI6MjEwNzUwMTE0OX0.-ygv4Dz3CRXcPWbgO7FFA_1pzoTWgiIl0SRJpDmgr0I';
// Supabase is optional for local play: a blocked CDN must never stop the game menu from loading.
const racingSupabase = window.supabase?.createClient ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

let scene, camera, renderer, car, aiCars = [];
let selectedCar = 0, selectedPark = 0;
let cars = [
  { name: 'Hyper Red', color: 0xff2222, speed: 1.2 },
  { name: 'Night Blue', color: 0x2244ff, speed: 1.05 },
  { name: 'Forest Green', color: 0x22aa44, speed: 0.95 },
  { name: 'Gold Legend', color: 0xffd700, speed: 1.15 }
];
let parks = ['City Circuit', 'Forest Park Trail', 'Desert Highway', 'Night Neon Track'];
let inRace = false, velocity = 0, keys = {};
let roomCode = '', currentRoomId = null, musicPlaying = false, audioCtx, oscillators = [];

function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);
  scene.fog = new THREE.Fog(0x87ceeb, 40, 250);
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('canvas'), antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const ambient = new THREE.AmbientLight(0x404060, 0.7);
  scene.add(ambient);
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
  dirLight.position.set(60, 120, 40);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  scene.add(dirLight);

  // Better road
  const roadGeo = new THREE.PlaneGeometry(300, 300);
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  scene.add(road);

  for (let i = -140; i < 140; i += 8) {
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 3.5), new THREE.MeshBasicMaterial({ color: 0xffff00 }));
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(0, 0.02, i);
    scene.add(mark);
  }

  createCar();
  spawnAI();

  camera.position.set(0, 6, 18);
  camera.lookAt(0, 0, 0);
  window.addEventListener('resize', onResize);
  animate();
}

function createCar() {
  if (car) scene.remove(car);
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 4.2), new THREE.MeshStandardMaterial({ color: cars[selectedCar].color, metalness: 0.75, roughness: 0.25 }));
  body.castShadow = true;
  group.add(body);
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 16);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
  [[-1.1,-0.55,1.3],[1.1,-0.55,1.3],[-1.1,-0.55,-1.3],[1.1,-0.55,-1.3]].forEach(p => {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI/2;
    w.position.set(...p);
    group.add(w);
  });
  // Headlights
  [ -0.7, 0.7 ].forEach(x => {
    const light = new THREE.SpotLight(0xffffcc, 2.5, 60, Math.PI/7);
    light.position.set(x, 0.4, 2.1);
    light.target.position.set(x, 0, 12);
    group.add(light);
    group.add(light.target);
  });
  car = group;
  car.position.y = 1.1;
  scene.add(car);
}

function spawnAI() {
  aiCars.forEach(c => scene.remove(c));
  aiCars = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(2,1,4), new THREE.MeshStandardMaterial({ color: 0x555555 + i*0x222222, metalness: 0.6 }));
    b.castShadow = true;
    g.add(b);
    g.position.set(-6 + i*6, 1, -8 - i*4);
    scene.add(g);
    aiCars.push({ mesh: g, speed: 0.8 + Math.random()*0.4, offset: i });
  }
}

function animate() {
  requestAnimationFrame(animate);
  if (inRace && car) {
    if (keys['ArrowUp'] || keys['w']) velocity = Math.min(velocity + 0.055 * cars[selectedCar].speed, 2.2);
    if (keys['ArrowDown'] || keys['s']) velocity = Math.max(velocity - 0.09, -0.6);
    if (!keys['ArrowUp'] && !keys['w'] && !keys['ArrowDown'] && !keys['s']) velocity *= 0.94;
    if (keys['ArrowLeft'] || keys['a']) car.rotation.y += 0.032 * Math.sign(velocity || 1);
    if (keys['ArrowRight'] || keys['d']) car.rotation.y -= 0.032 * Math.sign(velocity || 1);
    car.position.x += Math.sin(car.rotation.y) * velocity;
    car.position.z += Math.cos(car.rotation.y) * velocity;
    camera.position.x = car.position.x - Math.sin(car.rotation.y) * 12;
    camera.position.z = car.position.z - Math.cos(car.rotation.y) * 12;
    camera.position.y = car.position.y + 5.5;
    camera.lookAt(car.position);
    document.getElementById('speed').textContent = Math.round(Math.abs(velocity) * 55);
    // AI simple move
    aiCars.forEach((ai, i) => {
      ai.mesh.position.z -= ai.speed * 0.15;
      if (ai.mesh.position.z < -150) ai.mesh.position.z = 150;
    });
  }
  renderer.render(scene, camera);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
document.addEventListener('keydown', e => keys[e.key] = true);
document.addEventListener('keyup', e => keys[e.key] = false);

// Music - Web Audio high-energy racing loop
function startMusic() {
  if (musicPlaying) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  // Simple bass + lead loop
  const notes = [110, 130, 146, 164, 196];
  let step = 0;
  const playNote = () => {
    if (!musicPlaying) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = notes[step % notes.length] * (step % 4 === 0 ? 0.5 : 1);
    gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.4);
    step++;
    setTimeout(playNote, 180);
  };
  musicPlaying = true;
  playNote();
}
function stopMusic() {
  musicPlaying = false;
  if (audioCtx) audioCtx.close();
}
function toggleMusic() {
  if (musicPlaying) stopMusic();
  else startMusic();
}
function setVolume() {
  // Volume applied via gain in real impl; placeholder
}

// UI
// One synchronous acceptance handler for inline taps and delegated mobile clicks.
function showFullTerms() { window.location.href = '/terms'; }
function openMenuPanel(panelId) {
  const menu = document.getElementById('mainMenu');
  if (menu) menu.style.display = 'none';
  document.querySelectorAll('.panel').forEach(p => p.style.display = 'none');
  const panel = document.getElementById(panelId);
  if (panel) panel.style.display = 'block';
}
function showGarage() { openMenuPanel('garagePanel'); }
function showParks() { openMenuPanel('parksPanel'); }
function showMultiplayer() { openMenuPanel('multiPanel'); }
function showSettings() { openMenuPanel('settingsPanel'); }
function closePanel() {
  document.querySelectorAll('.panel').forEach(p => p.style.display = 'none');
  const menu = document.getElementById('mainMenu');
  if (menu && document.getElementById('hud').style.display !== 'block') menu.style.display = 'block';
}
function selectCar(i) {
  selectedCar = i;
  document.getElementById('selectedCarName').textContent = cars[i].name;
  document.querySelectorAll('.car-list li').forEach((li, idx) => li.classList.toggle('selected', idx === i));
  if (scene) createCar();
}
function selectPark(i) {
  selectedPark = i;
  document.getElementById('selectedParkName').textContent = parks[i];
  document.querySelectorAll('.park-list li').forEach((li, idx) => li.classList.toggle('selected', idx === i));
  if (scene) scene.background = i === 3 ? new THREE.Color(0x000022) : new THREE.Color(0x87ceeb);
}
async function createRoom() {
  if (!racingSupabase) { alert('Multiplayer is temporarily unavailable. Please try again later.'); return; }
  const code = Math.random().toString(36).substring(2, 8).toUpperCase();
  const { data, error } = await racingSupabase.from('racing_rooms').insert({ code, host_id: 'player', players: ['You'], status: 'waiting' }).select().single();
  if (error) { alert('Error creating room: ' + error.message); return; }
  roomCode = code;
  currentRoomId = data.id;
  document.getElementById('roomCode').textContent = code;
  showNotification('Room created! Share the code.');
  // Realtime subscribe
  racingSupabase.channel('room-' + code).on('postgres_changes', { event: '*', schema: 'public', table: 'racing_rooms', filter: 'code=eq.' + code }, payload => {
    if (payload.new && payload.new.players) {
      document.getElementById('playersList').innerHTML = 'Players: ' + payload.new.players.join(', ');
      if (payload.new.players.length > 1) showNotification('Player joined the race!');
    }
  }).subscribe();
}
function sendInvite() {
  if (!roomCode) return alert('Create a room first');
  const link = window.location.origin + '/hyper-racing/index.html?room=' + roomCode;
  navigator.clipboard.writeText(link).then(() => alert('Invite link copied: ' + link));
}
async function joinRoom() {
  if (!racingSupabase) { alert('Multiplayer is temporarily unavailable. Please try again later.'); return; }
  const code = document.getElementById('joinCode').value.trim().toUpperCase();
  if (!code) return;
  const { data, error } = await racingSupabase.from('racing_rooms').select().eq('code', code).single();
  if (error || !data) { alert('Room not found'); return; }
  const players = data.players || [];
  if (!players.includes('You')) players.push('You');
  await racingSupabase.from('racing_rooms').update({ players }).eq('id', data.id);
  roomCode = code;
  document.getElementById('roomCode').textContent = code;
  document.getElementById('playersList').innerHTML = 'Players: ' + players.join(', ');
  showNotification('Joined room ' + code);
}
function showNotification(msg) {
  const n = document.getElementById('notification');
  n.textContent = msg;
  n.style.display = 'block';
  setTimeout(() => n.style.display = 'none', 3500);
}
function setGraphics() {
  if (renderer) renderer.shadowMap.enabled = document.getElementById('graphics').value !== 'low';
}
function startRace() {
  if (!renderer || !scene) {
    showNotification('3D graphics could not start on this device. Please enable hardware acceleration/WebGL and reload.');
    return;
  }
  closePanel();
  document.getElementById('mainMenu').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
  inRace = true;
  if (car) { car.position.set(0,1.1,0); car.rotation.set(0,0,0); }
  startMusic();
}
function exitRace() {
  inRace = false;
  stopMusic();
  document.getElementById('hud').style.display = 'none';
  document.getElementById('mainMenu').style.display = 'block';
  if (camera) camera.position.set(0,6,18);
}

// Always enter at the game menu. Terms and Privacy remain accessible from Settings. 
const initialMenu = document.getElementById('mainMenu');
if (initialMenu) initialMenu.style.display = 'block';
// Keep the menu usable even when WebGL is unavailable on a device.
try { initThree(); } catch (err) { console.error('Hyper Racing graphics unavailable:', err); }

// Auto-join from URL
const params = new URLSearchParams(window.location.search);
if (params.get('room')) {
  document.getElementById('joinCode').value = params.get('room');
  setTimeout(joinRoom, 500);
}

// Bind controls directly as well as through delegation. Pointer/touch support is
// important for mobile browsers that delay or suppress synthetic click events.
function runHyperRacingAction(control, event) {
  if (!control || !control.dataset || !control.dataset.action) return;
  const now = Date.now();
  if (control._lastActionAt && now - control._lastActionAt < 450) return;
  control._lastActionAt = now;
  if (event) { event.preventDefault(); event.stopPropagation(); }
  const action = control.dataset.action;
  const index = Number(control.dataset.index || 0);
  try {
    switch (action) {
      case 'garage': showGarage(); break;
      case 'parks': showParks(); break;
      case 'multiplayer': showMultiplayer(); break;
      case 'settings': showSettings(); break;
      case 'start-race': startRace(); break;
      case 'close-panel': closePanel(); break;
      case 'create-room': createRoom(); break;
      case 'send-invite': sendInvite(); break;
      case 'join-room': joinRoom(); break;
      case 'toggle-music': toggleMusic(); break;
      case 'full-terms': showFullTerms(); break;
      case 'exit-race': exitRace(); break;
      case 'select-car': selectCar(index); break;
      case 'select-park': selectPark(index); break;
    }
  } catch (error) {
    console.error('Hyper Racing action failed:', action, error);
    const note = document.getElementById('notification');
    if (note) { note.textContent = 'Could not open ' + action + ': ' + error.message; note.style.display = 'block'; }
  }
}
function bindHyperRacingControls() {
  document.querySelectorAll('[data-action]').forEach(function(control) {
    if (control.dataset.boundHyperRacing === '1') return;
    control.dataset.boundHyperRacing = '1';
    control.addEventListener('pointerup', function(event) { runHyperRacingAction(control, event); }, { passive: false });
    control.addEventListener('touchend', function(event) { runHyperRacingAction(control, event); }, { passive: false });
    control.addEventListener('click', function(event) { runHyperRacingAction(control, event); }, false);
  });
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindHyperRacingControls, { once: true });
} else {
  bindHyperRacingControls();
}
document.addEventListener('click', function(event) {
  const control = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
  if (control) runHyperRacingAction(control, event);
}, true);
document.addEventListener('change', function(event) {
  if (event.target.matches('[data-change="graphics"]')) setGraphics();
});
document.addEventListener('input', function(event) {
  if (event.target.matches('[data-input="volume"]')) setVolume();
});
