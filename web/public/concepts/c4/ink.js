// 일지에 쓰는 작은 펜화
const paths = {
  left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7', down:'M5 9l7 7 7-7',
  back:'M20 12H4m7-7-7 7 7 7', arrow:'M4 12h16m-7-7 7 7-7 7',
  out:'M5 19 19 5M6 5h13v13', close:'M5 5l14 14M5 19 19 5',
  menu:'M3 6h18M3 12h18M3 18h13', plus:'M12 4v16M4 12h16',
  bell:'M4 17q2-2 2-7a6 6 0 0 1 12 0q0 5 2 7ZM10 20q2 3 4 0M12 2v2',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  date:'M3 6h18v15H3zM7 3v5m10-5v5M3 11h18M7 15h2m3 0h2',
  check:'m5 12 5 5L20 6', edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4M13 21h8',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
  box:'M3 7l9-4 9 4v11l-9 4-9-4zM3 7l9 4 9-4M12 11v11M7.5 5l9 4v4',
  bag:'M5 8h14l2 13H3zM8 10V7a4 4 0 0 1 8 0v3',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0M12 17v4M9 21h6',
  range:'M3 5v14M21 5v14M6 12h12M9 9l-3 3 3 3m6-6 3 3-3 3',
  list:'M4 5h16v16H4zM9 3h6v4H9zm-1 9 3 3 5-5',
  sprout:'M12 22Q12 10 4 8M12 16Q1 17 2 6q12 0 10 10Zm0 1Q12 7 20 4M13 12Q11 2 22 2q0 11-9 10Z',
  leaf:'M3 21Q9 12 18 7M7 16Q2 6 21 3q0 18-14 13Z',
  tray:'M2 10h20Q20 19 12 19T2 10M8 21h8M7 7q-3-2 0-5M12 7q-3-2 0-5M17 7q-3-2 0-5',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6'
}
const icon = (id,size=18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"><path d="${paths[id]}"/></svg>`

function portrait(dog) {
  const white = ['d1','d3'].includes(dog.id), upright = ['d2','d7'].includes(dog.id)
  const coat = ({d1:'#fffdf6',d2:'#d28b4f',d3:'#fffdf6',d4:'#b28053',d5:'#906347',d6:'#ecbd78',d7:'#c6753e',d8:'#926043'})[dog.id]
  const spitz = dog.id === 'd7'
  const ears = upright
    ? (spitz?'M13 30Q10 17 16 7Q19 5 29 17L49 16Q59 6 62 8Q68 20 63 33':'M13 35Q1 19 9 5Q13 0 28 17L49 17Q62 0 67 6Q74 17 62 35')
    : 'M17 23Q8 20 5 39Q-1 61 19 55L56 55Q77 59 69 38Q66 20 57 22'
  return `<svg viewBox="0 0 76 72" width="64" height="60" aria-hidden="true">
    <g stroke="#493927" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
      <path d="${ears}" fill="${coat}"/>
      ${upright?'<path d="M16 26Q11 19 15 12L24 21M52 20L61 12Q64 22 60 27" fill="#e5afa0" stroke="none"/>':''}
      <path d="${white?'M15 30Q9 22 19 20Q16 12 27 14Q31 6 38 12Q48 6 51 16Q62 14 60 24Q68 25 63 35Q72 43 63 49Q68 57 55 58Q54 65 45 62Q40 69 32 63Q24 67 20 57Q7 58 11 48Q3 43 14 35Z':'M14 29Q19 16 32 16Q50 12 60 28L65 41Q68 49 57 56Q36 70 16 55Q6 48 11 39Z'}" fill="${coat}"/>
      ${upright?`<path fill="#fff6e4" stroke="none" d="M12 42Q22 49 32 39${spitz?'Q38 33 44 40':'Q36 34 36 16L40 16Q39 31 44 39'}Q52 48 63 41C66 52 50 60 38 61C25 60 8 52 12 42Z"/>
      <path d="M21 30l6-2M49 28l6 2" stroke="#fff0d5" stroke-width="4"/>`:''}
      <path d="M33 51Q38 55 43 51Q43 61 38 61T33 51" fill="#dc907b"/>
      <path d="M29 48Q32 55 38 50Q44 55 47 48M38 50v-4" fill="none"/>
      <path fill="#34291f" d="M33 43Q38 40 43 43Q38 51 33 43Z"/>
      <g fill="#302720" stroke="none"><ellipse cx="24" cy="37" rx="3.2" ry="3.9"/><ellipse cx="52" cy="37" rx="3.2" ry="3.9"/></g>
      <path d="M23 36h.5M51 36h.5" stroke="white"/><path d="M18 44l1-1m2 2 1-1m32 1 1-1m2 1 1-1" stroke="#be805d" stroke-width="1"/>
    </g></svg>`
}

function landscape() {
  const tree=(x,y,h,c)=>`<g transform="translate(${x} ${y}) scale(${h/80})">
    <path fill="${c}" d="M0-80L-9-55L-5-56 -16-38 -9-41 -20-20 -11-23 -24-6 -2-9 -1 0H2L3-10 23-6 11-24 19-20 8-41 15-38 5-56 9-54Z"/>
    <path fill="none" stroke="#f6f2e9" stroke-width="1" d="M0-67v56m-4-42 4-4 5 6M-9-36l9-8 9 10m-21 12 12-11 11 11m-25 8 14-11 13 11"/></g>`
  return `<svg class="scene" viewBox="0 0 480 130" aria-hidden="true">
    <circle cx="319" cy="40" r="22" fill="#cf7048"/>
    <path fill="#dedbc5" d="M46 102Q121 45 174 72T277 62T398 61L452 103Z"/>
    <path fill="#babd9a" d="M54 108Q142 71 223 86Q272 90 359 54Q413 30 455 106Z"/>
    <g fill="none" stroke="#5f6345" stroke-linecap="round"><path d="M156 37q8-1 10 5 0-5 8-8m9-7q5-1 7 3 1-4 6-5M217 47q4-1 6 3 0-4 5-5"/>
    <path d="M22 114Q115 74 239 101T474 108" fill="#f6f2e9"/></g>
    ${[[97,99,43],[124,94,65],[148,93,35],[300,100,42],[387,98,80],[424,103,60],[449,107,32]].map(([x,y,h],i)=>tree(x,y,h,i%2?'#596342':'#88916b')).join('')}
    <g stroke="#493e2f" stroke-width="1.5" stroke-linejoin="round">
      <path d="M315 91V73L331 58H363L378 74V93Z" fill="#f8edd4"/>
      <path d="M348 63V50h6v14" fill="#be6943"/><path d="M312 75L331 55 366 56 382 76 344 75 330 60 314 77Z" fill="#a95534"/>
      <path d="M324 92V78h8v14M351 81h5v5h-5zm13 0h5v5h-5z" fill="#70593c"/>
      <path d="M350 45q-8-6-1-10t-1-10" stroke="#bcb494" fill="none"/>
      <path d="M170 102q-5-8 2-13l14-4 3-10 7 6 5-6 2 12 9 5q1 6-10 6l-7 8 3 10h-4l-7-10-10 1-6 9h-5l6-13q-16-6-11-16 4-4 6 4Z" fill="#ba7741"/>
      <path d="M198 88h1m11 4h2M211 97q5 5 6 1" fill="none"/>
      <path d="M186 84l13 16-4 3-11-15-16-2-6-6z" fill="#923f24"/>
      <path d="M222 110L230 76 236 44 249 43 245 75 252 110H246L235 81 228 111Z" fill="#5c6445"/>
      <path d="M221 110l-2 5h12l-4-5m19-1v5h14l-9-5" fill="#765334"/>
      <path d="M237 17l-1 15 10 1v-7q8 0 6-10Z" fill="#f5d7b6"/>
      <path d="M233 19q0-14 12-13 9 1 10 12Z" fill="#bc5d3a"/>
      <path d="M234 18q-10 14-4 20l9-4 4-16Z" fill="#58422e"/>
      <path d="M234 31q7-5 14 1l8 39q-20 4-34-3Z" fill="#c99448"/>
      <path d="M239 37l-14 18-9 11 5 4 23-20" fill="#c99448"/>
      <path d="M217 67q-2 24-25 27" fill="none"/>
      <path d="M234 29l15-2 1 5-19 4-16 8-3-4Z" fill="#b55434"/>
    </g>
    <g stroke="#827451" fill="none" stroke-linecap="round"><path d="M1 124q44-14 110-9m-61 5 39-2m37 4 69-1m28-2h77m-18 5 44-1M269 108Q365 77 453 110m-101-5q40-2 67 9m-45 5q59-6 104 3"/>
    ${[47,76,144,283,404,435].map((x,i)=>`<path transform="translate(${x} ${111+i%2*4})" d="M0 0l-6-9m6 9 2-14m-2 14 7-6"/>`).join('')}</g>
    </svg>`
}
