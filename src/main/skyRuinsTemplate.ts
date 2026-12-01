export function skyRuinsFiles(packageName: string): Record<string, string> {
  return {
    'package.json': JSON.stringify({
      name: packageName, private: true, type: 'module',
      scripts: { dev: 'vite', build: 'vite build --base=./' },
      dependencies: {
        ecctrl: '1.0.97', '@react-three/drei': '10.7.9', '@react-three/fiber': '9.8.2',
        '@react-three/rapier': '2.2.0', react: '19.2.0', 'react-dom': '19.2.0', three: '0.185.1',
      },
      devDependencies: { vite: '6.4.3' },
    }, null, 2) + '\n',
    'README.md': '# 浮空遗迹\n\n运行 `npm ci` 和 `npm run dev`。使用 WASD 移动，空格跳跃，拖动调整镜头。\n\n在 `src/level.js` 修改岛屿和能量装置。运行 `npm run build` 后通过静态网站托管 `dist/`。\n\n角色控制使用 [ecctrl 1.0.97](https://github.com/pmndrs/ecctrl)（MIT，见 LICENSE-ecctrl）。场景和角色由模板代码建模。\n',
    'GAME_DESIGN.md': '# 浮空遗迹\n\n沿浮岛跳跃，激活两个能量装置，穿过遗迹大门。跌落返回起点，R 重开。\n',
    'src/level.js': `export const islands = [
  { at: [0, -0.6, 0], width: 9, depth: 9 },
  { at: [0, -0.6, -9], width: 6, depth: 6 },
  { at: [0, -0.6, -19], width: 10, depth: 10 },
];
export const beacons = [[0, 0.65, -8], [0, 0.65, -17]];
export const gate = [0, 0, -22];
`,
    'src/main.js': "import './game.jsx';\n",
    'src/style.css': `*{box-sizing:border-box}body{margin:0;background:#080c23;color:#e0fcff;font:16px system-ui}#app{position:fixed;inset:0}#hud{position:absolute;z-index:1;top:28px;left:30px;pointer-events:none;text-shadow:0 2px 12px #080c23}h1{margin:0;letter-spacing:.18em}p{margin:.5em 0}#goal{color:#7effed}`,
    'src/game.jsx': game,
  };
}

