import { memo } from "react";
import type { CSSProperties } from "react";
const lights=[
 [3,13,7,9,-2,16],[12,37,4,11,-6,-18],[20,8,5,13,-9,13],[29,59,6,10,-4,-22],[37,24,3,15,-12,22],[44,82,7,12,-5,14],
 [53,10,5,12,-3,-16],[61,49,4,14,-10,22],[69,18,6,11,-7,-18],[78,72,3,15,-5,16],[86,30,7,12,-8,-20],[95,12,5,10,-3,17],
 [97,54,4,14,-7,-15],[92,86,7,11,-9,18],[80,5,3,11,-2,-13],[71,93,6,14,-6,20],[59,85,4,12,-8,-19],[46,38,3,10,-4,18],
 [34,92,5,15,-11,17],[23,73,4,13,-6,-11],[10,89,7,12,-1,16],[4,61,3,11,-5,-13],[16,18,4,13,-9,12],[88,57,5,13,-5,19],
 [6,47,5,12,-8,17],[14,95,4,10,-3,-18],[25,44,4,13,-9,15],[32,5,6,12,-6,-20],[51,65,4,11,-7,19],[65,7,6,14,-11,-17],[83,91,5,10,-5,13],[98,31,4,14,-9,-21]
] as const;
function AmbientSparkles(){
 return <div className="ambient-sparkles" aria-hidden="true">{lights.map(([x,y,s,d,delay,drift],i)=><span key={i} className={`ambient-light ${i%3===0?"ambient-star":"ambient-dot"}`} style={{"--light-x":`${x}%`,"--light-y":`${y}%`,"--light-size":`${s}px`,"--light-duration":`${d}s`,"--light-delay":`${delay}s`,"--light-drift":`${drift}px`} as CSSProperties}/>)}</div>;
}
export default memo(AmbientSparkles);
