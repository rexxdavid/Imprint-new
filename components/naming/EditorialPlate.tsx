import { IllustratedObject } from "./IllustratedObjects";

const paper="#fff6df",ink="#30261f",gold="#f2bd51",russet="#c9683c",shadow="#e9ceb4";

// Original N06 cup and saucer paths, split along their physical edges for motion.
function Coffee({accent}:{accent:string}) {
  const warm = /^#(?:ae4c2b|9d3f24)$/i.test(accent);
  return <>
    <g data-layer="base">
    <ellipse cx="135" cy="134" rx="118" ry="117" fill={warm ? shadow : "#f0c54d"}/>
    <circle cx="129" cy="125" r="112" fill={warm ? "#ae4c2b" : accent}/>
    <circle cx="129" cy="125" r="104" stroke="#efc7a2" strokeWidth=".9"/>
    </g><g data-layer="subject">
    <path d="M188 147c93 7 52 73-11 43" stroke="#77351e" strokeWidth="21" strokeLinecap="round"/>
    <path d="M192 135c93 7 52 73-11 43" stroke="#faf4df" strokeWidth="19" strokeLinecap="round"/>
    <ellipse cx="126" cy="138" rx="81" ry="82" fill="#79361f"/>
    <circle cx="129" cy="125" r="82" fill="#faf4df"/>
    <circle cx="129" cy="125" r="71" fill="#392016"/>
    </g><g data-layer="detail">
    <path d="M65 132a65 65 0 0 1 124-32c-23-34-74-36-104-3-20 23-15 61 12 81-18-9-28-24-32-46Z" fill="#9e4c2c"/>
    <path data-trace="" pathLength={1} d="M81 149c-15-36 13-66 45-62 31 4 36 40 12 45-26 6-35-27-6-32" stroke="#e2a66e" strokeWidth="3" strokeLinecap="round"/>
    <path d="M167 83c35 25 25 78-9 93-24 10-47 1-55-14 21 16 56 7 58-21-12 11-35 14-49 4 48 15 81-39 40-65l15 3Z" fill="#b95e35"/>
    </g><g data-layer="accent">
    <path d="M94 80a60 60 0 0 1 69-1M116 184c39 9 73-20 74-55" stroke="#f4c78a" strokeWidth="2" strokeLinecap="round"/>
    <g fill="#eabb83"><circle cx="103" cy="82" r="3"/><circle cx="111" cy="77" r="1.8"/><circle cx="113" cy="83" r="1.1"/><circle cx="158" cy="176" r="2.5"/><circle cx="164" cy="171" r="1.4"/></g>
    </g>
  </>;
}

