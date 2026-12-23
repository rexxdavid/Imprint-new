import { ImprintMark } from "../ImprintMark";
import styles from "./naming-art.module.css";

export const ART_KINDS = ["coffee","fashion","food","skincare","tech","property","services","bakery","travel","general"] as const;

const viewBox = "0 0 285 264";
const paper = "#fff6df", ink = "#30261f", gold = "#f2bd51", russet = "#c9683c", shadow = "#e9ceb4";

// Always use the same imprint in the centre. The surrounding registration
// marks and ink ridges belong to research, independent of the current engine.
const ridges = [
  "M108 159C88 132 103 95 132 91C162 87 186 106 183 137C181 158 166 172 143 173",
  "M133 182C104 179 90 157 91 129C92 101 109 86 131 82C171 74 194 103 193 136C192 154 187 165 174 174",
  "M166 186C139 200 105 191 87 163C71 136 83 88 112 78C143 66 168 69 187 90C214 120 204 167 193 182",
  "M81 169C66 144 72 99 85 83C109 54 165 49 195 85C214 108 226 162 186 194C168 209 122 211 98 190",
  "M77 183C99 210 129 221 167 213C199 206 227 177 222 130C218 91 197 66 162 56C132 47 89 62 75 87C65 104 62 130 60 151",
  "M52 136C52 99 62 67 100 52C154 30 198 53 220 90C241 125 233 169 213 196C191 226 139 235 102 215C74 200 57 177 38 177",
  "M41 146C42 115 42 75 82 52C119 30 168 24 207 60C251 102 253 163 224 198C206 219 187 233 164 235M121 233C87 224 62 188 34 190",
  "M32 135C30 100 42 64 69 48C115 19 160 17 196 39C230 60 247 95 252 130C257 159 244 188 227 211M107 240C85 233 62 204 42 206",
  "M24 114C27 80 45 51 78 34C126 9 167 14 201 33C245 57 261 99 261 142C261 165 253 182 246 194",
];

function Seal() {
  return <span className={styles.seal}><ImprintMark decorative /></span>;
}

export function ImprintResearchMotion({accent, stage = 0}:{accent:string; stage?:number}) {
  return <span aria-hidden="true" className={styles.frame}>
    <svg className={styles.image} viewBox={viewBox} fill="none" strokeLinecap="round" focusable="false">
      <path d="M25 52V32h20M240 32h20v20M25 212v20h20M240 232h20v-20" stroke={accent} strokeOpacity=".44" strokeWidth="1.3"/>
      {ridges.map((d,i)=><g key={i}>
        <path d={d} stroke={accent} strokeOpacity=".1" strokeWidth="3.7"/>
        <path d={d} pathLength="100" stroke={accent} strokeWidth="3.7" className={styles.ridge} style={{animationDelay: `${i*105}ms`}}/>
        {i%3===1 && <path d={d} pathLength="100" stroke={gold} strokeWidth="4.2" className={styles.trace} style={{animationDelay: `${i*105}ms`}}/>}
      </g>)}
      <circle key={stage} cx="142.5" cy="132" r="34" stroke={accent} strokeWidth="2" className={styles.press}/>
    </svg>
    <Seal/>
  </span>;
}

function Coffee({accent}:{accent:string}) {
  const warm = /^#(?:ae4c2b|9d3f24)$/i.test(accent);
  return <>
    <ellipse cx="135" cy="134" rx="118" ry="117" fill={warm ? shadow : "#f0c54d"}/>
    <circle cx="129" cy="125" r="112" fill={warm ? "#ae4c2b" : accent}/>
    <circle cx="129" cy="125" r="104" stroke="#efc7a2" strokeWidth=".9"/>
    <path d="M188 147c93 7 52 73-11 43" stroke="#77351e" strokeWidth="21" strokeLinecap="round"/>
    <path d="M192 135c93 7 52 73-11 43" stroke="#faf4df" strokeWidth="19" strokeLinecap="round"/>
    <ellipse cx="126" cy="138" rx="81" ry="82" fill="#79361f"/>
    <circle cx="129" cy="125" r="82" fill="#faf4df"/>
    <circle cx="129" cy="125" r="71" fill="#392016"/>
    <path d="M65 132a65 65 0 0 1 124-32c-23-34-74-36-104-3-20 23-15 61 12 81-18-9-28-24-32-46Z" fill="#9e4c2c"/>
    <path d="M81 149c-15-36 13-66 45-62 31 4 36 40 12 45-26 6-35-27-6-32" stroke="#e2a66e" strokeWidth="3" strokeLinecap="round"/>
    <path d="M167 83c35 25 25 78-9 93-24 10-47 1-55-14 21 16 56 7 58-21-12 11-35 14-49 4 48 15 81-39 40-65l15 3Z" fill="#b95e35"/>
    <path d="M94 80a60 60 0 0 1 69-1M116 184c39 9 73-20 74-55" stroke="#f4c78a" strokeWidth="2" strokeLinecap="round"/>
    <g fill="#eabb83"><circle cx="103" cy="82" r="3"/><circle cx="111" cy="77" r="1.8"/><circle cx="113" cy="83" r="1.1"/><circle cx="158" cy="176" r="2.5"/><circle cx="164" cy="171" r="1.4"/></g>
  </>;
}

