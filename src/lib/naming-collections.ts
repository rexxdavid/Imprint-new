export function collectionStarts(round:{ideas:unknown[];plan:{collectionSizes?:number[];groups:string[]}}){
  const sizes=round.plan.collectionSizes?.length?round.plan.collectionSizes:round.plan.groups.map((_,i)=>Math.min(5,Math.max(0,round.ideas.length-i*5)));
  const starts:number[]=[];
  let at=0;
  for(const size of sizes){starts.push(at);at+=size;}
  return starts;
}
export function collectionOf(round:{ideas:unknown[];plan:{collectionSizes?:number[];groups:string[]}},index:number){
  const starts=collectionStarts(round);
  let group=0;
  for(let i=0;i<starts.length;i++)if(index>=starts[i])group=i;
  return group;
}
