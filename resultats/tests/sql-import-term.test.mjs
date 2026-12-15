import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from './sql-runtime/package/dist/index.js';
import {readImportTerm,applyImportTerms} from '../../supabase/functions/school-teacher-api/import-term.ts';
import {yearContext} from '../../supabase/functions/_shared/school-years.ts';

const fail=msg=>{throw Error(msg)};
const db=new PGlite();
let current=2026;
const teacherFromToken=(_,token)=>{
  if (!['a','b'].includes(token)) fail('unauthorized');
  return {email:token+'@test.invalid'};
};
const deps={teacherFromToken,yearContext,fail};
// Traduire les filtres PostgREST du serveur en paramètres PostgreSQL pour le banc hors ligne.
function client(){
  return {
    rpc:async name=>{assert.equal(name,'cardinal_year_catalog');return {data:{activeYear:current,enforced:true,years:[2026,2027].map(year=>({year,status:'open'}))}}},
    from(name){
      assert.equal(name,'school_assignment_operations');
      const clauses=[],params=[],sort=[];
      function col(s){return s.replace(/(->>?)(\w+)/g,"$1'$2'")}
      let projection;
      return {
        select(s){projection=col(s.split(':')[1]);return this},
        eq(field,v){clauses.push(col(field)+'=$'+params.push(v));return this},
        in(field,vs){clauses.push(col(field)+' in ('+vs.map(v=>'$'+params.push(v)).join(',')+')');return this},
        is(field,v){assert.equal(v,null);clauses.push(col(field)+' is null');return this},
        order(field,opts){assert.equal(opts.ascending,false);sort.push(field+' desc nulls last');return this},
        async limit(n){assert.equal(n,1);return {data:(await db.query('select '+projection+' as value from school_assignment_operations where '+clauses.join(' and ')+' order by '+sort.join(',')+' limit 1',params)).rows}}
      };
    }
  };
}
async function read(token='a',year=current){
  return (await readImportTerm(client(),token,{schoolYear:year,teacher_email:'b@test.invalid'},deps)).term;
}
const run=(fn,token,id)=>db.query('select '+fn+'($1,$2)',[token+'@test.invalid',id]);
const confirm=(id,token='a')=>run('cardinal_confirm_assignment_operation',token,id);
const batch=id=>run('cardinal_confirm_mozaik_metadata_batch','a',id);
async function preview(term,opts={}){
  const {once=false,source,legacy=false,group='31',token='a',existing=false}=opts;
  const values={title:'Exemple',max_score:10,school_year:current,term};
  const rule=applyImportTerms([{assignment:existing?null:values,source}],current,{term,once},fail);
  const id=crypto.randomUUID(),plan={assignmentId:null,beforeSnapshot:null,newAssignment:values,assignmentPatch:{},groupCode:group,writes:[]};
  await db.query("insert into school_assignment_operations(id,teacher_email,kind,request,plan) values($1,$2,'formative_import',$3,$4)",[id,token+'@test.invalid',legacy?{}:{importTerm:rule},plan]);
  return id;
}
test('préférence des imports dans le journal de confirmation',async t=>{
const migration=async name=>db.exec(await readFile(new URL('../../supabase/migrations/'+name,import.meta.url),'utf8'));
await db.exec(await readFile(new URL('./sql-bootstrap.sql',import.meta.url),'utf8'));
await db.exec(`alter table school_students add name text not null default 'Synthetic pupil',add first_name text,add last_name text,add fiche_hash text not null default 'original-credential',add roster_name_source text,add updated_at timestamptz default now();
create table school_mozaik_groups(group_code text primary key,establishment_id text,group_course_id text,group_matter_id text,subject_code text,updated_at timestamptz default now());
create table school_mozaik_sync_jobs(id uuid primary key default gen_random_uuid(),code_hash text,assignment_id uuid references school_assignments,group_code text,payload jsonb,status text,expires_at timestamptz,teacher_email text,claim_hash text,claimed_at timestamptz,completed_at timestamptz,created_at timestamptz default now(),result jsonb);
create table school_formative_feedbacks(assignment_id uuid references school_assignments,student_email text references school_students,formative_id text,formative_item_id text,question_number text,question_label text,feedback text,feedback_message_id text,updated_at timestamptz default now(),primary key(assignment_id,student_email,formative_item_id));
insert into school_teachers values('a@test.invalid',true),('b@test.invalid',true);insert into school_students(email,group_code,name)values ('pupil@test.invalid','51','Pupil');
insert into school_students(email,group_code,name,first_name,last_name)values('alpha@educ.cscapitale.qc.ca','31','Alpha Original','Alpha','Original'),('departed@educ.cscapitale.qc.ca','31','Departed Original','Departed','Original'),('comments@educ.cscapitale.qc.ca','31','Comments Only','Comments','Only');
insert into school_mozaik_groups values('31','s','s2026-course','s2026-matter','FR',now());`);
await migration('20261008180000_fr_dictee_feedback.sql');await migration('20261009120500_dictee_attempt_history.sql');
for(const name of ['20261026180000_gestion_imports.sql','20261026190000_gestion_split.sql','20261026200000_mozaik_metadata.sql','20261026203552_gestion_split_dictee.sql','20261026210000_mozaik_sync_journal.sql'])await migration(name);
await migration('20261026211837_school_years_and_archives.sql');
  await t.test('premier choix, refus de session, compte distinct, fichier invalide',async()=>{
    assert.equal(await read(),null);await assert.rejects(read('unknown'),/unauthorized/);
    assert.throws(()=>applyImportTerms([{assignment:{},source:'4'}],2026,{term:1,once:false},fail),/invalide/);
    assert.throws(()=>applyImportTerms([{assignment:{}}],2026,{term:null,once:false},fail),/Choisis/);
  });
  await t.test('année courante, ancien choix valide seulement',async()=>{
    await confirm(await preview(1,{legacy:true}));assert.equal(await read(),1);
    assert.equal(await read('b'),null);
  });
  let id;
  await t.test('consultation, annulation et échec de confirmation sans effet',async()=>{
    id=await preview(2);await preview(3);assert.equal(await read(),1);
    await assert.rejects(confirm(id,'b'));assert.equal(await read(),1);
  });
  await t.test('unitaire 2, nouvelle session, groupe et appareil simulés',async()=>{
    await confirm(id);assert.equal(await read(),2);assert.equal(await read('b'),null);
    await confirm(await preview(3,{group:'51'}));assert.equal(await read(),3);
    await confirm(id);assert.equal(await read(),3);
  });
  await t.test('exception personnelle, fichier explicite et réimport',async()=>{
    await confirm(await preview(1,{once:true}));assert.equal(await read(),3);
    await confirm(await preview(2,{source:1}));assert.equal(await read(),3);
    const a=(await db.query('select id,term from school_assignments order by created_at desc limit 1')).rows[0];
    assert.equal(a.term,1);
    const snapshot=(await db.query('select cardinal_assignment_snapshot($1) s',[a.id])).rows[0].s;
    const decision=applyImportTerms([{assignment:null,source:2}],current,{term:2,once:false},fail);
    const pid=crypto.randomUUID();
    await db.query("insert into school_assignment_operations(id,teacher_email,kind,request,plan) values($1,'a@test.invalid','formative_import',$2,$3)",[pid,{importTerm:decision},{assignmentId:a.id,beforeSnapshot:snapshot,assignmentPatch:{},groupCode:'31',writes:[]}]);
    await confirm(pid);assert.equal(await read(),3);
    assert.equal((await db.query('select term from school_assignments where id=$1',[a.id])).rows[0].term,1);
  });
  async function mixed(ids,term){
    const items=ids.map((activity_id,i)=>({groupCode:'31',assignmentId:null,beforeSnapshot:null,assignmentPatch:{},writes:[],newAssignment:{title:'Lot '+i,max_score:10,school_year:current,published:false},mozaikLink:{activity_id,school_year:'2026',group_code:'31',school_id:'s',subject_id:'fr',mozaik_group_id:'x'}}));
    const importTerm=applyImportTerms(items.map((x,i)=>({assignment:x.newAssignment,source:i===0?1:null,only:i===2?3:null})),current,{term,once:false},fail);
    const id=crypto.randomUUID();
    await db.query("insert into school_assignment_operations(id,teacher_email,kind,request,plan) values($1,'a@test.invalid','mozaik_metadata',$2,$3)",[id,{importTerm},{items}]);
    return id;
  }
  await t.test('lot mixte, exception individuelle, échec transactionnel',async()=>{
    const id=await mixed(['x','y','z'],2);await batch(id);await batch(id);
    assert.deepEqual((await db.query("select term from school_assignments where title like 'Lot %' order by title")).rows.map(x=>x.term),[1,2,3]);
    assert.equal(await read(),2);
    await assert.rejects(batch(await mixed(['v','x'],3)));assert.equal(await read(),2);
    assert.equal((await db.query("select count(*) n from school_assignments where title like 'Lot %'")).rows[0].n,3);
  });
  await t.test('une valeur devenue invalide est écartée, aucune recopie annuelle',async()=>{
    await db.exec(`insert into school_assignment_operations(teacher_email,kind,request,plan,status,confirmed_at) values('a@test.invalid','formative_import','{"importTerm":{"year":2026,"remember":true,"term":4}}','{}','confirmed',clock_timestamp())`);
    assert.equal(await read(),2);
    await confirm(await preview(3));assert.equal(await read(),3);
    await db.exec("insert into school_years(start_year,label,status) values(2027,'2027-28','open');update school_year_config set active_year=2027;insert into school_year_groups(school_year,group_code)values(2027,'31')");current=2027;assert.equal(await read(),null);
    await assert.rejects(read('a',2026),/année active/);
    await confirm(await preview(1,{once:true}));assert.equal(await read(),null);
  });
  await db.close();
});
