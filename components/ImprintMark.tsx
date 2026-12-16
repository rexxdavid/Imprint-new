// Reuse the original Ava message avatar as the owner-approved IMPRINT mark.
export function ImprintMark({decorative=false}:{decorative?:boolean}){
 return <span className="av imprint-mark" role={decorative?undefined:"img"} aria-label={decorative?undefined:"IMPRINT"} aria-hidden={decorative?true:undefined}>i.</span>;
}
