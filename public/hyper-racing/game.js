const SUPABASE_URL = 'https://ehgkvthcwfullihgfxym.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVoZ2t2dGhjd2Z1bGxpaGdmeHltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE5MjUxNDksImV4cCI6MjEwNzUwMTE0OX0.-ygv4Dz3CRXcPWbgO7FFA_1pzoTWgiIl0SRJpDmgr0I';
// Supabase is optional for local play: a blocked CDN must never stop the game menu from loading.
const racingSupabase = window.supabase?.createClient ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

let scene, camera, renderer, car, aiCars = [];
let carModelTemplate = null, carModelLoading = false;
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const ambient = new THREE.AmbientLight(0x404060, 0.7);
  scene.add(ambient);
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
  dirLight.position.set(60, 120, 40);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 1024;
  dirLight.shadow.mapSize.height = 1024;
  scene.add(dirLight);

  // Better road
  const roadGeo = new THREE.PlaneGeometry(30, 6200);
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.z = 3000;
  road.receiveShadow = true;
  scene.add(road);

  for (let i = -80; i < 6100; i += 16) {
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 7), new THREE.MeshBasicMaterial({ color: 0xffff00 }));
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(0, 0.025, i);
    scene.add(mark);
  }

  // Road shoulders and guard rails keep the original straight-track layout but give it depth.
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x555b62, roughness: .92 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9ba7b2, metalness: .72, roughness: .34 });
  [-1,1].forEach(side => {
    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(2,.12,6200), shoulderMat);
    shoulder.position.set(side*16,-.03,3000); scene.add(shoulder);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(.18,1.05,6200), railMat);
    rail.position.set(side*17,.48,3000); rail.castShadow=true; scene.add(rail);
  });
  createCar();
  spawnAI();

  camera.position.set(0, 5.5, -12);
  camera.lookAt(0, 1, 9);
  window.addEventListener('resize', onResize);
  animate();
}

function makeFallbackCar(color) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.68, roughness: 0.23 });
  const darkPaint = new THREE.MeshStandardMaterial({ color: 0x111722, metalness: 0.55, roughness: 0.28 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x102338, metalness: 0.45, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x080a0d, roughness: 0.9 });
  const rim = new THREE.MeshStandardMaterial({ color: 0xc5d1dc, metalness: 0.92, roughness: 0.2 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0x8797a7, metalness: 0.9, roughness: 0.22 });
  const add = (geo, mat, x, y, z, sx=1, sy=1, sz=1) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x,y,z); m.scale.set(sx,sy,sz);
    m.castShadow = true; m.receiveShadow = true; group.add(m); return m;
  };
  // Low, wide performance-car silhouette with separate hood, cabin, bumpers and aero details.
  add(new THREE.BoxGeometry(2.25,.48,4.25), paint, 0,.68,0);
  add(new THREE.BoxGeometry(2.12,.22,1.05), paint, 0,.91,1.48);
  add(new THREE.BoxGeometry(2.08,.2,.92), paint, 0,.9,-1.52);
  add(new THREE.BoxGeometry(1.62,.62,1.72), glass, 0,1.19,-.12);
  add(new THREE.BoxGeometry(1.72,.12,1.82), darkPaint, 0,1.49,-.12);
  add(new THREE.BoxGeometry(2.3,.18,.22), darkPaint, 0,.52,2.12);
  add(new THREE.BoxGeometry(2.3,.18,.22), darkPaint, 0,.52,-2.12);
  add(new THREE.BoxGeometry(2.35,.12,.18), chrome, 0,.78,2.13);
  add(new THREE.BoxGeometry(2.3,.1,.18), chrome, 0,.78,-2.13);
  // Side skirts and mirrors.
  [-1,1].forEach(side => {
    add(new THREE.BoxGeometry(.12,.2,2.65), darkPaint, side*1.12,.49,0);
    add(new THREE.BoxGeometry(.22,.12,.28), paint, side*1.05,1.15,.72);
    add(new THREE.BoxGeometry(.08,.16,.13), chrome, side*1.16,1.14,.72);
  });
  // Four detailed alloy wheels.
  const wheelGeo = new THREE.CylinderGeometry(.43,.43,.3,28);
  const hubGeo = new THREE.CylinderGeometry(.24,.24,.32,20);
  const tirePositions = [[-1.13,.48,1.34],[1.13,.48,1.34],[-1.13,.48,-1.34],[1.13,.48,-1.34]];
  tirePositions.forEach(([x,y,z]) => {
    const wheel = add(wheelGeo,rubber,x,y,z); wheel.rotation.z=Math.PI/2;
    const hub = add(hubGeo,rim,x,y,z); hub.rotation.z=Math.PI/2;
    for(let spoke=0;spoke<5;spoke++){
      const a=spoke*Math.PI*2/5;
      const bar=add(new THREE.BoxGeometry(.055,.055,.32),chrome,x,y,z);
      bar.rotation.set(a,0,Math.PI/2);
    }
  });
  // LED headlights, rear lamps and a restrained rear wing.
  [-.72,.72].forEach(x => {
    add(new THREE.BoxGeometry(.48,.13,.08),new THREE.MeshBasicMaterial({color:0xe9fbff}),x,.82,2.16);
    add(new THREE.BoxGeometry(.48,.14,.08),new THREE.MeshBasicMaterial({color:0xff182d}),x,.82,-2.16);
  });
  add(new THREE.BoxGeometry(1.8,.08,.34),darkPaint,0,1.28,-1.95);
  [-.72,.72].forEach(x => add(new THREE.BoxGeometry(.08,.32,.08),chrome,x,1.12,-1.9));
  add(new THREE.BoxGeometry(2.05,.09,.42),paint,0,1.31,-2.0);
  return group;
}
function cloneCarModel(color) {
  const model = carModelTemplate.clone(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = 4.2 / Math.max(size.z, size.x);
  model.scale.setScalar(scale);
  model.position.y -= bounds.min.y * scale;
  model.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    if (Array.isArray(node.material)) {
      node.material = node.material.map(material => {
        const copy = material.clone();
        if (copy.color) copy.color.setHex(color);
        return copy;
      });
    } else if (node.material) {
      node.material = node.material.clone();
      if (node.material.color) node.material.color.setHex(color);
    }
  });
  const group = new THREE.Group();
  group.add(model);
  return group;
}