function Illustration({art,accent:a}:{art:string;accent:string}) {
  switch (art) {
    case "coffee": return <Coffee accent={a}/>;
    case "fashion": return <g transform="rotate(-10 142 132)">
      <path d="M112 35 43 63l-19 55 42 19 11-17-3 103q68 24 137 0l-3-103 12 17 42-19-19-55-69-28Z" fill={shadow} transform="translate(5 8)"/>
      <path d="M112 35 43 63l-19 55 42 19 11-17-3 103q68 24 137 0l-3-103 12 17 42-19-19-55-69-28Z" fill={a}/>
      <path d="M105 34q37-15 74 0l-36 38Z" fill={ink}/>
      <path d="m104 32-16 16 18 46 37-22-19-17Zm75 0 17 16-17 46-36-22 19-17Z" fill={paper}/>
      <path d="M142 74v157M31 108l40 18m144 0 40-18M77 211q65 21 131 1" stroke={paper} strokeOpacity=".6" strokeDasharray="3 4" strokeWidth="1.6"/>
      <path d="M159 105h35v31l-18 11-17-11Z" fill={ink} opacity=".32"/>
      <path d="M159 105h35v7h-35Z" fill={gold}/>
      {[90,117,144,171,198].map(y=><circle key={y} cx="142" cy={y} r="3.5" fill={paper}/>)}
    </g>;
    case "food": return <g transform="rotate(-12 142 132)">
      <circle cx="149" cy="142" r="109" fill={shadow}/>
      <circle cx="142" cy="132" r="109" fill={a}/>
      <circle cx="142" cy="132" r="100" stroke={paper} strokeWidth="2" strokeDasharray="1 8"/>
      <circle cx="142" cy="132" r="89" fill={paper}/>
      <path d="M84 101q20-53 66-41c37 10 23 43 47 51s36 64-7 84c-35 15-40-11-77-1s-60-61-29-93Z" fill={gold}/>
      <g stroke={russet} strokeWidth="8">
        <path d="M117 174c-37-10-43-42-17-51 37-13 67 14 91-6M132 177c39 23 68-9 48-25-15-13-30 11-55 2s-25-30 5-46 1-33-12-21"/>
        <path d="M91 114q35-31 60 1t42 24"/>
      </g>
      <g fill="#3e6642"><path d="M132 134q-40 11-44-28 40-10 44 28Zm0 0q-24-34 14-50 20 32-14 50Zm0 0q15-34 45-13-13 29-45 13Z"/></g>
      <circle cx="99" cy="157" r="11" fill="#b53e21"/><circle cx="172" cy="176" r="14" fill="#b53e21"/>
      <path d="M93 154q1-4 5-4m66 25q1-6 7-7" stroke={paper} strokeWidth="2"/>
    </g>;
    case "skincare": return <>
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
    case "tech": return <g transform="rotate(-10 142 132)">
      <rect x="37" y="55" width="222" height="169" rx="23" fill={shadow}/>
      <rect x="30" y="45" width="222" height="169" rx="23" fill={a}/>
      <path d="M31 80h220" stroke={paper} strokeWidth="1.8"/>
      {[50,64,78].map(x=><circle key={x} cx={x} cy="63" r="4" fill={paper}/>)}
      <path d="m68 151 48-39 40 46 60-51" stroke={paper} strokeWidth="5"/>
      <g fill={gold} stroke={a} strokeWidth="4"><circle cx="68" cy="151" r="11"/><circle cx="116" cy="112" r="11"/><circle cx="156" cy="158" r="11"/><circle cx="216" cy="107" r="11"/></g>
      <path d="m184 155 74 44-32 7 17 31-20 10-16-31-23 23Z" fill={paper} stroke={ink} strokeWidth="4"/>
    </g>;
    case "property": return <>
      <path d="M44 235V120a99 99 0 0 1 198 0v115Z" fill={shadow}/>
      <circle cx="180" cy="79" r="33" fill={gold}/>
      <path d="m28 141 93-77 72 57 60 7v108H28Z" fill={a}/>
      <path d="m121 64 72 57v115h-72Z" fill={ink} opacity=".28"/>
      <path d="M52 235v-76a27 27 0 0 1 54 0v76M141 136h28v44h-28Zm72 14h21v30h-21Z" fill={paper}/>
      <path d="m18 143 103-86 78 62" stroke={russet} strokeWidth="8"/>
      <path d="M165 235v-29h47v29m-61 0v-15h47v15" fill={gold} stroke={a} strokeWidth="2"/>
    </>;
    case "services": return <g transform="rotate(9 142 132)">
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
    case "bakery": return <g transform="rotate(-20 142 132)">
      <circle cx="142" cy="132" r="112" fill={a}/>
      <circle cx="142" cy="132" r="101" stroke={gold} strokeDasharray="1 8" strokeWidth="2"/>
      <path d="M24 150c0-51 53-77 117-77s118 26 118 77q0 55-118 55T24 150Z" fill={ink} opacity=".36"/>
      <path d="M21 143C21 96 70 63 141 63s116 33 116 80q0 51-116 51T21 143Z" fill={russet}/>
      <path d="M21 135C21 94 77 58 141 58s116 32 116 77q0 35-116 35T21 135Z" fill={gold}/>
      {[81,136,191].map(x=><g key={x} transform={`translate(${x} 0)`}>
        <path d="M9 73Q-33 101-8 148 29 123 9 73Z" fill={russet}/>
        <path d="M9 73Q-17 113-8 148 29 123 9 73Z" fill={paper}/>
      </g>)}
      <path d="m45 125 4-2m-6 11 5 1m62-51 4-3m50 49 5-2m-62 13 4 3m117-14 5-1m-10-9 4-1" stroke={paper} strokeWidth="3"/>
    </g>;
    case "travel": return <g transform="rotate(-12 142 132)">
      <circle cx="151" cy="140" r="111" fill={shadow}/>
      <circle cx="143" cy="132" r="111" fill={a}/>
      <g stroke={paper} opacity=".55" strokeWidth="1.8">
        <ellipse cx="143" cy="132" rx="60" ry="111"/><path d="M32 132h222M143 21v222M52 69q91 37 182 0M52 195q91-37 182 0"/>
      </g>
      <path d="m29 88 225-17-128 119-9-53Z" fill={paper}/>
      <path d="m117 137 137-66-116 82-12 37Z" fill={gold}/>
      <path d="m254 71-116 82 74 60Z" fill={paper}/>
      <path d="m126 190 12-37 18 15Z" fill={russet}/>
    </g>;
    default: return <>
      <g transform="translate(143 132)">
        {Array.from({length:12},(_,i)=><g key={i} transform={`rotate(${i*30})`}>
          <path d="M0-105Q46-119 12-40L0-30-15-39Q-40-94 0-105Z" fill={i%2?a:gold}/>
          <path d="M1-98 0-54" stroke={paper} strokeWidth="2"/>
        </g>)}
      </g>
      <circle cx="143" cy="132" r="46" fill={paper}/>
      <path d="M143 96q0 36 36 36-36 0-36 36 0-36-36-36 36 0 36-36Z" fill={a}/>
    </>;
  }
}

