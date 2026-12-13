import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { createRemoteJWKSet,decodeJwt,jwtVerify } from "npm:jose@6.1.3";
import postgres from "npm:postgres@3.4.7";
import { audience,deploymentClaims,makeGateway,safeBoundRole,trustedIssuers } from "./gateway.mjs";

const issuerKeys=new Map(trustedIssuers.map(issuer=>[issuer,createRemoteJWKSet(new URL(issuer+"/.well-known/jwks"))]));
const identity=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const pg=postgres(Deno.env.get("SUPABASE_DB_URL")!,{max:2,prepare:false,connect_timeout:7,idle_timeout:10});
Deno.serve(makeGateway({
  async verifySite(token:string) {
    try {
      const issuer=decodeJwt(token).iss??"", keys=issuerKeys.get(issuer);
      if(!keys)return null;
      const {payload}=await jwtVerify(token,keys,{issuer,audience,algorithms:["RS256"],requiredClaims:["iat","nbf","exp","sub"]});
      const site=deploymentClaims(payload);
      if(!site)return null;
      const rows=await pg<{role:string}[]>`select d.role_name::text as role
        from astra_marketplace.deployment_registry d
        join pg_catalog.pg_roles r on r.rolname=d.role_name
        where d.project_id=${site.projectId} and d.project_name=${site.projectName} and d.enabled
          and not r.rolcanlogin and not r.rolsuper and not r.rolbypassrls
          and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication
          and pg_has_role(current_user,d.role_name,'SET')
          and pg_has_role(d.role_name,'astra_market_runtime','USAGE')`;
      return safeBoundRole(rows[0]?.role)?rows[0]:null;
    } catch { return null; }
  },
  async verifyUser(token:string) {
    try {
      const {data,error}=await identity.auth.getUser(token);
      return error ? null : data.user?.id ?? null;
    } catch { return null; }
  },
  async transact(role:string,actor:string|null,statement:string,params:(string|number|null)[]) {
    return pg.begin(async (db) => {
      if (!safeBoundRole(role)) throw new Error("Unexpected marketplace role");
      await db.unsafe('set local role "'+role+'"');
      await db.unsafe("set local statement_timeout='5000ms'");
      await db`select set_config('astra.market_actor',${actor??""},true)`;
      return await db.unsafe(statement,params);
    });
  },
  warn(e:unknown) { console.warn("marketplace_query_failed",JSON.stringify(e)); },
}));
