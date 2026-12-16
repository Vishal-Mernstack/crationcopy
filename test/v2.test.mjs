import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../store.mjs';
function fixture(t){let s=openStore(':memory:');t.after(()=>s.db.close());const admin=s.createUser({name:'Admin',email:'admin@example.test',password:'test-password-123',role:'admin'}),a=s.createUser({name:'Vishal',email:'v@example.test',password:'test-password-123',capacity:2}),b=s.createUser({name:'Rahul',email:'r@example.test',password:'test-password-123',capacity:2});return {s,admin,a,b};}
function add(s,admin,n=1){s.importRows(admin,Array.from({length:n},(_,i)=>({name:'Lead '+i,phone:'90000000'+String(i).padStart(2,'0'),email:'lead'+i+'@example.test',course:'PM',source:'Website'})));return s.list(admin,{limit:200}).items.map(l=>l.id).sort((a,b)=>a-b);}
function call(s,a,id,data={}){return s.work(a,id,{version:s.detail(a,id).lead.version,outcome:'Connected',status:'Interested',temperature:'Hot',note:'Discussed course',requestId:randomUUID(),...data});}
test('preview has no writes; confirm deduplicates in transaction',t=>{const{s,admin}=fixture(t);const rows=[{name:'A',phone:'9000000000'},{name:'B',phone:'+919000000000'},{name:'X',phone:'bad'}];let p=s.preview(admin,rows);assert.deepEqual([p.inserted,p.duplicates,p.invalid],[1,1,1]);assert.equal(s.list(admin).total,0);s.importRows(admin,rows);assert.equal(s.preview(admin,rows).inserted,0);});
test('attempts, required reasons, retry review, idempotency and reassignment',t=>{const{s,admin,a,b}=fixture(t),[id]=add(s,admin);s.assign(admin,[id],a.id,'');assert.throws(()=>call(s,a,id,{temperature:''}),/temperature/);const req={version:s.detail(a,id).lead.version,outcome:'Did not pick up',status:'Call Back',note:'No answer',followUp:'2026-12-17T11:00',requestId:'first'};s.work(a,id,req);s.work(a,id,req);call(s,a,id,{status:'Contacting',outcome:'Switched off'});let l=call(s,a,id,{status:'Contacting',outcome:'No incoming'});assert.equal(l.current_attempts,3);assert.equal(l.review,1);assert.equal(s.list(admin,{attempts:2,attemptsOp:'gt'}).total,1);s.assign(admin,[id],b.id,'Review');l=s.detail(b,id).lead;assert.deepEqual([l.status,l.current_attempts,l.lifetime_attempts,l.follow_up],['Untouched',0,3,null]);assert.throws(()=>s.work(a,id,req),/not found/);assert.equal(s.detail(b,id).history.length,1);});
test('IST callbacks and distinct status/outcome validation',t=>{const{s,admin,a}=fixture(t),[id]=add(s,admin);s.assign(admin,[id],a.id,'');assert.throws(()=>call(s,a,id,{status:'Not Interested',reason:''}),/loss reason/);assert.throws(()=>call(s,a,id,{status:'Enrolled',enrollmentRef:'',enrollmentDate:'2026-12-16'}),/Enrollment reference/);const l=call(s,a,id,{status:'Call Back',outcome:'Did not pick up',followUp:'2026-12-17T11:00'});assert.equal(l.follow_up,'2026-12-17T05:30:00.000Z');assert.equal(s.list(a,{callbackStart:'2026-12-17',callbackEnd:'2026-12-17'}).total,1);});
test('round robin respects capacity, unavailable agents and no eligible fallback',t=>{const{s,admin,a,b}=fixture(t),ids=add(s,admin,5);s.routing(admin,{team:'Admissions',enabled:true});const r=s.autoAssign(admin,ids);assert.deepEqual(r,{assigned:4,skipped:1});assert.equal(s.list(a).total,2);assert.equal(s.list(b).total,2);assert.equal(s.list(admin,{owner:'unassigned'}).total,1);assert.equal(s.autoAssign(admin,ids).assigned,0);});
test('deactivation revokes existing session and exposes handoff queue',t=>{const{s,admin,a}=fixture(t),[id]=add(s,admin);s.assign(admin,[id],a.id,'');const token=s.login(a.email,'test-password-123').token;s.updateUser(admin,a.id,{active:false});assert.equal(s.session(token),null);assert.equal(s.list(admin,{handoff:1}).total,1);assert.throws(()=>s.assign(admin,[id],a.id,'Retry'),/active available/);});
test('archive is admin-only, restore keeps historical calls and opt-out',t=>{const{s,admin,a}=fixture(t),[id]=add(s,admin);s.assign(admin,[id],a.id,'');call(s,a,id);let l=s.detail(a,id).lead;assert.throws(()=>s.archive(a,id,{version:l.version,reason:'x'}),/Administrator/);s.edit(a,id,{version:l.version,consent:'opt-out',evidence:'Requested do not contact'});l=s.detail(admin,id).lead;s.archive(admin,id,{version:l.version,reason:'Archive requested'});assert.equal(s.list(admin).total,0);assert.equal(s.list(admin,{archive:1}).total,1);assert.throws(()=>s.detail(a,id),/not found/);l=s.detail(admin,id).lead;s.archive(admin,id,{version:l.version,reason:'Review',true:1},true);l=s.detail(admin,id).lead;assert.equal(l.consent,'opt-out');assert.equal(l.lifetime_attempts,1);assert.throws(()=>call(s,a,id),/opted out/);});
test('inbound repeat idempotency preserves ownership and honors opt-out',t=>{const{s,admin,a}=fixture(t);s.routing(admin,{team:'Admissions',enabled:true});const data={name:'Inbound',phone:'9000000000',course:'PM',source:'Website',externalId:'event-1',consent:'opt-in',evidence:'Form checkbox'};let r=s.inbound(admin,data);assert.equal(s.detail(admin,r.leadId).lead.owner_id,a.id);assert.equal(s.inbound(admin,data).duplicate,true);assert.equal(s.inbound(admin,{...data,externalId:'event-2',consent:'opt-out',evidence:'request'}).repeat,true);assert.equal(s.list(admin,{repeat:1}).total,1);assert.equal(s.detail(admin,r.leadId).lead.consent,'opt-out');assert.equal(s.list(admin).total,1);});
test('campaign approval excludes unknown consent, rechecks queued opt-out and cap',t=>{const{s,admin,a}=fixture(t),[id,other]=add(s,admin,2);let l=s.detail(admin,id).lead;s.edit(admin,id,{version:l.version,consent:'opt-in',evidence:'Website checkbox'});const cfg={name:'Welcome',channel:'email',template:'Hello {{name}}',kind:'Campaign',scheduledAt:new Date(Date.now()-1000).toISOString(),maxRecipients:1,segment:{course:'PM'}};assert.equal(s.campaignPreview(admin,cfg).eligible,1);let c=s.createCampaign(admin,cfg);assert.throws(()=>s.approveCampaign(a,c.id),/Administrator/);assert.equal(s.approveCampaign(admin,c.id).queued,1);l=s.detail(admin,id).lead;s.edit(admin,id,{version:l.version,consent:'opt-out',evidence:'unsubscribe'});assert.equal(s.claimOutbox(),null);assert.equal(s.campaigns(admin)[0].suppressed,1);assert.equal(s.detail(admin,other).lead.consent,'unknown');});
test('provider result and 30-day explicit attribution',t=>{const{s,admin,a}=fixture(t),[id]=add(s,admin);let l=s.detail(admin,id).lead;s.edit(admin,id,{version:l.version,consent:'opt-in',evidence:'Form'});s.assign(admin,[id],a.id,'');let c=s.createCampaign(admin,{name:'PM',channel:'email',template:'Hello',scheduledAt:new Date(Date.now()-1000).toISOString(),maxRecipients:1});s.approveCampaign(admin,c.id);const job=s.claimOutbox();assert.ok(job);s.finishOutbox(job.id,{status:'Delivered',ref:'provider-id'});assert.equal(s.campaigns(admin)[0].delivered,1);call(s,a,id,{campaignId:c.id});assert.equal(s.campaigns(admin)[0].interested,1);assert.throws(()=>call(s,a,id,{campaignId:999}),/confirmed send/);});
test('notifications are scoped and read state persists',t=>{const{s,admin,a,b}=fixture(t),[id]=add(s,admin);s.assign(admin,[id],a.id,'');assert.equal(s.notifications(a).filter(n=>n.kind==='assignment').length,1);assert.equal(s.notifications(b).length,0);s.readNotifications(a);assert.ok(s.notifications(a)[0].read_at);});
test('migration preserves historical work events without fabricating verified calls',t=>{const dir=mkdtempSync(join(tmpdir(),'leadflow-v2-')),path=join(dir,'old.sqlite');t.after(()=>rmSync(dir,{recursive:true,force:true}));let old=new DatabaseSync(path);old.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE,password TEXT NOT NULL,role TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE leads(id INTEGER PRIMARY KEY,name TEXT NOT NULL,phone TEXT UNIQUE,email TEXT NOT NULL DEFAULT '',course TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT '',owner_id INTEGER,status TEXT NOT NULL DEFAULT 'Untouched',assignment_id INTEGER,assigned_at TEXT,updated_at TEXT NOT NULL,created_at TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0,follow_up TEXT);
 CREATE TABLE assignments(id INTEGER PRIMARY KEY,lead_id INTEGER,owner_id INTEGER,by_id INTEGER,start_at TEXT,end_at TEXT,final_status TEXT,reason TEXT);
 CREATE TABLE events(id INTEGER PRIMARY KEY,lead_id INTEGER,assignment_id INTEGER,actor_id INTEGER,kind TEXT,previous_status TEXT,new_status TEXT,from_owner INTEGER,to_owner INTEGER,note TEXT,follow_up TEXT,at TEXT);
 INSERT INTO users VALUES(1,'Admin','admin@example.test','unused','admin','2026-12-01T00:00:00Z'),(2,'Agent','agent@example.test','unused','agent','2026-12-01T00:00:00Z');
 INSERT INTO leads(id,name,phone,owner_id,status,assignment_id,updated_at,created_at,follow_up) VALUES(1,'Old','+919000000001',2,'Converted',1,'2026-12-01T00:00:00Z','2026-12-01T00:00:00Z','2026-12-03');
 INSERT INTO assignments VALUES(1,1,2,1,'2026-12-01T00:00:00Z',NULL,NULL,'');
 INSERT INTO events VALUES(1,1,1,2,'worked','Interested','Converted',2,2,'Legacy conversion','2026-12-03','2026-12-01T00:00:00Z');`);old.close();const s=openStore(path);const admin={id:1,role:'admin'},d=s.detail(admin,1);assert.equal(d.lead.status,'Converted');assert.equal(d.lead.lifetime_attempts,0);assert.equal(d.lead.follow_up,'2026-12-03');assert.equal(d.history[0].note,'Legacy conversion');assert.equal(s.report(admin,'2026-12-01','2026-12-01')[0].legacy_updates,1);assert.equal(s.report(admin,'2026-12-01','2026-12-01')[0].attempts,0);s.db.close();});
test('scheduled second touch stops on an attributed inbound reply',t=>{const{s,admin,a}=fixture(t),[id]=add(s,admin);let l=s.detail(admin,id).lead;s.edit(admin,id,{version:l.version,consent:'opt-in',evidence:'Form'});s.assign(admin,[id],a.id,'');let c=s.createCampaign(admin,{name:'Follow-up',channel:'email',template:'Hello',followupTemplate:'Any questions?',followupHours:24,scheduledAt:new Date(Date.now()-1000).toISOString(),maxRecipients:1});s.approveCampaign(admin,c.id);const job=s.claimOutbox();s.finishOutbox(job.id,{status:'Sent',ref:'first-message'});assert.equal(s.get("SELECT count(*) n FROM outbox WHERE campaign_id=? AND step=2 AND status='Queued'",c.id).n,1);l=s.detail(a,id).lead;s.communicate(a,id,{version:l.version,channel:'email',direction:'inbound',note:'Replied',campaignId:c.id});s.run("UPDATE outbox SET next_at=? WHERE step=2",new Date(Date.now()-1000).toISOString());assert.equal(s.claimOutbox(),null);assert.equal(s.get('SELECT status FROM outbox WHERE step=2').status,'Suppressed');assert.equal(s.campaigns(admin)[0].replies,1);});

test('team portfolio counts current ownership while last activity retains original employee attribution',t=>{
 const{s,admin,a,b}=fixture(t),[first,second,third]=add(s,admin,3);
 s.assign(admin,[first,second,third],a.id,'');
 let snapshot=s.teamPerformance(admin).find(u=>u.id===a.id);
 assert.equal(snapshot.assigned_now,3);assert.equal(snapshot.interested_now,0);assert.equal(snapshot.last_activity,null);
 call(s,a,first,{temperature:'Hot',note:'First conversation'});
 call(s,a,first,{temperature:'Hot',note:'Second conversation; still interested'});
 call(s,a,second,{temperature:'Cold',note:'Cold prospect'});
 call(s,a,third,{status:'Call Back',outcome:'Did not pick up',followUp:'2026-12-17T11:00',note:'Retry tomorrow'});
 snapshot=s.teamPerformance(admin).find(u=>u.id===a.id);
 assert.deepEqual([snapshot.interested_now,snapshot.hot_now,snapshot.cold_now,snapshot.callback_now],[2,1,1,1]);
 assert.equal(snapshot.last_activity.lead_id,third);assert.equal(snapshot.last_activity.new_status,'Call Back');
 assert.equal(snapshot.last_activity.outcome,'Did not pick up');assert.equal(snapshot.last_activity.note,'Retry tomorrow');
 const lastId=snapshot.last_activity.id;
 s.assign(admin,[first,third],b.id,'Manager redistribution');
 const after=s.teamPerformance(admin),old=after.find(u=>u.id===a.id),next=after.find(u=>u.id===b.id);
 assert.deepEqual([old.assigned_now,old.interested_now,next.assigned_now,next.interested_now,next.untouched_now],[1,1,2,0,2]);
 assert.equal(old.last_activity.id,lastId);assert.equal(next.last_activity,null);
 const archived=s.detail(admin,second).lead;s.archive(admin,second,{version:archived.version,reason:'Archived after review'});
 assert.deepEqual([s.teamPerformance(admin,a.id)[0].assigned_now,s.teamPerformance(admin,a.id)[0].interested_now],[0,0]);
 const detail=s.employeeActivity(admin,a.id,{limit:2});
 assert.deepEqual([detail.period.worked,detail.period.calls,detail.period.interested,detail.total],[3,4,2,4]);
 assert.equal(detail.activity[0].lead_id,third);assert.equal(detail.activity.length,2);
 assert.equal(s.employeeActivity(admin,a.id,{limit:2,page:2}).activity.length,2);
 assert.equal(s.list(admin,{owner:b.id,status:'Interested'}).total,0);
});

test('employee activity date ranges are IST, pagination is bounded and employee details are admin-only',t=>{
 const{s,admin,a,b}=fixture(t),[id]=add(s,admin);s.assign(admin,[id],a.id,'');
 const insert=(at,kind,note)=>s.run('INSERT INTO events(lead_id,actor_id,kind,new_status,outcome,note,at) VALUES(?,?,?,?,?,?,?)',id,a.id,kind,'Interested','Connected',note,at);
 insert('2026-12-15T18:29:59.999Z','call','Outside IST date');
 insert('2026-12-15T18:30:00.000Z','call','Start of IST date');
 insert('2026-12-16T18:29:59.999Z','communication','Last action within day');
 insert('2026-12-16T18:29:59.999Z','worked','Same timestamp, higher ID');
 insert('2026-12-16T18:30:00.000Z','campaign communication','Automated; excluded');
 let d=s.employeeActivity(admin,a.id,{start:'2026-12-16',end:'2026-12-16'});
 assert.equal(d.total,3);assert.equal(d.period.calls,1);assert.equal(d.period.legacy_updates,1);
 assert.equal(d.activity[0].note,'Same timestamp, higher ID');assert.equal(d.member.last_activity.note,'Same timestamp, higher ID');
 assert.equal(s.employeeActivity(admin,a.id,{start:'2026-12-01',end:'2026-12-01'}).total,0);
 assert.equal(s.employeeActivity(admin,b.id).member.last_activity,null);
 assert.throws(()=>s.teamPerformance(a),/Administrator/);
 assert.throws(()=>s.employeeActivity(a,b.id),/Administrator/);
 assert.throws(()=>s.employeeActivity(admin,9999),/Employee not found/);
 assert.throws(()=>s.employeeActivity(admin,a.id,{limit:101}),/Invalid activity pagination/);
 assert.throws(()=>s.employeeActivity(admin,a.id,{start:'2026-12-17',end:'2026-12-16'}),/valid date range/);
 assert.ok(!('password' in d.member));
});