function createCar() {
  if (!scene) return;
  if (car) scene.remove(car);
  car = carModelTemplate ? cloneCarModel(cars[selectedCar].color) : makeFallbackCar(cars[selectedCar].color);
  car.position.set(0, 0, 0);
  scene.add(car);

  if (!carModelTemplate && !carModelLoading && THREE.GLTFLoader) {
    carModelLoading = true;
    new THREE.GLTFLoader().load('/api/hyper-racing/car', gltf => {
      carModelTemplate = gltf.scene;
      carModelLoading = false;
      createCar();
      spawnAI();
    }, undefined, error => {
      carModelLoading = false;
      console.warn('Hyper Racing sports car model unavailable; using detailed fallback car.', error);
    });
  }
}
function spawnAI() {
  if (!scene) return;
  aiCars.forEach(c => scene.remove(c.mesh || c));
  aiCars = [];
  const rivalColors = [0x164b9b, 0x15945b, 0xb7a21b, 0x8b35d6, 0xf06b24];
  const lanes = [-6,-3,0,3,6];
  for (let i = 0; i < 5; i++) {
    const mesh = carModelTemplate ? cloneCarModel(rivalColors[i]) : makeFallbackCar(rivalColors[i]);
    mesh.position.set(lanes[i], 0, 24 + i*13);
    scene.add(mesh);
    aiCars.push({ mesh, speed: 27 + i*2.5, offset: i, lane: lanes[i] });
  }
}
let lastFrameAt = 0, lastShotAt = 0;
const projectiles = [];
function fireProjectile() {
  if (!inRace || !car || !scene || performance.now()-lastShotAt < 280) return;
  lastShotAt = performance.now();
  const orb = new THREE.Mesh(new THREE.SphereGeometry(.16,12,10),new THREE.MeshBasicMaterial({color:0x00f5ff}));
  orb.position.set(car.position.x,1.02,car.position.z+2.5);
  scene.add(orb); projectiles.push({mesh:orb,life:2.2});
}
function animate(now=0) {
  requestAnimationFrame(animate);
  const dt = Math.min(.045,lastFrameAt ? (now-lastFrameAt)/1000 : .016);
  lastFrameAt = now;
  if (inRace && car) {
    const accel = 34, brake = 58, maxSpeed = 62;
    if (keys['arrowup'] || keys['w']) velocity = Math.min(maxSpeed,velocity+accel*dt);
    if (keys['arrowdown'] || keys['s']) velocity = Math.max(-13,velocity-brake*dt);
    if (!(keys['arrowup']||keys['w']||keys['arrowdown']||keys['s'])) velocity *= Math.pow(.975,dt*60);
    const steer = (keys['arrowleft']||keys['a']?-1:0)+(keys['arrowright']||keys['d']?1:0);
    car.position.x = THREE.MathUtils.clamp(car.position.x + steer*dt*(5+Math.abs(velocity)*.12),-10,10);
    car.position.z += velocity*dt;
    car.rotation.y = THREE.MathUtils.lerp(car.rotation.y,-steer*.12,Math.min(1,dt*7));
    // Smooth chase camera follows the selected car rather than snapping between positions.
    const targetCam = new THREE.Vector3(car.position.x*.72,5.2,car.position.z-12.5);
    camera.position.lerp(targetCam,Math.min(1,dt*4.5));
    camera.lookAt(car.position.x*.55,1.0,car.position.z+9);
    document.getElementById('speed').textContent = Math.round(Math.abs(velocity)*3.6);
    aiCars.forEach((ai,i) => {
      ai.mesh.position.z += ai.speed*dt;
      ai.mesh.position.x = ai.lane + Math.sin(now*.00045+i)*.42;
      if (ai.mesh.position.z < car.position.z-22) ai.mesh.position.z = car.position.z+95+i*10;
      if (ai.mesh.position.z > car.position.z+180) ai.mesh.position.z = car.position.z+35+i*12;
    });
    for(let i=projectiles.length-1;i>=0;i--){
      const shot=projectiles[i]; shot.life-=dt; shot.mesh.position.z+=100*dt;
      let hit=false;
      for(const ai of aiCars){
        if(Math.abs(shot.mesh.position.z-ai.mesh.position.z)<2.5 && Math.abs(shot.mesh.position.x-ai.mesh.position.x)<1.8){
          ai.mesh.position.z=car.position.z+105+Math.random()*35; hit=true; break;
        }
      }
      if(hit||shot.life<=0){scene.remove(shot.mesh);projectiles.splice(i,1);}
    }
  }
  renderer.render(scene,camera);
}
function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
document.addEventListener('keydown', e => { const k=e.key.toLowerCase(); keys[k]=true; if(k===' '){e.preventDefault();fireProjectile();} });
document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
window.addEventListener('blur',()=>{keys={};});
document.querySelectorAll('[data-key]').forEach(button=>{
  const key=button.dataset.key;
  const down=e=>{e.preventDefault();keys[key]=true;};
  const up=e=>{e.preventDefault();keys[key]=false;};
  button.addEventListener('pointerdown',down); button.addEventListener('pointerup',up);
  button.addEventListener('pointercancel',up); button.addEventListener('pointerleave',up);
});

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
function renderCarChoices() {
  const list=document.getElementById('carList'); if(!list)return;
  list.innerHTML=cars.map((item,i)=>'<li data-action="select-car" data-index="'+i+'" class="'+(i===selectedCar?'selected':'')+'" style="--car-color:#'+item.color.toString(16).padStart(6,'0')+'"><span class="car-preview" aria-hidden="true">🚗<i class="car-swatch"></i></span><span class="car-name">'+item.name+'</span></li>').join('');
  document.getElementById('selectedCarName').textContent=cars[selectedCar].name;
}
function selectCar(i) {
  if(!Number.isInteger(i)||!cars[i])return;
  selectedCar = i;
  try{localStorage.setItem('hyper-racing-selected-car',String(i));}catch(e){}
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
  inRace = true; velocity=0; keys={};
  if (car) { car.position.set(0,0,0); car.rotation.set(0,0,0); }
  spawnAI();
  document.getElementById('mobileControls').classList.add('active');
  startMusic();
}
function exitRace() {
  inRace = false; velocity=0; keys={};
  stopMusic();
  document.getElementById('mobileControls').classList.remove('active');
  projectiles.splice(0).forEach(p=>scene&&scene.remove(p.mesh));
  document.getElementById('hud').style.display = 'none';
  document.getElementById('mainMenu').style.display = 'block';
  if (camera) { camera.position.set(0,5.5,-12); camera.lookAt(0,1,9); }
}

// Always enter at the game menu. Terms and Privacy remain accessible from Settings. 
const initialMenu = document.getElementById('mainMenu');
if (initialMenu) initialMenu.style.display = 'block';
try{const saved=Number(localStorage.getItem('hyper-racing-selected-car'));if(Number.isInteger(saved)&&cars[saved])selectedCar=saved;}catch(e){}
renderCarChoices();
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
      case 'fire': fireProjectile(); break;
    }
  } catch (error) {
    console.error('Hyper Racing action failed:', action, error);
    const note = document.getElementById('notification');
    if (note) { note.textContent = 'Could not open ' + action + ': ' + error.message; note.style.display = 'block'; }
  }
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
