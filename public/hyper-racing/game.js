const SUPABASE_URL = 'https://ehgkvthcwfullihgfxym.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVoZ2t2dGhjd2Z1bGxpaGdmeHltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE5MjUxNDksImV4cCI6MjEwNzUwMTE0OX0.-ygv4Dz3CRXcPWbgO7FFA_1pzoTWgiIl0SRJpDmgr0I';
// Supabase is optional for local play: a blocked CDN must never stop the game menu from loading.
const racingSupabase = window.supabase?.createClient ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

let scene, camera, renderer, car, aiCars = [];
let carModelTemplate = null, carModelLoading = false;
const carModelCache = Object.create(null);
let roadMesh = null, roadMarks = [], groundMesh = null, shoulderMeshes = [], sceneryItems = [];
let selectedCar = 0, selectedPark = 0;
const cars = [
  { id:'future', name:'Future Racer', color:0x22cfff, speed:1.09, model:{dir:'future',front:-1,len:4.2,tint:'s_car'} },
  { id:'retro', name:'Retro Rocket', color:0xff7a2f, speed:1.05, model:{dir:'retro',front:1,len:4.2} },
  { id:'phantom', name:'Phantom GT', color:0x9aa4b4, speed:1.10, model:{dir:'phantom',axis:'z',front:1,len:4.2,tint:'carpaint_metalic_black',hide:['logo.001']} },
  { id:'psycho', name:'CyberPsycho', color:0xb16cff, speed:1.08, model:{dir:'psycho',rotY:-1.0472,len:4.2} },
  { id:'wedge', name:'Wedge', color:0xff3b5c, speed:1.10, style:'wedge' },
  { id:'steel', name:'Steel Runner', color:0xc8ccd2, speed:1.04, style:'steel' },
  { id:'ghost', name:'Neon Ghost', color:0x2fd0c9, speed:1.11, style:'ghost' },
  { id:'buggy', name:'Dune Buggy', color:0xd6ad68, speed:0.98, style:'buggy' },
  { id:'apex', name:'Apex GT', color:0xffd23f, speed:1.13, style:'apex' },
  { id:'raptor', name:'Raptor X', color:0x9be36b, speed:1.02, style:'raptor' }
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

  // Rebuild the original road as a proper race circuit with visible verges and scenery.
  buildRaceWorld();
  createCar();
  spawnAI();

  camera.position.set(0, 6, 18);
  camera.lookAt(0, 0, 0);
  window.addEventListener('resize', onResize);
  animate();
}

