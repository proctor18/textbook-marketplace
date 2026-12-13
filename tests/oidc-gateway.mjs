import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { audience, deploymentClaims, makeGateway, safeBoundRole } from '../astra/functions/astra-marketplace/gateway.mjs';
const role="astra_textbook_live", wrongRole="unknown_market", secondRole="astra_other_market";
const owner="proctor18s-projects", id="prj_Aon6x0VaPcpziVpJDVrNkZsAdlj9", project="textbook-marketplace";
const good={iss:"https://oidc.vercel.com/"+owner,aud:audience,owner,owner_id:"team_K3FUgR1u8JQrPhjicCl6CJpg",project,project_id:id,environment:"production",sub:`owner:${owner}:project:${project}:environment:production`};
assert.deepEqual(deploymentClaims(good),{projectId:id, projectName:project});
assert.equal(safeBoundRole("astra_invalid;select 1"),false);
for(const [field,value] of Object.entries({iss:"https://issuer.example",aud:"https://wrong.example",project:"crows-nest-shop",project_id:"_invalid",owner:"another",owner_id:"team_other",environment:"preview",sub:"broken"})){
  assert.equal(deploymentClaims({...good,[field]:value}),null);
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
await exec("create role anon;create role authenticated;");
await exec(file('../astra/005-marketplace-deployment-registry.sql'));
await exec(`create role ${secondRole} nologin nobypassrls;
grant astra_market_runtime to ${secondRole} with inherit true,set false;
grant ${secondRole} to postgres with inherit false,set true;
insert into astra_marketplace.market_roles values ('${secondRole}','${other}');
insert into astra_marketplace.deployment_registry(project_id,project_name,role_name) values
('prj_SecondMock','second-market','${secondRole}'),('prj_DisabledMock','disabled-market','${secondRole}');
update astra_marketplace.deployment_registry set enabled=false where project_id='prj_DisabledMock';
insert into astra_marketplace.listings(market_id,seller_id,title,price_cents,condition,details) values
('${other}','${seller}','Road bike',40000,'good','{"frame_size":"M"}');`);
assert.deepEqual(await sql("select astra_marketplace.bound_market() as market"),[{market:null}]);
await exec("begin; set local role "+wrongRole);
assert.deepEqual(await sql("select astra_marketplace.bound_market() as market"),[{market:null}]);
assert.deepEqual(await sql("select id from astra_marketplace.listings"),[]);
await exec("rollback");
const api=makeGateway({
  async verifySite(token) {
    const valid={ "signed-test":good,
      second:{...good,project_id:"prj_SecondMock",project:"second-market",sub:`owner:${owner}:project:second-market:environment:production`},
      disabled:{...good,project_id:"prj_DisabledMock",project:"disabled-market",sub:`owner:${owner}:project:disabled-market:environment:production`},
      wrongName:{...good,project:"another-name",sub:`owner:${owner}:project:another-name:environment:production`}};
    const site=valid[token]&&deploymentClaims(valid[token]);
    if (!site) return null;
    return (await sql("select role_name::text as role from astra_marketplace.deployment_registry where project_id=$1 and project_name=$2 and enabled",[site.projectId,site.projectName]))[0]??null;
  },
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
for (const denied of ["wrong-project","wrongName","disabled"]) assert.equal((await call("activeListings",[],null,denied)).status,401);
const otherRows=(await (await call("activeListings",[],null,"second")).json()).rows;
assert.equal(otherRows[0].title,"Road bike");
assert.equal(otherRows[0].details.frame_size,"M");
assert.deepEqual((await (await call("messages",[thread],"buyer","second")).json()).rows,[]);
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
assert.equal((await call("createListing",["Sample book",null,123,"good",null,null,JSON.stringify({isbn:"123"}),"Seller"],"seller")).status,200);
assert.equal((await (await call("profiles",[],"buyer")).json()).rows[0].display_name,"Seller");
assert.deepEqual(await sql("select astra_marketplace.bound_market() as market"),[{market:null}]);
console.log("PASS OIDC project/issuer/owner/audience/production checks, fixed operations, JWT-derived role, outside denial, app read/write adapter, transaction role reset");
await db.close();
