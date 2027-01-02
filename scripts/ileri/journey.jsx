// One page, one in-memory interview. No page swaps between the four stages.
import Discovery from "./discovery";
import {connectIdentity} from "./identity";
import {connectStudio} from "./studio";
const connect=(name,memory)=>connectIdentity(name,memory,connectStudio);
export default function Journey(){return <Discovery connect={connect}/>}