function buildRaceWorld() {
  sceneryItems = []; shoulderMeshes = []; roadMarks = [];
  const groundMat = new THREE.MeshStandardMaterial({color:0x557448,roughness:1});
  groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(360,380),groundMat);
  groundMesh.rotation.x=-Math.PI/2; groundMesh.position.y=-.12; groundMesh.receiveShadow=true; scene.add(groundMesh);

  roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(18,380),new THREE.MeshStandardMaterial({color:0x303238,roughness:.92}));
  roadMesh.rotation.x=-Math.PI/2; roadMesh.receiveShadow=true; scene.add(roadMesh);

  [-1,1].forEach(side=>{
    const shoulder=new THREE.Mesh(new THREE.PlaneGeometry(2.2,380),new THREE.MeshStandardMaterial({color:0x8b8c83,roughness:1}));
    shoulder.rotation.x=-Math.PI/2; shoulder.position.set(side*10.1,-.035,0); shoulder.receiveShadow=true; scene.add(shoulder); shoulderMeshes.push(shoulder);
    const edge=new THREE.Mesh(new THREE.PlaneGeometry(.16,380),new THREE.MeshBasicMaterial({color:0xf2f2e9}));
    edge.rotation.x=-Math.PI/2; edge.position.set(side*8.95,.018,0); scene.add(edge); shoulderMeshes.push(edge);
    const rail=new THREE.Mesh(new THREE.BoxGeometry(.16,.55,380),new THREE.MeshStandardMaterial({color:0x8d969c,metalness:.55,roughness:.4}));
    rail.position.set(side*11.25,.36,0); rail.castShadow=true; scene.add(rail); shoulderMeshes.push(rail);
  });
  for(let z=-180;z<190;z+=8){
    const mark=new THREE.Mesh(new THREE.PlaneGeometry(.72,3.7),new THREE.MeshBasicMaterial({color:0xffe600}));
    mark.rotation.x=-Math.PI/2; mark.userData.roadOffset=z; mark.position.set(0,.025,z); scene.add(mark); roadMarks.push(mark);
  }
  // A continuous world horizon, plus roadside props that recycle as the player advances.
  const makeBox=(w,h,d,mat,x,y,z,group=scene)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;group.add(m);return m;};
  const treeTrunk=new THREE.MeshStandardMaterial({color:0x59402d,roughness:1});
  const leafMats=[0x28623b,0x347b43,0x4b8c4b].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:1}));
  const buildingMats=[0x687681,0x89939b,0x4c5b68,0xb3a18b].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:.86}));
  const rockMat=new THREE.MeshStandardMaterial({color:0x8d806b,roughness:1});
  const cactusMat=new THREE.MeshStandardMaterial({color:0x347447,roughness:1});
  const neonMat=new THREE.MeshStandardMaterial({color:0x16354c,metalness:.65,roughness:.3,emissive:0x003c68,emissiveIntensity:.8});
  const lampMat=new THREE.MeshStandardMaterial({color:0x343b42,metalness:.65,roughness:.4});
  for(let i=0;i<24;i++){
    const z=-174+i*15;
    [-1,1].forEach(side=>{
      const x=side*(15+(i%3)*3);
      const theme=i%4;
      // City blocks: varied building silhouettes with lit window grids.
      const building=makeBox(5+(i%3)*1.4,9+(i%5)*4,7+(i%2)*2,buildingMats[i%buildingMats.length],x,(9+(i%5)*4)/2,z);
      sceneryItems.push({mesh:building,theme:0});
      for(let row=0;row<3;row++)for(let col=0;col<2;col++){
        const win=makeBox(.48,.72,.035,new THREE.MeshBasicMaterial({color:(i+row+col)%3?0xffd98a:0x8bdfff}),x-1.25+col*1.6,2.3+row*2.5,z+3.54);
        sceneryItems.push({mesh:win,theme:0});
      }
      // Forest trees: trunk and layered crowns.
      const trunk=makeBox(.7,3.4,.7,treeTrunk,x,1.7,z);
      const crown=new THREE.Mesh(new THREE.ConeGeometry(2.6,5.4,7),leafMats[i%leafMats.length]);crown.position.set(x,5.4,z);crown.castShadow=true;scene.add(crown);
      sceneryItems.push({mesh:trunk,theme:1},{mesh:crown,theme:1});
      // Desert silhouettes: rocks and upright cacti.
      const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(1.8,0),rockMat);rock.scale.set(1.6,.8,1.1);rock.position.set(x,1,z);rock.castShadow=true;scene.add(rock);
      const cactus=makeBox(.55,3.8,.55,cactusMat,x,1.9,z+4);
      const cactusArm=makeBox(1.8,.45,.45,cactusMat,x+side*.7,2.5,z+4);
      sceneryItems.push({mesh:rock,theme:2},{mesh:cactus,theme:2},{mesh:cactusArm,theme:2});
      // Night circuit pylons and luminous roadside markers.
      const pylon=makeBox(.5,6,.5,neonMat,x,3,z);
      const glow=makeBox(2.3,.16,.22,new THREE.MeshBasicMaterial({color:0x00eaff}),x,5.8,z);
      sceneryItems.push({mesh:pylon,theme:3},{mesh:glow,theme:3});
    });
    // Tall city lamps and forest clearings give the road a readable scale.
    [-1,1].forEach(side=>{
      const pole=makeBox(.18,6,.18,lampMat,side*12.4,3,z+5);
      const arm=makeBox(1.5,.14,.14,lampMat,side*11.8,5.8,z+5);
      const bulb=makeBox(.55,.16,.35,new THREE.MeshBasicMaterial({color:0xfff2bf}),side*11.1,5.7,z+5);
      sceneryItems.push({mesh:pole,theme:0},{mesh:arm,theme:0},{mesh:bulb,theme:0});
    });
  }
  applyParkTheme(selectedPark);
}
function applyParkTheme(index) {
  selectedPark=index;
  if(!scene||!groundMesh)return;
  const themes=[
    {sky:0x8ab9d4,fog:0x8ab9d4,ground:0x66734d,road:0x303238,fogNear:70,fogFar:330},
    {sky:0x9bbdce,fog:0x9bbdce,ground:0x315c36,road:0x343638,fogNear:45,fogFar:260},
    {sky:0xe6b77e,fog:0xe6b77e,ground:0xb99a68,road:0x3b3935,fogNear:55,fogFar:300},
    {sky:0x071426,fog:0x071426,ground:0x101b2b,road:0x171e2b,fogNear:45,fogFar:260}
  ];
  const t=themes[index]||themes[0];
  scene.background=new THREE.Color(t.sky);scene.fog=new THREE.Fog(t.fog,t.fogNear,t.fogFar);
  groundMesh.material.color.setHex(t.ground);roadMesh.material.color.setHex(t.road);
  sceneryItems.forEach(item=>{item.mesh.visible=item.theme===index||item.theme===-1;});
  if(index===3){
    scene.traverse(obj=>{if(obj.isLight&&obj.type==='AmbientLight')obj.intensity=.95;});
  }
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
function loadGarageModel(dir) {
  if (!carModelCache[dir]) carModelCache[dir] = new Promise((resolve,reject) => {
    if (!THREE.GLTFLoader) return reject(new Error('3D model loader unavailable'));
    new THREE.GLTFLoader().load('/hyperfocus/cars/'+dir+'/scene.gltf', gltf => resolve(gltf.scene), undefined, reject);
  });
  return carModelCache[dir];
}
function cloneGarageModel(source, spec, color) {
  const root=new THREE.Group(),inner=new THREE.Group(),model=source.clone(true);
  inner.add(model);root.add(inner);
  inner.rotation.y=spec.rotY!=null?spec.rotY:spec.axis==='z'?(spec.front>0?0:Math.PI):(spec.front>0?-Math.PI/2:Math.PI/2);
  inner.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(inner),size=bounds.getSize(new THREE.Vector3());
  inner.scale.setScalar(spec.len/Math.max(size.x,size.z));inner.updateMatrixWorld(true);
  const fitted=new THREE.Box3().setFromObject(inner),center=fitted.getCenter(new THREE.Vector3());
  inner.position.set(-center.x,-fitted.min.y,-center.z);
  model.traverse(node=>{
    if(!node.isMesh)return;node.castShadow=true;node.receiveShadow=true;
    if(spec.hide&&node.material&&spec.hide.includes(node.material.name)){node.visible=false;return;}
    const tint=material=>{const copy=material.clone();if(spec.tint&&copy.name===spec.tint&&copy.color)copy.color=new THREE.Color(color).lerp(new THREE.Color(0xffffff),.2);copy.needsUpdate=true;return copy;};
    node.material=Array.isArray(node.material)?node.material.map(tint):tint(node.material);
  });
  return root;
}
function makeFallbackCar(color,style='apex') {
  const group=new THREE.Group();
  const paint=new THREE.MeshStandardMaterial({color,metalness:style==='steel'?.92:.68,roughness:style==='steel'?.34:.23});
  const dark=new THREE.MeshStandardMaterial({color:0x111722,metalness:.55,roughness:.28});
  const glass=new THREE.MeshPhysicalMaterial({color:0x102338,metalness:.45,roughness:.12,clearcoat:1,clearcoatRoughness:.08});
  const rubber=new THREE.MeshStandardMaterial({color:0x080a0d,roughness:.9});
  const rim=new THREE.MeshStandardMaterial({color:0xc5d1dc,metalness:.92,roughness:.2});
  const chrome=new THREE.MeshStandardMaterial({color:0x8797a7,metalness:.9,roughness:.22});
  const add=(geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;group.add(m);return m;};
  const w=style==='buggy'?2.05:style==='raptor'?2.45:2.25,L=style==='wedge'?4.6:style==='buggy'?3.8:4.25;
  add(new THREE.BoxGeometry(w,.48,L),paint,0,.68,0);
  add(new THREE.BoxGeometry(w*.94,.2,L*.25),paint,0,.91,L*.34);
  add(new THREE.BoxGeometry(w*.9,.2,L*.22),paint,0,.9,-L*.35);
  if(style!=='buggy'){add(new THREE.BoxGeometry(w*.72,.62,L*.4),glass,0,1.19,-.12);add(new THREE.BoxGeometry(w*.76,.12,L*.42),dark,0,1.49,-.12);}
  else {[-1,1].forEach(side=>{add(new THREE.BoxGeometry(.09,.75,.09),chrome,side*.78,1.12,-.4);add(new THREE.BoxGeometry(.09,.75,.09),chrome,side*.78,1.12,.95);});add(new THREE.BoxGeometry(1.65,.08,.09),chrome,0,1.48,.25);}
  add(new THREE.BoxGeometry(w*1.02,.18,.22),dark,0,.52,L*.5);add(new THREE.BoxGeometry(w*1.02,.18,.22),dark,0,.52,-L*.5);
  [-1,1].forEach(side=>{add(new THREE.BoxGeometry(.12,.2,L*.62),dark,side*w*.5,.49,0);add(new THREE.BoxGeometry(.22,.12,.28),paint,side*w*.47,1.15,.72);});
  const wheel=new THREE.CylinderGeometry(.43,.43,.3,24),hub=new THREE.CylinderGeometry(.24,.24,.32,18);
  [[-w*.51,.48,L*.32],[w*.51,.48,L*.32],[-w*.51,.48,-L*.32],[w*.51,.48,-L*.32]].forEach(([x,y,z])=>{const a=add(wheel,rubber,x,y,z);a.rotation.z=Math.PI/2;const b=add(hub,rim,x,y,z);b.rotation.z=Math.PI/2;});
  [-.72,.72].forEach(x=>{add(new THREE.BoxGeometry(.48,.13,.08),new THREE.MeshBasicMaterial({color:0xe9fbff}),x,.82,L*.51);add(new THREE.BoxGeometry(.48,.14,.08),new THREE.MeshBasicMaterial({color:0xff182d}),x,.82,-L*.51);});
  if(style==='ghost')[-1,1].forEach(side=>add(new THREE.BoxGeometry(.06,.07,L*.72),new THREE.MeshBasicMaterial({color}),side*w*.48,.7,0));
  if(['wedge','apex','raptor'].includes(style)){add(new THREE.BoxGeometry(w*.8,.08,.38),dark,0,1.25,-L*.48);[-.7,.7].forEach(x=>add(new THREE.BoxGeometry(.08,.32,.08),chrome,x,1.1,-L*.45));add(new THREE.BoxGeometry(w*.9,.09,.42),paint,0,1.3,-L*.48);}
  if(style==='steel')for(let n=0;n<6;n++)add(new THREE.BoxGeometry(w*.7,.04,.1),dark,0,1.02+n*.055,-.5-n*.18);
  return group;
}
function createCar() {
  if(!scene)return;
  const chosen=cars[selectedCar]||cars[0],index=selectedCar;
  if(car)scene.remove(car);
  car=makeFallbackCar(chosen.color,chosen.style||'apex');car.position.set(0,0,0);scene.add(car);
  if(chosen.model)loadGarageModel(chosen.model.dir).then(source=>{
    if(selectedCar!==index||!scene)return;
    const oldPosition=car?car.position.clone():new THREE.Vector3(0,0,0);
    const oldRotation=car?car.rotation.clone():new THREE.Euler(0,0,0);
    if(car)scene.remove(car);
    car=cloneGarageModel(source,chosen.model,chosen.color);car.position.copy(oldPosition);car.rotation.copy(oldRotation);scene.add(car);spawnAI();
  }).catch(error=>console.warn('Could not load '+chosen.name+' model; keeping fallback car.',error));
}
function spawnAI() {
  if (!scene) return;
  aiCars.forEach(c => scene.remove(c.mesh || c));
  aiCars = [];
  const rivalColors = [0x164b9b, 0x15945b, 0xb7a21b, 0x8b35d6, 0xf06b24];
  const lanes = [-6,-3,0,3,6];
  for (let i = 0; i < 5; i++) {
    const aiStyles=['wedge','steel','ghost','buggy','apex'];
    const mesh = makeFallbackCar(rivalColors[i],aiStyles[i]);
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
  if (car && groundMesh) {
    groundMesh.position.z=car.position.z;
    roadMesh.position.z=car.position.z;
    shoulderMeshes.forEach(mesh=>mesh.position.z=car.position.z);
    roadMarks.forEach(mark=>{mark.position.z=car.position.z+mark.userData.roadOffset;});
    sceneryItems.forEach(item=>{
      const z=item.mesh.position.z;
      if(z<car.position.z-190)item.mesh.position.z+=380;
      else if(z>car.position.z+190)item.mesh.position.z-=380;
    });
  }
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
function carSilhouette(color,variant) {
  const roof=variant==='buggy'?22:variant==='wedge'?11:16;
  const path=variant==='buggy'?'M8 43 L13 30 L25 28 L32 13 L65 13 L75 29 L88 33 L94 43 Z':'M7 43 L12 31 L25 27 L34 '+roof+' L65 '+roof+' L77 29 L91 34 L95 43 Z';
  return '<svg viewBox="0 0 102 58" role="img" aria-label="Car preview"><ellipse cx="51" cy="48" rx="43" ry="5" fill="#000" opacity=".35"/><path d="'+path+'" fill="#'+color.toString(16).padStart(6,'0')+'" stroke="#dbeafe" stroke-opacity=".7" stroke-width="1.5"/><path d="M35 27 L40 '+(roof+4)+' L64 '+(roof+4)+' L73 29 Z" fill="#13283b" stroke="#91a8bf"/><circle cx="27" cy="44" r="8" fill="#090d14" stroke="#b9c4ce" stroke-width="2"/><circle cx="77" cy="44" r="8" fill="#090d14" stroke="#b9c4ce" stroke-width="2"/></svg>';
}
function renderCarChoices() {
  const list=document.getElementById('carList');if(!list)return;
  list.innerHTML=cars.map((item,i)=>{
    const preview=item.model?'<img class="car-preview-img" src="/hyperfocus/cars/'+item.model.dir+'/thumb.png" alt="'+item.name+' car" loading="lazy">':'<span class="car-preview-svg">'+carSilhouette(item.color,item.style)+'</span>';
    return '<li data-action="select-car" data-index="'+i+'" class="'+(i===selectedCar?'selected':'')+'" style="--car-color:#'+item.color.toString(16).padStart(6,'0')+'"><span class="car-preview">'+preview+'</span><span class="car-name">'+item.name+'</span>'+(i===selectedCar?'<span class="car-selected">SELECTED</span>':'')+'</li>';
  }).join('');
  document.getElementById('selectedCarName').textContent=cars[selectedCar].name;
}
function selectCar(i) {
  if(!Number.isInteger(i)||!cars[i])return;
  selectedCar = i;
  try{localStorage.setItem('hyper-racing-selected-car',cars[i].id);}catch(e){}
  document.getElementById('selectedCarName').textContent = cars[i].name;
  document.querySelectorAll('.car-list li').forEach((li, idx) => li.classList.toggle('selected', idx === i));
  if (scene) createCar();
  renderCarChoices();
}
function selectPark(i) {
  selectedPark = i;
  document.getElementById('selectedParkName').textContent = parks[i];
  document.querySelectorAll('.park-list li').forEach((li, idx) => li.classList.toggle('selected', idx === i));
  if (scene) applyParkTheme(i);
  const preview=document.getElementById('trackPreview');
  if(preview){preview.dataset.track=String(i);preview.setAttribute('aria-label',parks[i]+' track preview');}
  document.querySelectorAll('.park-list li').forEach((li,idx)=>li.classList.toggle('selected',idx===i));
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
  camera.position.set(0,5.5,-12); camera.lookAt(0,1,9);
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
  if (camera) { camera.position.set(0,6,18); camera.lookAt(0,0,0); }
}

// Always enter at the game menu. Terms and Privacy remain accessible from Settings. 
const initialMenu = document.getElementById('mainMenu');
if (initialMenu) initialMenu.style.display = 'block';
try{const saved=localStorage.getItem('hyper-racing-selected-car');const found=cars.findIndex(item=>item.id===saved);if(found>=0)selectedCar=found;}catch(e){}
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
