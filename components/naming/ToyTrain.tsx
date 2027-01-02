import s from "./naming-studio.module.css";

function Wheel({x,y,radius:r}:{x:number;y:number;radius:number}){
  return <g transform={"translate("+x+" "+y+")"}>
    <circle r={r} fill="#303525"/>
    <circle r={r-3} fill="#fff9e6"/>
    <g className={s.wheelturn}>
      <circle r={r-6} fill="#818ee8"/>
      <path d={"M0 "+(6-r)+"V"+(r-6)+"M"+(6-r)+" 0H"+(r-6)} strokeWidth="2.4"/>
      <circle r="5" fill="#f9d467"/>
    </g>
  </g>;
}

// The supplied demo's toy-rental drawing. Only the validated local train
// plan can opt in. A directed plan is always painted from its saved shapes.
export default function ToyTrain({className}:{className:string}) {
  return <svg aria-hidden="true" className={className+" "+s.trainArt} data-illustration="train" viewBox="0 0 296 216" fill="none" stroke="#27291e" strokeWidth="3.25" strokeLinecap="round" strokeLinejoin="round" focusable="false">
    <g data-layer="base">
    <ellipse cx="150" cy="190" rx="131" ry="9" stroke="none" fill="#27291e" opacity=".08"/>
    <path data-trace="" pathLength="1" d="M12 188h264m-245 9h80m122 0h21"/>
    </g>
    <g className={s.pullIn}>
    <g data-layer="subject">
    <path d="M98 148h38" strokeWidth="8"/>
    <path d="M27 123V93l20-9 22 9v24Z" fill="#bcd76c"/>
    <path d="M27 93l20 8 22-8M47 101v21"/>
    <path d="M57 116V81l19-10 22 10v35Z" fill="#f9d467"/>
    <path d="M57 81l20 9 21-9M77 90v27"/>
    <path fill="#fb7549" d="M21 113h86v40H21z"/>
    <rect x="16" y="108" width="94" height="11" rx="4" fill="#ffd477"/>
    <path d="M24 132h79M24 143h79" strokeWidth="2.1"/>
    <path d="M134 143V79h65v64Z" fill="#fb7549"/>
    <rect x="125" y="68" width="80" height="14" rx="5" fill="#818ee8"/>
    <rect x="149" y="92" width="32" height="30" rx="6" fill="#fffbed"/>
    <path d="M155 113l14-14" stroke="#ecd8bf"/>
    <path d="M211 119V78h22v41" fill="#f9d467"/>
    <path d="M211 88l-6-16q-1-5 6-5h23q7 0 6 6l-7 15Z" fill="#fb7549"/>
    <path d="M198 104h41q15 1 15 20v19h-56Z" fill="#bcd76c"/>
    <ellipse cx="248" cy="125" rx="10" ry="19" fill="#ffd16b"/>
    <circle cx="252" cy="125" r="5" fill="#fffbed"/>
    <path d="M243 153h17l17 24h-34Z" fill="#fb7549"/>
    <rect x="122" y="140" width="143" height="15" rx="4" fill="#f9d467"/>
    <path d="M209 113v18m9-18v18m9-18v18" strokeWidth="2.45"/>
    </g>
    <g data-layer="detail">
    <Wheel x={40} y={169} radius={18}/>
    <Wheel x={87} y={169} radius={18}/>
    <Wheel x={163} y={160} radius={27}/>
    <Wheel x={226} y={168} radius={19}/>
    <path d="M164 162L225 170" strokeWidth="8"/>
    <path d="M164 162L225 170" stroke="#fffbed" strokeWidth="3"/>
    </g>
    </g>
    <g data-layer="accent">
    <g className={s.steam}>
    <path d="M218 55c-7-17-27-5-32-17-4-10 8-20 22-11 6-16 27-11 28 3 13 8 0 19-8 20" fill="#fffbed"/>
    <ellipse cx="166" cy="26" rx="9" ry="6" fill="#fffbed"/>
    <circle cx="144" cy="18" r="4" fill="#fffbed"/>
    </g>
    <g transform="translate(85 40) scale(0.87)">
    <path fill="#f9d467" d="M0 -16Q1 -2 12 0Q2 1 0 16Q-2 2 -12 0Q-1 -2 0 -16Z"/>
    </g>
    <g transform="translate(274 82) scale(0.82)">
    <path fill="#f9d467" d="M0 -16Q1 -2 12 0Q2 1 0 16Q-2 2 -12 0Q-1 -2 0 -16Z"/>
    </g>
    <g transform="translate(24 66) scale(0.52)">
    <path fill="#f9d467" d="M0 -16Q1 -2 12 0Q2 1 0 16Q-2 2 -12 0Q-1 -2 0 -16Z"/>
    </g>
    <path data-trace="" pathLength="1" d="M262 120l14-4m-11 11l19 4M8 123l-6-4m8 15H2"/>
    </g>
    </svg>;
}
