export function mux(a,b,c){return a?c:b;}
export function gate(kind,a,b){return ({AND:a&b,OR:a|b,XOR:a^b,NAND:1-(a&b),NOR:1-(a|b),NOT:1-a})[kind];}
export function tri(a,en){return en?a:'Z';}
export function combinations(count){return Array.from({length:2**count},(_,i)=>Array.from({length:count},(_,j)=>(i>>(count-j-1))&1));}
export const gray=[0,1,3,2];
