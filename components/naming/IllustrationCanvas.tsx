import { paint, shapePath, type IllustrationPlan, type PlanShape } from "../../src/lib/naming-illustration";

function Shape({shape}:{shape:PlanShape}) {
  const fill = paint(shape.fillToken);
  const stroke = paint(shape.strokeToken);
  const common = {fill, stroke: shape.strokeToken ? stroke : undefined, strokeWidth: shape.width, strokeLinecap:"round" as const, strokeLinejoin:"round" as const};
  if (shape.kind==="rect") {
    const [x,y,w,h,rx] = shape.points;
    return <rect x={x} y={y} width={w} height={h} rx={rx} {...common}/>;
  }
  if (shape.kind==="ellipse") {
    const [cx,cy,rx,ry] = shape.points;
    return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} {...common}/>;
  }
  return <path {...(shape.strokeToken&&!shape.fillToken?{"data-trace":"",pathLength:1}:{})} d={shapePath(shape)} {...common}/>;
}

export default function IllustrationCanvas({plan, className, reveal=false}:{plan:IllustrationPlan; className?:string; reveal?:boolean}) {
  return <svg data-illustration="scene" className={className} aria-hidden="true" focusable="false" viewBox="0 0 285 264" fill="none">
    <g data-reveal-subject={reveal?plan.subject:undefined}>
      {plan.layers.map((layer,i)=><g key={i} data-layer={layer.role}><g transform={layer.transform}>
        {layer.shapes.map((shape,j)=>reveal&&layer.role==="detail"?
          <g key={j} data-petal=""><Shape shape={shape}/></g>:<Shape key={j} shape={shape}/>)}
      </g></g>)}
    </g>
  </svg>;
}