function Award({accent}:{accent:string}) {
  return <>
    <path d="M103 163 75 251l38-19 19 22 14-86M181 163l29 88-38-19-19 22-14-86Z" fill={accent}/>
    <g transform="translate(142.5 113)">
      {Array.from({length:18},(_,i)=><path key={i} transform={`rotate(${i*20})`} d="m-15-72 3-18q12-13 24 0l4 24h-32Z" fill={gold}/>)}
      <circle r="80" fill={gold}/><circle r="76" fill={accent}/><circle r="66" stroke={paper} strokeWidth="2" strokeDasharray="1 6"/>
      <path d="m-33 2 25 24 46-53" stroke={paper} strokeWidth="14"/>
    </g>
    <g className={styles.spark} fill={gold}>
      <path d="M30 48Q30 74 8 74q22 0 22 26 0-26 22-26-22 0-22-26ZM253 149q0 26-22 26 22 0 22 26 0-26 22-26-22 0-22-26Z"/>
      <circle cx="40" cy="189" r="6"/><circle cx="246" cy="66" r="7"/>
    </g>
  </>;
}

type Props = {art:string;accent:string;busy?:boolean;celebrate?:boolean;stage?:number};
export default function NamingArt({art,accent,busy,celebrate,stage}:Props) {
  if (busy) return <ImprintResearchMotion accent={accent} stage={stage}/>;
  return <svg className={styles.image} aria-hidden="true" focusable="false" viewBox={viewBox} fill="none" strokeLinecap="round" strokeLinejoin="round">
    {celebrate ? <Award accent={accent}/> : <Illustration art={art} accent={accent}/>}
  </svg>;
}
