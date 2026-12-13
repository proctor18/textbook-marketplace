import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { audience, deploymentFor, makeGateway } from '../astra/functions/astra-marketplace/gateway.mjs';
const role="astra_textbook_live", wrongRole="unknown_market";
const owner="proctor18s-projects", id="prj_Aon6x0VaPcpziVpJDVrNkZsAdlj9", project="textbook-marketplace";
const good={iss:"https://oidc.vercel.com/"+owner,aud:audience,owner,owner_id:"team_K3FUgR1u8JQrPhjicCl6CJpg",project,project_id:id,environment:"production",sub:`owner:${owner}:project:${project}:environment:production`};
assert.equal(deploymentFor(good)?.role,role);
for(const [field,value] of Object.entries({iss:"https://issuer.example",aud:"https://wrong.example",project:"crows-nest-shop",project_id:"prj_other",owner:"another",owner_id:"team_other",environment:"preview",sub:"broken"})){
  assert.equal(deploymentFor({...good,[field]:value}),null);
}
const PGlite=(await import(pathToFileURL(process.env.PGLITE_MODULE).href)).PGlite;
const db=new PGlite();
const exec=q=>db.exec(q);
const sql=(q,p)=>db.query(q,p).then(r=>r.rows);
const file=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const market='60000000-0000-0000-0000-000000000001';
const other='60000000-0000-0000-0000-000000000002';
const [seller,buyer,outsider]=[1,2,3].map(i=>'10000000-0000-0000-0000-00000000000'+i);
const thread='40000000-0000-0000-0000-000000000001';
await exec(file('./fixture.sql'));
await exec(file('../astra/001-marketplace-module.sql'));
await exec(`create role ${role} nologin nobypassrls;
create role ${wrongRole} nologin nobypassrls;
grant astra_market_runtime to ${role},${wrongRole} with inherit true,set false;
insert into astra_marketplace.markets values
('${market}','00000000-0000-0000-0000-000000000001','textbook-marketplace','Textbook Marketplace'),
('${other}','00000000-0000-0000-0000-000000000002','other','Other market');
insert into astra_marketplace.market_roles values ('${role}','${market}');`);
await exec(file('../astra/003-import-textbook.sql'));
await exec(file('../astra/004-oidc-gateway.sql'));
assert.deepEqual(await sql("select astra_marketplace.bound_market() as market"),[{market:null}]);
await exec("begin; set local role "+wrongRole);
assert.deepEqual(await sql("select astra_marketplace.bound_market() as market"),[{market:null}]);
assert.deepEqual(await sql("select id from astra_marketplace.listings"),[]);
await exec("rollback");
const api=makeGateway({
  verifySite: token=>token==="signed-test" ? deploymentFor(good) : null,
  verifyUser: token=>({seller,buyer,outsider})[token]??null,
  async transact(role,actor,statement,params){
    await exec("begin; set local role "+role);
    try {
      await sql("select set_config('astra.market_actor',$1,true)",[actor??""]);
      return await sql(statement,params);
    }finally{await exec("rollback");}
  },
});
const call=(operation,params=[],jwt=null,deployment="signed-test",extra={})=>api(new Request("https://example.test/gateway",{
  method:"POST",headers:{authorization:"Bearer "+deployment},
  body:JSON.stringify({operation,params,accessToken:jwt,...extra}),
}));
assert.equal((await call("activeListings",[],null,"wrong-project")).status,401);
assert.equal((await call("select * from auth.users")).status,400);
assert.equal((await call("messages",[thread],null,"signed-test",{actor:buyer})).status,401);
assert.equal((await call("activeListings",[],"invalid-session")).status,401);
const listings=await (await call("activeListings")).json();
assert.equal(listings.rows.length,1);
assert.equal(listings.rows[0].title,"Calculus");
assert.equal(Object.hasOwn(listings.rows[0],"seller_email"),false);
assert.deepEqual(await (await call("messages",[thread],"outsider")).json(),{rows:[]});
assert.equal((await call("sendMessage",[thread,"No access"],"outsider")).status,400);
assert.equal((await (await call("messages",[thread],"buyer")).json()).rows[0].body,"Still available?");
assert.equal((await call("sendMessage",[thread,"Yes, available"],"seller")).status,200);
assert.equal((await (await call("profiles",[],"buyer")).json()).rows[0].display_name,"Seller");
assert.deepEqual(await sql("select astra_marketplace.bound_market() as market"),[{market:null}]);
console.log("PASS OIDC project/issuer/owner/audience/production checks, fixed operations, JWT-derived role, outside denial, app read/write adapter, transaction role reset");
await db.close();