function Detail({art,a}:{art:string;a:string}) {
  switch(art){
    case "garment": return <g transform="rotate(-10 142 132)">
      <path d="M112 35 43 63l-19 55 42 19 11-17-3 103q68 24 137 0l-3-103 12 17 42-19-19-55-69-28Z" fill={shadow} transform="translate(5 8)"/>
      <path d="M112 35 43 63l-19 55 42 19 11-17-3 103q68 24 137 0l-3-103 12 17 42-19-19-55-69-28Z" fill={a}/>
      <path d="M105 34q37-15 74 0l-36 38Z" fill={ink}/>
      <path d="m104 32-16 16 18 46 37-22-19-17Zm75 0 17 16-17 46-36-22 19-17Z" fill={paper}/>
      <path d="M142 74v157M31 108l40 18m144 0 40-18M77 211q65 21 131 1" stroke={paper} strokeOpacity=".6" strokeDasharray="3 4" strokeWidth="1.6"/>
      <path d="M159 105h35v31l-18 11-17-11Z" fill={ink} opacity=".32"/>
      <path d="M159 105h35v7h-35Z" fill={gold}/>
      {[90,117,144,171,198].map(y=><circle key={y} cx="142" cy={y} r="3.5" fill={paper}/>)}
    </g>;
    case "bottle": return <>
      <circle cx="160" cy="126" r="108" fill={shadow}/>
      <path d="M76 208C20 159 22 101 41 78c34 32 52 81 35 130ZM75 206Q16 208 9 155q45 6 66 51ZM202 207q12-76 69-80-17 57-69 80Z" fill={a}/>
      <g transform="rotate(12 145 132)">
        <rect x="121" y="9" width="42" height="72" rx="21" fill={ink}/>
        <rect x="105" y="54" width="74" height="34" rx="7" fill={gold}/>
        <path d="M116 87v8q-31 8-31 34v94q0 17 17 17h80q17 0 17-17v-94q0-26-31-34v-8Z" fill={a}/>
        <path d="M116 104q-19 8-19 25M135 20q-6 2-6 14" stroke={paper} strokeOpacity=".66" strokeWidth="5"/>
        <path d="M85 137h114v75H85Z" fill={paper}/>
        <path d="M142 149q-32 43 0 46 32-3 0-46Z" fill={a}/>
      </g>
    </>;
    case "screen": return <g transform="rotate(-10 142 132)">
      <rect x="37" y="55" width="222" height="169" rx="23" fill={shadow}/>
      <rect x="30" y="45" width="222" height="169" rx="23" fill={a}/>
      <path d="M31 80h220" stroke={paper} strokeWidth="1.8"/>
      {[50,64,78].map(x=><circle key={x} cx={x} cy="63" r="4" fill={paper}/>)}
      <path d="m68 151 48-39 40 46 60-51" stroke={paper} strokeWidth="5"/>
      <g fill={gold} stroke={a} strokeWidth="4"><circle cx="68" cy="151" r="11"/><circle cx="116" cy="112" r="11"/><circle cx="156" cy="158" r="11"/><circle cx="216" cy="107" r="11"/></g>
      <path d="m184 155 74 44-32 7 17 31-20 10-16-31-23 23Z" fill={paper} stroke={ink} strokeWidth="4"/>
    </g>;
    case "structure": return <>
      <path d="M44 235V120a99 99 0 0 1 198 0v115Z" fill={shadow}/>
      <circle cx="180" cy="79" r="33" fill={gold}/>
      <path d="m28 141 93-77 72 57 60 7v108H28Z" fill={a}/>
      <path d="m121 64 72 57v115h-72Z" fill={ink} opacity=".28"/>
      <path d="M52 235v-76a27 27 0 0 1 54 0v76M141 136h28v44h-28Zm72 14h21v30h-21Z" fill={paper}/>
      <path d="m18 143 103-86 78 62" stroke={russet} strokeWidth="8"/>
      <path d="M165 235v-29h47v29m-61 0v-15h47v15" fill={gold} stroke={a} strokeWidth="2"/>
    </>;
    case "ledger": return <g transform="rotate(9 142 132)">
      <rect x="63" y="36" width="174" height="203" rx="13" fill={shadow}/>
      <rect x="55" y="27" width="174" height="203" rx="13" fill={a}/>
      <rect x="69" y="48" width="146" height="169" rx="4" fill={paper}/>
      <path d="M98 31h22a22 22 0 0 1 44 0h22v29H98Z" fill={gold}/>
      <circle cx="142" cy="30" r="7" fill={a}/>
      {[94,135,176].map(y=><g transform={`translate(0 ${y})`} key={y}>
        <path d="m83 0 9 9 17-20" stroke={a} strokeWidth="6"/>
        <path d="M124-2h71m-71 9h42" stroke={ink} strokeWidth="3"/>
      </g>)}
      <g transform="rotate(20 209 141)">
        <rect x="202" y="63" width="21" height="140" rx="5" fill={russet}/>
        <path d="M202 194h21l-10 29Z" fill={gold}/><path d="m209 213 4 10 3-10Z" fill={ink}/>
        <path d="M202 79h21v8h-21Z" fill={gold}/>
      </g>
    </g>;
    default:return null;
  }
}

export const plates = new Set(["cup","instrument","loaf","cake","mushroom","keys","crate","structure","bottle","garment","ledger","screen"]);
export function EditorialPlate({art,warm,className}:{art:string;warm:boolean;className?:string}) {
  const subject=art==="instrument"?"telescope":art;
  const accent=warm?"#ae4c2b":art==="bottle"?"#923952":art==="structure"?"#155780":"#005e58";
  return <svg className={className} data-illustration={subject} aria-hidden="true" viewBox="0 0 285 264" fill="none" strokeLinecap="round" strokeLinejoin="round">
    {art==="cup"?<Coffee accent={accent}/>:["telescope","mushroom","loaf","cake","keys","crate"].includes(subject)?
      <IllustratedObject subject={subject}/>:<g data-layer="subject"><Detail art={art} a={accent}/></g>}
  </svg>;
}
