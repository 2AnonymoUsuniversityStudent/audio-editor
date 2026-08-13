import { useEffect, useRef, useState } from 'react'
import { audioBufferToWav, editBuffer, type AudioEdit } from './audio'
import './App.css'

type Track = { id: string; name: string; kind: 'vocal' | 'music' | 'harmony'; color: string; buffer?: AudioBuffer; gain: number; pan: number; muted: boolean; solo: boolean; take: number; history: AudioBuffer[]; future: AudioBuffer[] }
const seedTracks: Track[] = [
  { id: 'main', name: 'メインボーカル', kind: 'vocal', color: '#8b5cf6', gain: .9, pan: 0, muted: false, solo: false, take: 1, history: [], future: [] },
  { id: 'harmony', name: 'ハモリ', kind: 'harmony', color: '#f472b6', gain: .7, pan: .2, muted: false, solo: false, take: 1, history: [], future: [] },
  { id: 'music', name: 'カラオケ音源', kind: 'music', color: '#22c55e', gain: .75, pan: 0, muted: false, solo: false, take: 1, history: [], future: [] },
]
const icons: Record<string,string> = { vocal: '🎙', harmony: '♫', music: '▤' }
const fmt = (seconds:number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}.${String(Math.floor(seconds % 1 * 10))}`

function Waveform({ track, selected, onSelect }: { track: Track; selected:boolean; onSelect:()=>void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current; if (!c) return
    const dpr = devicePixelRatio || 1; c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr
    const ctx = c.getContext('2d'); if (!ctx) return
    ctx.scale(dpr,dpr); const w=c.clientWidth,h=c.clientHeight; ctx.clearRect(0,0,w,h)
    ctx.fillStyle = track.color + (selected ? '35':'20'); ctx.fillRect(0,0,w,h)
    ctx.strokeStyle=track.color; ctx.lineWidth=1.4; ctx.beginPath()
    if (track.buffer) {
      const data=track.buffer.getChannelData(0); const step=Math.max(1,Math.floor(data.length/w))
      for(let x=0;x<w;x++){ let min=1,max=-1; for(let j=0;j<step;j++){const v=data[x*step+j]||0;min=Math.min(min,v);max=Math.max(max,v)} ctx.moveTo(x,h*(.5+min*.42));ctx.lineTo(x,h*(.5+max*.42)) }
    } else {
      for(let x=0;x<w;x+=3){ const amp=(Math.sin(x*.11)+Math.sin(x*.031)*.7)*h*.13; ctx.moveTo(x,h/2-amp);ctx.lineTo(x,h/2+amp) }
    }
    ctx.stroke()
  },[track.buffer,track.color,selected])
  return <canvas className="wave" ref={canvas} onClick={onSelect} aria-label={`${track.name}の波形`} />
}

function App() {
  const [tracks,setTracks]=useState(seedTracks), [selected,setSelected]=useState('main'), [playing,setPlaying]=useState(false)
  const [recording,setRecording]=useState(false), [position,setPosition]=useState(0), [bpm,setBpm]=useState(120)
  const [selection,setSelection]=useState<[number,number]>([0,8]), [panel,setPanel]=useState('ボーカルチェイン')
  const [notice,setNotice]=useState('カラオケ音源を読み込んで、録音を始めましょう'), [noise,setNoise]=useState(35)
  const context=useRef<AudioContext | undefined>(undefined), nodes=useRef<AudioBufferSourceNode[]>([]), recorder=useRef<MediaRecorder | undefined>(undefined), chunks=useRef<Blob[]>([])
  const duration=Math.max(30,...tracks.map(t=>t.buffer?.duration||0))
  const current=tracks.find(t=>t.id===selected)!

  useEffect(()=>{ if(!playing)return; const timer=setInterval(()=>setPosition(p=>p>=duration?(setPlaying(false),0):p+.1),100);return()=>clearInterval(timer)},[playing,duration])
  const ensureContext=()=>context.current ||= new AudioContext()
  const stop=()=>{nodes.current.forEach(n=>{try{n.stop()}catch{}});nodes.current=[];setPlaying(false)}
  const play=()=>{
    if(playing){stop();return} const ctx=ensureContext(); const anySolo=tracks.some(t=>t.solo)
    nodes.current=tracks.flatMap(t=>{if(!t.buffer||t.muted||(anySolo&&!t.solo))return[];const s=ctx.createBufferSource(),g=ctx.createGain(),p=ctx.createStereoPanner();s.buffer=t.buffer;g.gain.value=t.gain;p.pan.value=t.pan;s.connect(g).connect(p).connect(ctx.destination);s.start(0,Math.min(position,t.buffer.duration));return[s]});setPlaying(true)
  }
  const importFile=async(file:File, target=selected)=>{const ctx=ensureContext();const buffer=await ctx.decodeAudioData(await file.arrayBuffer());setTracks(ts=>ts.map(t=>t.id===target?{...t,name:t.kind==='music'?file.name.replace(/\.[^.]+$/,''):t.name,buffer,history:[],future:[]}:t));setNotice(`${file.name} を読み込みました`)}
  const edit=(kind:AudioEdit)=>{if(!current.buffer){setNotice('先に音声を読み込むか録音してください');return}const ctx=ensureContext();const next=editBuffer(ctx,current.buffer,kind,selection[0],Math.min(selection[1],current.buffer.duration));setTracks(ts=>ts.map(t=>t.id===selected?{...t,buffer:next,history:[...t.history,t.buffer!],future:[]}:t));setNotice('編集を適用しました')}
  const undo=(redo=false)=>setTracks(ts=>ts.map(t=>{if(t.id!==selected)return t;const stack=redo?t.future:t.history;if(!t.buffer||!stack.length)return t;const buffer=stack.at(-1)!;return{...t,buffer,history:redo?[...t.history,t.buffer]:stack.slice(0,-1),future:redo?stack.slice(0,-1):[...t.future,t.buffer]}}))
  const toggleRecord=async()=>{
    if(recording){recorder.current?.stop();setRecording(false);return}
    try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const r=new MediaRecorder(stream);chunks.current=[];r.ondataavailable=e=>chunks.current.push(e.data);r.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());const blob=new Blob(chunks.current,{type:r.mimeType});const buffer=await ensureContext().decodeAudioData(await blob.arrayBuffer());setTracks(ts=>ts.map(t=>t.id===selected?{...t,buffer,take:t.take+1,history:t.buffer?[...t.history,t.buffer]:t.history,future:[]}:t));setNotice('新しいテイクを録音しました')};recorder.current=r;r.start();setRecording(true);setNotice('録音中… ヘッドホンの使用を推奨します')}catch{setNotice('マイクの利用を許可してください')}
  }
  const exportMix=async()=>{const loaded=tracks.filter(t=>t.buffer&&!t.muted);if(!loaded.length){setNotice('書き出す音声がありません');return}const sr=48000,len=Math.ceil(Math.max(...loaded.map(t=>t.buffer!.duration))*sr),off=new OfflineAudioContext(2,len,sr);loaded.forEach(t=>{const s=off.createBufferSource(),g=off.createGain(),p=off.createStereoPanner();s.buffer=t.buffer!;g.gain.value=t.gain;p.pan.value=t.pan;s.connect(g).connect(p).connect(off.destination);s.start()});const rendered=await off.startRendering(),url=URL.createObjectURL(audioBufferToWav(rendered)),a=document.createElement('a');a.href=url;a.download='uta-mix.wav';a.click();URL.revokeObjectURL(url);setNotice('48kHz / 16bit WAVを書き出しました')}
  const setTrack=(id:string,patch:Partial<Track>)=>setTracks(ts=>ts.map(t=>t.id===id?{...t,...patch}:t))

  return <div className="app">
    <header><div className="brand"><span className="brandmark">U</span><div><strong>UTA Studio</strong><small>歌ってみた制作ワークスペース</small></div></div><div className="project"><span className="saved">● 保存済み</span><b>新しいカバー</b><span>♩ {bpm} BPM　4/4</span></div><button className="export" onClick={exportMix}>↗ ミックスを書き出す</button></header>
    <nav><button>ファイル</button><button>編集</button><button>トラック</button><button>エフェクト</button><div className="history"><button onClick={()=>undo()}>↶</button><button onClick={()=>undo(true)}>↷</button></div><div className="notice">{notice}</div></nav>
    <main>
      <aside className="left"><h3>プロジェクト</h3><button className="primary" onClick={()=>document.getElementById('file')?.click()}>＋ 音源を読み込む</button><input id="file" type="file" accept="audio/*" hidden onChange={e=>e.target.files?.[0]&&importFile(e.target.files[0])}/><section><p>制作フロー</p>{['① カラオケ音源','② メイン録音','③ ハモリ・コーラス','④ ボーカル編集','⑤ ミックス・書き出し'].map((x,i)=><div className={`flow ${i===1?'active':''}`} key={x}><span>{x}</span>{i===1&&<em>進行中</em>}</div>)}</section><section><p>ツール</p>{['✦ ノイズクリーン','♬ ピッチ補正','≋ タイミング補正','♫ ハモリ生成','▥ スペクトログラム'].map(x=><button className="tool" key={x} onClick={()=>setPanel(x.slice(2))}>{x}</button>)}</section></aside>
      <section className="workspace">
        <div className="transport"><button onClick={()=>setPosition(0)}>◀</button><button className="play" onClick={play}>{playing?'■':'▶'}</button><button className={`record ${recording?'on':''}`} onClick={toggleRecord}>●</button><div className="time">{fmt(position)} <small>/ {fmt(duration)}</small></div><label>BPM <input value={bpm} onChange={e=>setBpm(+e.target.value)} type="number"/></label><span>♩ 4/4</span><span>グリッド 1/8</span><span>♬ 120</span></div>
        <div className="ruler">{Array.from({length:17},(_,i)=><span key={i}>{i+1}</span>)}</div>
        <div className="timeline">{tracks.map(t=><div className={`track ${selected===t.id?'selected':''}`} key={t.id}><div className="trackhead" onClick={()=>setSelected(t.id)}><i style={{background:t.color}}>{icons[t.kind]}</i><div><b>{t.name}</b><small>{t.buffer?`${fmt(t.buffer.duration)}・テイク ${t.take}`:'音声をドロップ'}</small></div><div className="toggles"><button className={t.muted?'active':''} onClick={()=>setTrack(t.id,{muted:!t.muted})}>M</button><button className={t.solo?'active':''} onClick={()=>setTrack(t.id,{solo:!t.solo})}>S</button></div></div><Waveform track={t} selected={selected===t.id} onSelect={()=>setSelected(t.id)}/></div>)}</div>
        <div className="editor"><div className="tabs"><b>クリップ編集</b><span>選択: {fmt(selection[0])} — {fmt(selection[1])}</span></div><div className="editrow"><button onClick={()=>edit('cut')}>✂ カット</button><button onClick={()=>edit('trim')}>▱ トリミング</button><button onClick={()=>edit('normalize')}>↕ ノーマライズ</button><button onClick={()=>edit('fadeIn')}>◢ フェードイン</button><button onClick={()=>edit('fadeOut')}>◣ フェードアウト</button><label>範囲 <input type="range" min="1" max={Math.max(2,duration)} value={selection[1]} onChange={e=>setSelection([0,+e.target.value])}/></label></div></div>
      </section>
      <aside className="right"><div className="paneltitle"><b>{panel}</b><button>•••</button></div><div className="preset"><span>プリセット</span><select><option>クリアボーカル</option><option>パワフル</option><option>バラード</option></select></div><Effect name="ノイズ除去" value={noise} setValue={setNoise} suffix="%"/><Effect name="コンプレッサー" value={55} suffix="%"/><Effect name="3バンドEQ" value={62} suffix="%"/><Effect name="ディエッサー" value={28} suffix="%"/><Effect name="リバーブ" value={18} suffix="%"/><div className="pitch"><b>ピッチ補正</b><label>キー <select><option>C Major</option><option>A Minor</option><option>自動検出</option></select></label><label>補正スピード <input type="range" defaultValue="42"/></label></div><div className="meter"><span>L</span><i/><i/><span>R</span></div><small className="latency">● 入力モニター　遅延 8ms</small></aside>
    </main>
    <footer><span>48,000 Hz　24-bit</span><span>オーディオエンジン準備完了</span><span>CPU 4%　▮▮▯▯</span></footer>
  </div>
}
function Effect({name,value,setValue,suffix}:{name:string;value:number;setValue?:(n:number)=>void;suffix:string}){const [on,setOn]=useState(true);return <div className={`effect ${on?'':'disabled'}`}><div><b>{name}</b><button onClick={()=>setOn(!on)}>{on?'ON':'OFF'}</button></div><input type="range" value={value} onChange={e=>setValue?.(+e.target.value)}/><span>{value}{suffix}</span></div>}
export default App
