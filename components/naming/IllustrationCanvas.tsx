import type { Shape } from "../../src/lib/naming-illustration";

function Node({shape}:{shape:Shape}) {
  if (shape.t==="g") return <g transform={shape.transform} opacity={shape.opacity}>{shape.children.map((child,i)=><Node key={i} shape={child}/>)}</g>;
  const shared = {fill:shape.fill??"none", stroke:shape.stroke, strokeWidth:shape.sw, opacity:shape.opacity,
    strokeLinecap:shape.t==="path"&&shape.cap?"round" as const:undefined, strokeLinejoin:"round" as const};
  if (shape.t==="circle") return <circle cx={shape.cx} cy={shape.cy} r={shape.r} {...shared}/>;
  if (shape.t==="ellipse") return <ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...shared}/>;
  if (shape.t==="rect") return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.rx} {...shared}/>;
  return <path d={shape.d} {...shared}/>;
}

export default function IllustrationCanvas({layers, className}:{layers:Shape[]; className?:string}) {
  return <svg className={className} aria-hidden="true" focusable="false" viewBox="0 0 285 264" fill="none">
    {layers.map((layer,i)=><Node key={i} shape={layer}/>)}
  </svg>;
}
