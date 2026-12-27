import {proofSvg} from "./production-formats";
import type {VectorShape} from "./production-trace";

type Placement={x:number;y:number;scale:number};
type Layout={
  id:"horizontal"|"stacked";title:string;shape:VectorShape;
  logo:Placement;mark:Placement;
};

// The format writer validates the input and expands absolute H/V commands and
// implicit repeats. Its canonical output contains only paired coordinates.
// Keep each compound path intact and keep separate silhouettes independent.
function canonical(shape:VectorShape){
  const svg=proofSvg(shape,"#000000");
  const paths=Array.from(svg.matchAll(/ d="([MLQCZ0-9. ]+)"/g),m=>m[1]);
  if(paths.length!==shape.paths.length)throw Error("invalid_layout_paths");
  return paths;
}

function placed(paths:string[],placement:Placement){
  return paths.map(path=>{
    let index=0;
    const result=path.replace(/\d+(?:\.\d+)?/g,value=>{
      const offset=index++%2===0?placement.x:placement.y;
      return String(Math.round((Number(value)*placement.scale+offset)*10000)/10000);
    });
    if(index%2)throw Error("invalid_layout_coordinates");
    return result;
  });
}

// A mark already present in the primary artwork must not be supplied again.
// Offsets and scale also position independent raster sources for comparison.
export function productionLayouts(logo:VectorShape,mark?:VectorShape):Layout[]{
  if(!mark)return [];
  const primary=canonical(logo),symbol=canonical(mark);
  const w=logo.width,h=logo.height;
  function compose(id:Layout["id"]):Layout{
    const stacked=id==="stacked";
    const side=stacked?Math.min(.56*w,Math.max(.36*w,1.35*h)):Math.min(.78*w,1.15*h);
    const ratio=side/Math.max(mark!.width,mark!.height);
    const mw=mark!.width*ratio,mh=mark!.height*ratio;
    const gap=.24*Math.min(h,side);
    const rawW=stacked?Math.max(w,mw):mw+gap+w;
    const rawH=stacked?mh+gap+h:Math.max(h,mh);
    const scale=Math.min(1,4096/Math.max(rawW,rawH));
    const width=Math.min(4096,Math.ceil(scale*rawW)),height=Math.min(4096,Math.ceil(scale*rawH));
    const x=Math.max(0,(width-scale*rawW)/2),y=Math.max(0,(height-scale*rawH)/2);
    const place=(boxWidth:number,boxHeight:number,offset:number,factor:number):Placement=>({
      x:x+scale*(stacked?(rawW-boxWidth)/2:offset),
      y:y+scale*(stacked?offset:(rawH-boxHeight)/2),
      scale:scale*factor,
    });
    const markAt=place(mw,mh,0,ratio),logoAt=place(w,h,(stacked?mh:mw)+gap,1);
    const shape={width,height,paths:[...placed(symbol,markAt),...placed(primary,logoAt)]};
    // Recheck bounds, aggregate format limits and precision loss after fitting.
    proofSvg(shape,"#000000");
    return {id,title:stacked?"Stacked":"Horizontal",shape,logo:logoAt,mark:markAt};
  }
  return [compose("horizontal"),compose("stacked")];
}
