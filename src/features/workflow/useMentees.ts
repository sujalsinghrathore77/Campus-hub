import {useEffect,useState} from "react";
import {roster} from "../records/service";

export function useMentees(role:string){
 const [total,set]=useState(0),[error,fail]=useState("");
 useEffect(()=>{let active=true;if(role==="faculty")roster().then(r=>active&&set(r.total)).catch(e=>active&&fail(e.message));return()=>{active=false}},[role]);return {total:role==="faculty"?total:0,error};
}
