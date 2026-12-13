import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import app from '../src/app.js'
import { pool } from '../src/config/database.js'

const suffix=randomUUID()
const emails=[`acadly-academic-${suffix}-a@example.test`,`acadly-academic-${suffix}-b@example.test`]
const password='Acadly-Academic-Test-2026!'
const users=[]
let server,baseUrl

async function call(path,options={}){
 const headers=new Headers()
 if(options.cookie)headers.set('Cookie',options.cookie)
 if(options.csrf)headers.set('X-CSRF-Token',options.csrf)
 let body
 if(options.body!==undefined){headers.set('Content-Type','application/json');body=JSON.stringify(options.body)}
 const response=await fetch(`${baseUrl}${path}`,{method:options.method||'GET',headers,body})
 const result=response.status===204?null:await response.json()
 return {response,data:result}
}
async function register(email,name){
 const {response,data}=await call('/auth/register',{method:'POST',body:{name,email,password}})
 assert.equal(response.status,201)
 users.push(data.user.id)
 return {user:data.user,cookie:response.headers.get('set-cookie').split(';',1)[0],csrf:data.csrfToken}
}
const iso=(date)=>date.toISOString()

before(async()=>{
 server=app.listen(0,'127.0.0.1')
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)})
 baseUrl=`http://127.0.0.1:${server.address().port}/api/v1`
})
after(async()=>{
 if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 if(users.length){
  for(const table of ['study_goals','notification_settings','notifications','study_sessions','activities','study_plans','disciplines','auth_sessions'])await pool.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`,[users])
  await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users])
 }
 await pool.end()
})

test('calendar, goals, reports and rule-based insights use only the current user data',async()=>{
 assert.equal((await call('/dashboard')).response.status,401)
 const alice=await register(emails[0],'Academic Alice')
 const bob=await register(emails[1],'Academic Bob')
 assert.equal((await call('/calendar?from=2026-02-31&to=2026-03-01',{cookie:bob.cookie})).response.status,400)
 assert.equal((await call('/calendar?from=2026-04-30&to=2026-05-01&timezone=Not_A_Time_Zone',{cookie:bob.cookie})).response.status,400)
 const monthEdge=await call('/activities',{method:'POST',cookie:bob.cookie,csrf:bob.csrf,body:{title:'Month boundary',activity_type:'task',priority:'medium',due_at:'2026-05-01T02:30:00.000Z'}})
 assert.equal(monthEdge.response.status,201)
 const monthSession=await call('/study-sessions',{method:'POST',cookie:bob.cookie,csrf:bob.csrf,body:{planned_start_at:'2026-05-01T02:30:00.000Z',planned_end_at:'2026-05-01T03:00:00.000Z'}})
 assert.equal(monthSession.response.status,201)
 const weekEdge=await call('/activities',{method:'POST',cookie:bob.cookie,csrf:bob.csrf,body:{title:'Week boundary',activity_type:'task',priority:'medium',due_at:'2026-05-04T02:30:00.000Z'}})
 assert.equal(weekEdge.response.status,201)
 const weekSession=await call('/study-sessions',{method:'POST',cookie:bob.cookie,csrf:bob.csrf,body:{planned_start_at:'2026-05-04T02:30:00.000Z',planned_end_at:'2026-05-04T03:00:00.000Z'}})
 assert.equal(weekSession.response.status,201)
 const monthCalendar=await call('/calendar?from=2026-04-30&to=2026-05-01&timezone=America%2FSao_Paulo',{cookie:bob.cookie})
 assert.equal(monthCalendar.response.status,200)
 assert.equal(monthCalendar.data.data.find(item=>item.id===monthEdge.data.data.id).calendar_date,'2026-04-30')
 assert.equal(monthCalendar.data.data.find(item=>item.id===monthSession.data.data.id).calendar_date,'2026-04-30')
 const dayAfterMonth=await call('/calendar?from=2026-05-01&to=2026-05-02&timezone=America%2FSao_Paulo',{cookie:bob.cookie})
 assert.equal(dayAfterMonth.data.data.some(item=>item.id===monthEdge.data.data.id),false)
 const weekCalendar=await call('/calendar?from=2026-04-27&to=2026-05-04&timezone=America%2FSao_Paulo',{cookie:bob.cookie})
 assert.equal(weekCalendar.data.data.some(item=>item.id===weekEdge.data.data.id),true)
 assert.equal(weekCalendar.data.data.some(item=>item.id===monthSession.data.data.id),true)
 assert.equal(weekCalendar.data.data.some(item=>item.id===weekSession.data.data.id),true)
 assert.equal(weekCalendar.data.data.find(item=>item.id===weekSession.data.data.id).calendar_date,'2026-05-03')
 const nextWeek=await call('/calendar?from=2026-05-04&to=2026-05-11&timezone=America%2FSao_Paulo',{cookie:bob.cookie})
 assert.equal(nextWeek.data.data.some(item=>item.id===weekEdge.data.data.id),false)
 assert.equal(nextWeek.data.data.some(item=>item.id===weekSession.data.data.id),false)
 const disciplineResult=await call('/disciplines',{method:'POST',cookie:alice.cookie,csrf:alice.csrf,body:{name:'Mathematics'}})
 assert.equal(disciplineResult.response.status,201)
 const discipline=disciplineResult.data.data
 const past=new Date(Date.now()-86400000)
 const activity=await call('/activities',{method:'POST',cookie:alice.cookie,csrf:alice.csrf,body:{title:'Overdue exam',activity_type:'exam',priority:'high',discipline_id:discipline.id,due_at:iso(past)}})
 assert.equal(activity.response.status,201)
 const activeStart=new Date(Date.now()-20*60000)
 const session=await call('/study-sessions',{method:'POST',cookie:alice.cookie,csrf:alice.csrf,body:{discipline_id:discipline.id,actual_start_at:iso(activeStart)}})
 assert.equal(session.response.status,201)
 assert.equal((await call('/study-sessions',{method:'POST',cookie:alice.cookie,csrf:alice.csrf,body:{actual_start_at:iso(new Date())}})).response.status,409)
 const end=new Date(Date.now()-10*60000)
 assert.equal((await call(`/study-sessions/${session.data.data.id}`,{method:'PATCH',cookie:alice.cookie,csrf:alice.csrf,body:{actual_end_at:iso(end)}})).response.status,200)
 const goal=await call('/goals/weekly',{method:'PUT',cookie:alice.cookie,csrf:alice.csrf,body:{target_minutes:180}})
 assert.equal(goal.response.status,200)
 assert.equal(goal.data.data.period,'weekly')
 assert.equal((await call('/goals/weekly',{method:'PUT',cookie:alice.cookie,csrf:alice.csrf,body:{target_minutes:999999}})).response.status,400)

 const dashboard=await call('/dashboard',{cookie:alice.cookie})
 assert.equal(dashboard.response.status,200)
 assert.equal(dashboard.data.data.overdue_activities,1)
 assert.equal(dashboard.data.data.active_session,null)
 const insights=await call('/insights',{cookie:alice.cookie})
 assert.equal(insights.data.data.overdue.length,1)
 assert.ok(insights.data.data.suggestions.some(item=>item.key==='overdue'))
 const report=await call('/reports?period=week&timezone=America%2FSao_Paulo',{cookie:alice.cookie})
 assert.equal(report.data.data.daily.length,7)
 assert.ok(report.data.data.daily.reduce((sum,item)=>sum+item.minutes,0)>=9)
 const from=new Date(Date.now()-3*86400000).toISOString().slice(0,10)
 const to=new Date(Date.now()+3*86400000).toISOString().slice(0,10)
 const calendar=await call(`/calendar?from=${from}&to=${to}`,{cookie:alice.cookie})
 assert.equal(calendar.response.status,200)
 assert.ok(calendar.data.data.some(item=>item.id===activity.data.data.id))

 assert.deepEqual((await call('/goals',{cookie:bob.cookie})).data.data,[])
 assert.equal((await call('/dashboard',{cookie:bob.cookie})).data.data.overdue_activities,2)
 const bobOverdue=(await call('/insights',{cookie:bob.cookie})).data.data.overdue
 assert.equal(bobOverdue.length,2)
 assert.equal(bobOverdue.some(item=>item.id===activity.data.data.id),false)
 assert.equal((await call('/goals/monthly',{method:'PUT',cookie:bob.cookie,csrf:'invalid',body:{target_minutes:120}})).response.status,403)
})
