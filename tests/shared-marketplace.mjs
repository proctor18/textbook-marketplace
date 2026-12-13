import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const pg = new PGlite();
const sql = (query, values) => pg.query(query, values).then(r => r.rows);
const exec = query => pg.exec(query);
const load = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const market = '60000000-0000-0000-0000-000000000001';
const second = '60000000-0000-0000-0000-000000000002';
const [seller,buyer,outsider] = [1,2,3].map(i => '10000000-0000-0000-0000-00000000000'+i);
const thread = '40000000-0000-0000-0000-000000000001';
const owner=(await sql('select session_user'))[0].session_user;
await exec(load('./fixture.sql'));
await exec(`create role authenticated; create role anon;
create schema storage; create table storage.buckets(id text,name text,public bool,file_size_limit int,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, anon; grant select on storage.objects to authenticated,anon; grant insert,delete on storage.objects to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.sub',true),'')::uuid $$;
alter table auth.users add column email text, add column raw_user_meta_data jsonb;
create schema astra_private; create table astra_private.email_grants(email text,provisioned_user_id uuid);
create table astra_private.storefront_signup_approvals(email text,expires_at timestamptz);`);
await exec(load('../astra/001-marketplace-module.sql'));
await exec(load('../astra/002-marketplace-hosted.sql'));
await exec(load('../astra/006-marketplace-details-object.sql'));
await exec(load('../astra/007-unreferenced-market-media-cleanup.sql'));
await exec(`create trigger require_invite before insert on auth.users for each row execute function astra_private.require_email_invitation();
create role textbook_login login nobypassrls;
create role second_login login nobypassrls;
grant astra_market_runtime to textbook_login with inherit true,set false;
grant astra_market_runtime to second_login with inherit true,set false;
insert into astra_marketplace.markets values
('${market}','00000000-0000-0000-0000-000000000001','textbook-marketplace','Textbook Marketplace'),
('${second}','00000000-0000-0000-0000-000000000002','other','Other');
insert into astra_marketplace.market_roles values ('textbook_login','${market}'),('second_login','${second}');
insert into astra_private.email_grants values ('granted@example.invalid',null);
insert into astra_private.storefront_signup_approvals values ('shop@example.invalid',now()+interval '10 minutes');`);
await exec(load('../astra/003-import-textbook.sql'));
async function as(role,actor,f) {
  await exec('set session authorization '+role);
  try {
    await sql("select set_config('astra.market_actor',$1,false),set_config('test.sub',$1,false)",[actor??'']);
    return await f();
  } finally { await exec('set session authorization '+owner); }
}
const path = market+'/'+seller+'/covers/77777777-7777-7777-7777-777777777777.png';
const listingId='80000000-0000-0000-0000-000000000001';
const token=await as('textbook_login',null,async ()=>(await sql("select astra_marketplace.issue_enrollment('enrolled@example.invalid') as token"))[0].token);
const signup = (email,token)=>sql("insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),$1,jsonb_build_object('astra_market_enrollment',$2::text)) returning raw_user_meta_data as data",[email,token]);
await assert.rejects(signup('arbitrary@example.invalid',null),/Astra invitation/);
await assert.rejects(signup('arbitrary@example.invalid',token),/Astra invitation/);
assert.deepEqual(await signup('enrolled@example.invalid',token),[{data:{}}]);
await assert.rejects(signup('enrolled@example.invalid',token),/Astra invitation/);
assert.deepEqual(await signup('granted@example.invalid',null),[{data:{}}]);
assert.deepEqual(await signup('shop@example.invalid',null),[{data:{}}]);
console.log('PASS authorized single-use enrollment, forged/reused token denial, both legacy commerce invite paths');
await as('authenticated',seller,async()=> {
  await assert.rejects(sql('insert into storage.objects values ($1,$2)',['astra-market-media',path]),/row-level security/);
});
await as('textbook_login',seller,async()=> {
  assert.equal((await sql('select astra_marketplace.lease_upload($1) as value',[path]))[0].value,true);
  assert.equal((await sql('select astra_marketplace.lease_upload($1) as value',[path.replace(market,second)]))[0].value,false);
  await sql("insert into astra_marketplace.listings(id,seller_id,title,price_cents,condition,legacy_image_url) values ($1,astra_marketplace.actor(),'Test Book',450,'like_new',$2)",[listingId,'/api/marketplace/image/'+path]);
});
await as('authenticated',seller,async()=> {
  await sql('insert into storage.objects values ($1,$2)',['astra-market-media',path]);
});
await as('anon',null,async()=>assert.equal((await sql('select name from storage.objects')).length,1));
await as('authenticated',seller,async()=>assert.equal((await sql('delete from storage.objects where name=$1 returning name',[path])).length,0));
await as('textbook_login',seller,async()=> {
  await sql("update astra_marketplace.listings set status='sold' where id=$1",[listingId]);
});
await as('anon',null,async()=>assert.equal((await sql('select name from storage.objects')).length,0));
await as('textbook_login',outsider,async()=> {
  assert.equal((await sql('select id from astra_marketplace.messages where conversation_id=$1',[thread])).length,0);
  await assert.rejects(sql("insert into astra_marketplace.messages(conversation_id,sender_id,body) values($1,astra_marketplace.actor(),'forbidden')",[thread]),/row-level security/);
});
await as('textbook_login',buyer,async()=> {
  assert.equal((await sql('select id from astra_marketplace.messages where conversation_id=$1',[thread])).length,1);
  await sql("insert into astra_marketplace.messages(conversation_id,sender_id,body) values($1,astra_marketplace.actor(),'New example message')",[thread]);
});
await as('textbook_login',seller,async()=> {
  assert.equal((await sql('select id from astra_marketplace.messages where conversation_id=$1',[thread])).length,2);
  assert.equal((await sql('delete from astra_marketplace.listings where id=$1 returning id',[listingId])).length,1);
});
await as('authenticated',outsider,async()=>assert.equal((await sql('delete from storage.objects where name=$1 returning name',[path])).length,0));
await as('authenticated',seller,async()=>assert.equal((await sql('delete from storage.objects where name=$1 returning name',[path])).length,1));
await as('second_login',seller,async()=>assert.equal((await sql('select id from astra_marketplace.listings')).length,0));
console.log('PASS storage lease/tenant/owner checks, public active images, sold photo privacy, listing CRUD, buyer/seller-only messages and second-market isolation');
assert.equal((await sql('select count(*)::int n from public.marketplace_items'))[0].n,2);
console.log('PASS untouched legacy listing records');
await pg.close();