const game = String.raw`
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';
import { KeyboardControls, Stars } from '@react-three/drei';
import { Physics, RigidBody, CuboidCollider, BallCollider } from '@react-three/rapier';
import Ecctrl from 'ecctrl';
import { islands, beacons, gate } from './level.js';

const controls = [
  {name:'forward',keys:['KeyW','ArrowUp']}, {name:'backward',keys:['KeyS','ArrowDown']},
  {name:'leftward',keys:['KeyA','ArrowLeft']}, {name:'rightward',keys:['KeyD','ArrowRight']},
  {name:'jump',keys:['Space']}, {name:'run',keys:['ShiftLeft']},
];

function Beacon({at, active, activate}) {
  return <RigidBody type="fixed" position={at} colliders={false}>
    <BallCollider args={[1.2]} sensor onIntersectionEnter={activate}/>
    <mesh rotation={[0,0,Math.PI/4]}><octahedronGeometry args={[0.55]}/>
      <meshStandardMaterial color={active?'#7affeb':'#f5aaff'} emissive={active?'#00dcca':'#9d37da'} emissiveIntensity={2}/>
    </mesh>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-0.59,0]}>
      <ringGeometry args={[0.82,0.99,48]}/><meshBasicMaterial color="#7effed"/>
    </mesh>
  </RigidBody>;
}

function Gate({open, win}) {
  const door = React.useRef();
  useFrame((_,dt) => {
    const mesh = door.current;
    if (mesh) mesh.position.y += ((open ? 6 : 1.55) - mesh.position.y) * Math.min(dt * 4,1);
  });
  return <RigidBody type="fixed" position={gate} colliders={false}>
    <CuboidCollider args={[1.35, 1.5, 0.7]} position={[0,1.5,-0.65]} sensor onIntersectionEnter={() => { if(open) win(); }}/>
    {!open && <CuboidCollider args={[1.3,1.5,0.18]} position={[0,1.5,0]}/>}
    {[-1.65,1.65].map(x => <mesh key={x} position={[x,1.8,0]}><boxGeometry args={[0.65,3.6,0.7]}/><meshStandardMaterial color="#4c557a"/></mesh>)}
    <mesh position={[0,3.7,0]}><boxGeometry args={[4,0.55,0.85]}/><meshStandardMaterial color="#7882a2"/></mesh>
    <mesh ref={door} position={[0,1.55,0]}><boxGeometry args={[2.7,3.05,0.28]}/><meshStandardMaterial color="#e46adf" emissive="#713d9b"/></mesh>
  </RigidBody>;
}

function App() {
  const [active,setActive] = useState([]);
  const [won,setWon] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const open = active.length === beacons.length;
  useEffect(() => {
    const restart = event => {
      if(event.code === 'KeyR' && !event.repeat) {
        setActive([]); setWon(false); setAttempt(value => value + 1);
      }
    };
    window.addEventListener('keydown',restart);
    return () => window.removeEventListener('keydown',restart);
  },[]);
  return <>
    <div id="hud"><h1>浮空遗迹</h1><p>WASD 移动 · 空格跳跃 · 拖动镜头 · R 重开</p>
      <p id="goal" role="status">{won?'已抵达遗迹深处':open?'大门已开启 · 穿过大门':'激活能量装置 '+active.length+' / '+beacons.length}</p>
    </div>
    <KeyboardControls map={controls}>
      <Canvas camera={{fov:54,far:140}} dpr={[1,1.6]}>
        <color attach="background" args={['#121938']}/><fog attach="fog" args={['#121938',32,95]}/>
        <ambientLight intensity={1.45}/><directionalLight position={[-8,15,-6]} intensity={2.7} color="#a7baff"/>
        <Stars radius={70} depth={20} count={2400} factor={3} saturation={0.6}/>
        {Array.from({length:24},(_,i) => {
          const angle=i*2.399, radius=15+i%5*3;
          return <mesh key={i} position={[Math.cos(angle)*radius,-6+i%7*1.5,Math.sin(angle)*radius-14]} rotation={[0,angle,0]}>
            <octahedronGeometry args={[1+i%4*0.55]}/><meshStandardMaterial color={i%2?'#354476':'#4c365f'} flatShading/>
          </mesh>;
        })}
        <Physics>
          {islands.map(({at,width,depth},index) => <RigidBody key={index} position={at} type="fixed" colliders={false}>
            <CuboidCollider args={[width/2,0.6,depth/2]}/>
            <mesh><boxGeometry args={[width,1.2,depth]}/><meshStandardMaterial color="#384469" roughness={0.85}/></mesh>
            <mesh position={[0,-2,0]} rotation={[Math.PI,Math.PI/4,0]}><coneGeometry args={[width*.65,3.4,4]}/><meshStandardMaterial color="#213154" flatShading/></mesh>
            {[-1,1].map(side => <mesh key={side} position={[side*(width/2-.12),0.61,0]}><boxGeometry args={[.09,.04,depth-.3]}/><meshBasicMaterial color="#55cfda"/></mesh>)}
          </RigidBody>)}
          {beacons.map((at,id) => <Beacon key={id} at={at} active={active.includes(id)}
            activate={() => setActive(current => current.includes(id) ? current : [...current,id])}/>)}
          <Gate open={open} win={() => setWon(true)}/>
          <RigidBody type="fixed" colliders={false}><CuboidCollider position={[0,-12,-12]} args={[80,2,80]} sensor onIntersectionEnter={() => setAttempt(value=>value+1)}/></RigidBody>
          <Ecctrl key={attempt} position={[0,2,2]} camInitDir={{x:0.3,y:0}} camInitDis={-5}
            maxVelLimit={6} jumpVel={6} capsuleHalfHeight={0.34} capsuleRadius={0.28}>
            <mesh><capsuleGeometry args={[0.28,0.66,6,12]}/><meshStandardMaterial color="#e2f7ff" metalness={0.5}/></mesh>
            <mesh position={[0,.25,-.24]}><boxGeometry args={[.35,.14,.13]}/><meshStandardMaterial color="#57ffee" emissive="#1fadc7" emissiveIntensity={2}/></mesh>
          </Ecctrl>
        </Physics>
      </Canvas>
    </KeyboardControls>
  </>;
}

const root = document.getElementById('app');
root.replaceChildren();
createRoot(root).render(<App/>);
`;