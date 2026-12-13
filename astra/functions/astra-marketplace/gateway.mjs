import {statements} from "./statements.mjs";
const owner="proctor18s-projects", ownerId="team_K3FUgR1u8JQrPhjicCl6CJpg";
export const audience="https://vercel.com/"+owner;
export const trustedIssuers=["https://oidc.vercel.com","https://oidc.vercel.com/"+owner];
export function deploymentClaims(c) {
  if (typeof c.project !== "string" || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(c.project) ||
    !/^prj_[A-Za-z0-9]+$/.test(c.project_id ?? "") || c.owner!==owner || c.owner_id!==ownerId ||
    !trustedIssuers.includes(c.iss) || c.aud!==audience ||
    c.environment!=="production" || c.sub!==`owner:${owner}:project:${c.project}:environment:production`) return null;
  return { projectId:c.project_id, projectName:c.project };
}
export const safeBoundRole = role => typeof role === "string" && /^astra_[a-z0-9_]{1,57}$/.test(role);
const publicOps=new Set(["locations","activeListings","listing","issueEnrollment"]);
const count=Object.freeze({profiles:0,locations:0,profile:0,threads:0,activeListings:0,ownListings:0,
  leaseUpload:1,issueEnrollment:1,listing:1,thread:1,deleteListing:1,messages:1,startThread:1,findThread:1,
  sendMessage:2,saveProfile:7,createListing:8,updateListing:9});
const headers={"cache-control":"private, no-store","x-content-type-options":"nosniff"};
const fail=(status,error)=>Response.json({error},{status,headers});
async function requestBody(req){
  const reader=req.body?.getReader();
  if (!reader) return null;
  const decoder=new TextDecoder(); let text="", length=0;
  while(true){const {done,value}=await reader.read(); if(done)break;
    length+=value.byteLength;
    if(length>24000){await reader.cancel(); return null;}
    text+=decoder.decode(value,{stream:true});
  }
  try{return JSON.parse(text+decoder.decode());}catch{return null;}
}
export function makeGateway({verifySite, verifyUser, transact, warn=()=>{}}){
  return async(req)=>{
    if(req.method!=="POST")return fail(405,"Method not allowed.");
    const credential=req.headers.get("authorization")??"";
    if(!credential.startsWith("Bearer ")||credential.length>8192)return fail(401,"Deployment not authorized.");
    let site;
    try { site=await verifySite(credential.slice(7)); } catch { return fail(503,"Marketplace not available."); }
    if(!site || !safeBoundRole(site.role))return fail(401,"Deployment not authorized.");
    const body=await requestBody(req);
    const op=body?.operation, params=body?.params;
    if (!Object.hasOwn(statements,op??"") || !Array.isArray(params) || params.length!==count[op] ||
      !params.every(x=>x===null || Number.isSafeInteger(x) || (typeof x==="string"&&x.length<=9000))) {
      return fail(400,"Unknown or invalid marketplace operation.");
    }
    let actor=null;
    if (body.accessToken!==undefined && body.accessToken!==null) {
      if(typeof body.accessToken!=="string" || body.accessToken.length<1 || body.accessToken.length>8192) return fail(401,"Sign in again.");
      actor=await verifyUser(body.accessToken);
      if(!actor)return fail(401,"Sign in again.");
    }
    if(!actor&&!publicOps.has(op))return fail(401,"Sign in first.");
    if(actor&&op==="issueEnrollment")return fail(400,"Sign out before creating another account.");
    try {
      const rows=await transact(site.role,actor,statements[op],params);
      return Response.json({rows},{headers});
    } catch(e) {
      warn({code:typeof e?.code==="string" ? e.code : "unknown", operation:op});
      return fail(400,"Could not complete that marketplace request.");
    }
  };
}
