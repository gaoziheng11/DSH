import React, { useId } from 'react'

const icons = {
  tasks: 'M3 6l2 2 4-5M12 6h9M3 16l2 2 4-5M12 16h9',
  settings: 'M3 7h5m6 0h7M3 17h9m6 0h3M14 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm4 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  plus: 'M12 4v16M4 12h16',
  send: 'm3 11 18-8-7 18-3-7-8-3Zm8 3L21 3',
  voice: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-8v6',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3',
  team: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 20c0-7 14-7 14 0M17 5a3 3 0 0 1 0 6m1 4q4 1 4 5',
  message: 'M20 12a8 8 0 0 1-11 7l-6 2 2-6a8 8 0 1 1 15-3ZM9 12h.1m5.8 0h.1',
  plan: 'M12 9V5M4 15v-3h16v3M9 2h6v5H9zM1 16h6v5H1zm16 0h6v5h-6z',
  folder: 'M3 19V5q0-1 1-1h6l3 3h7q1 0 1 1v11q0 1-1 1H4q-1 0-1-1ZM3 10h18',
}
export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg className="dvp-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none"><path d={icons[name]} /></svg>
}

export function PetArt({ small = false }: { small?: boolean }) {
  const key = useId().replace(/:/g, '')
  return <svg aria-hidden="true" className={small ? 'dvp-logo' : 'dvp-pet'} viewBox={small ? '50 8 140 126' : '0 0 240 150'} fill="none">
    <defs>
      <linearGradient id={key + 'shell'} x1=".2" y1="0" x2=".8" y2="1">
        <stop stopColor="#a2b4ff"/><stop offset=".52" stopColor="#7160ef"/><stop offset="1" stopColor="#4947b9"/>
      </linearGradient>
      <linearGradient id={key + 'visor'} x1=".25" y1="0" x2=".7" y2="1">
        <stop stopColor="#34376a"/><stop offset="1" stopColor="#18193a"/>
      </linearGradient>
    </defs>
    {!small && <>
      <ellipse cx="120" cy="134" rx="52" ry="6" fill="currentColor" opacity=".1"/>
      <g stroke="currentColor" strokeWidth="4.5" opacity=".58" strokeLinecap="round">
        <path d="M14 78v4m10-12v20m10-29v38m10-26v14m152-13v12m10-26v40m10-31v22m10-13v4"/>
      </g>
      <path d="m186 8 3 10 10 3-10 3-3 10-3-10-10-3 10-3Z" fill="#efb551"/>
      <path d="m44 32 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill="#8e84fc"/>
      <circle cx="202" cy="114" r="3" fill="#28b99f"/>
    </>}
    <g stroke="#575ac8" strokeWidth="2" strokeLinejoin="round">
      <path d="M67 70Q65 33 75 15Q78 10 84 13L110 33H131L156 13Q163 10 166 17Q175 37 173 70Z" fill={'url(#'+key+'shell)'}/>
      <path d="m79 25 16 12-19 10zm82 0-16 12 19 10z" stroke="none" fill="#edceff"/>
      <rect x="57" y="62" width="126" height="39" rx="14" fill="#998af8"/>
      <rect x="65" y="31" width="110" height="91" rx="43" fill={'url(#'+key+'shell)'}/>
      <path d="M79 56Q90 35 124 37" stroke="white" strokeOpacity=".55" strokeWidth="4" strokeLinecap="round"/>
      <rect x="74" y="49" width="92" height="63" rx="30" fill={'url(#'+key+'visor)'} stroke="#bab9ff" strokeWidth="2.5"/>
    </g>
    <path d="M100 73v10m40-10v10" stroke="#86f8de" strokeLinecap="round" strokeWidth="9"/>
    <path d="M113 88q7 8 14 0" stroke="white" strokeWidth="3.5" strokeLinecap="round"/>
    <path d="M91 91h6m46 0h6" stroke="#ffafcf" strokeWidth="4.5" strokeLinecap="round"/>
    <path d="M177 91q0 26-31 26" stroke="#404198" strokeWidth="5" strokeLinecap="round"/>
    <rect x="134" y="111" rx="6" width="21" height="12" fill="#80f0dd" stroke="#404198" strokeWidth="2"/>
  </svg>
}
