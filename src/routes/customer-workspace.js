// Customer workspace endpoints deliberately never accept an owner id in a
// request body. All access is scoped to the authenticated individual account.
import { randomUUID } from 'node:crypto';
import '../../assets/store/solution-engine.js';
import '../../assets/store/solution-network.js';
import '../../assets/store/solution-advanced-network.js';

const planner = globalThis.SriRangaPlanner;
const MAX_PROJECT = 1048576, MAX_ACCOUNT_BYTES = 20 * MAX_PROJECT;
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const kinds = ['saved','comparison','plan_note','logo'];
export const defaults = { saved: [], comparison: [], plan_note: null, logo: null };
export function validateWorkspace(kind,value) {
  if (!kinds.includes(kind)) return false;
  if (kind === 'saved' || kind === 'comparison') return Array.isArray(value) && value.length <= (kind === 'saved' ? 500 : 4) && new Set(value).size === value.length && value.every(x => typeof x === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(x));
  if (kind === 'plan_note') return value === null || (typeof value === 'string' && value.length <= 2000);
  if (value === null) return true;
  if (typeof value !== 'string' || value.length > 350000 || !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  const encoded=value.split(',')[1],raw=Buffer.from(encoded,'base64');
  if(raw.toString('base64')!==encoded)return false;
  const small=(w,h)=>w>0&&w<=256&&h>0&&h<=256;
  if(value.startsWith('data:image/png;'))return raw.length>=33&&raw.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&raw.readUInt32BE(8)===13&&raw.subarray(12,16).toString()==='IHDR'&&small(raw.readUInt32BE(16),raw.readUInt32BE(20));
  // JPEG must contain a bounded frame before its scan. Never accept an SVG or a remote image URL.
  if(raw.length<11||raw[0]!==255||raw[1]!==216||raw.at(-2)!==255||raw.at(-1)!==217)return false;
  for(let i=2;i+4<=raw.length;){
    if(raw[i++]!==255)return false;
    while(raw[i]===255)i++;
    const marker=raw[i++];if(marker===218||marker===217||i+2>raw.length)return false;
    const len=raw.readUInt16BE(i);if(len<2||i+len>raw.length)return false;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker))return len>=8&&small(raw.readUInt16BE(i+5),raw.readUInt16BE(i+3));
    i+=len;
  }
  return false;
}
export function validateProject(payload,mode) {
  if(typeof payload!=='string'||Buffer.byteLength(payload)>MAX_PROJECT)return null;
  try {
    const p=JSON.parse(payload);
    if(!plain(p)||Object.keys(p).some(k=>!['version','mode','requirements','diagrams','notes'].includes(k))||p.version!==1||p.mode!==mode||!plain(p.requirements)||!plain(p.diagrams))return null;
    // Bound structure before running the trusted planner's format validator.
    let count=0;
    function walk(v,depth){
      if(++count>300000||depth>40)throw Error('project_limit');
      if(v&&typeof v==='object')for(const k of Object.keys(v)){if(['__proto__','prototype','constructor'].includes(k))throw Error('invalid_key');walk(v[k],depth+1);}
    }
    walk(p,0);
    const {plan,drawings,notes}=planner.importProject(p);
    const clean={version:1,mode,requirements:plan.r,diagrams:drawings,notes};
    return Buffer.byteLength(JSON.stringify(clean))<=MAX_PROJECT?clean:null;
  }catch{return null;}
}
export function mountCustomerWorkspace(app,{auth,fail,parse,ah,z,V,pool,tx,audit}) {
  const own=(req,res,next)=>req.user.role==='customer' ? (!req.get('x-workspace-account')||req.get('x-workspace-account')===req.user.id?next():fail(res,409,'account_changed')) : fail(res,403,'forbidden');
  const id=z.string().uuid();
  const root=V+'/me/workspace',projects=V+'/me/planner-projects';
  const lock=(c,user)=>c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user]);
  app.get(root,auth,own,ah(async(req,res)=>{
    const rows=(await pool.query('SELECT kind,value,revision FROM customer_workspace WHERE user_id=$1',[req.user.id])).rows;
    res.json(Object.fromEntries(kinds.map(k=>[k,rows.find(r=>r.kind===k)||{kind:k,value:defaults[k],revision:0}])));
  }));
  app.put(root+'/:kind',auth,own,ah(async(req,res)=>{
    const kind=req.params.kind,b=parse(z.object({value:z.unknown(),revision:z.number().int().min(0)}).strict(),req.body,res);
    if(!b)return;if(!validateWorkspace(kind,b.value))return fail(res,400,'invalid_workspace_value');
    const r=await tx(async c=>{
      await lock(c,req.user.id);
      const old=(await c.query('SELECT revision FROM customer_workspace WHERE user_id=$1 AND kind=$2',[req.user.id,kind])).rows[0];
      if((old?.revision||0)!==b.revision)return null;
      const result=(await c.query('INSERT INTO customer_workspace(user_id,kind,value,revision) VALUES($1,$2,$3::jsonb,1) ON CONFLICT(user_id,kind) DO UPDATE SET value=EXCLUDED.value,revision=customer_workspace.revision+1,updated_at=now() RETURNING value,revision',[req.user.id,kind,JSON.stringify(b.value)])).rows[0];
      // No private contents are sent to the audit log.
      await audit(c,req.user.id,'workspace.save','user',req.user.id,{kind});return result;
    });
    r?res.json(r):fail(res,409,'workspace_conflict');
  }));
  app.get(projects,auth,own,ah(async(req,res)=>{
    const rows=(await pool.query('SELECT p.id,p.name,p.mode,p.updated_at,p.next_version,r.id AS revision_id,r.number,r.parent,r.saved_at,r.note,r.bytes FROM customer_planner_projects p JOIN customer_planner_revisions r ON r.project_id=p.id WHERE p.user_id=$1 ORDER BY p.updated_at DESC,p.id,r.number',[req.user.id])).rows;
    const map=new Map();
    for(const r of rows){
      if(!map.has(r.id))map.set(r.id,{id:r.id,name:r.name,mode:r.mode,updated:new Date(r.updated_at).getTime(),next:r.next_version,versions:[]});
      map.get(r.id).versions.push({id:r.revision_id,number:r.number,parent:r.parent,saved:new Date(r.saved_at).getTime(),note:r.note,bytes:r.bytes});
    }
    res.json({projects:[...map.values()]});
  }));
  app.post(projects,auth,own,ah(async(req,res)=>{
    const b=parse(z.object({name:z.string().trim().min(1).max(120),note:z.string().trim().max(160),mode:z.enum(Object.keys(planner.modes)),payload:z.string().max(MAX_PROJECT),project_id:id.optional(),parent_id:id.optional()}).strict().refine(x=>!!x.project_id===!!x.parent_id),req.body,res);
    if(!b)return;
    const p=validateProject(b.payload,b.mode);
    if(!p||p.requirements.project!==b.name)return fail(res,400,'invalid_project');
    const payload=JSON.stringify(p),bytes=Buffer.byteLength(payload),result=await tx(async c=>{
      await lock(c,req.user.id);
      const used=Number((await c.query('SELECT COALESCE(sum(r.bytes),0) AS bytes FROM customer_planner_revisions r JOIN customer_planner_projects p ON p.id=r.project_id WHERE p.user_id=$1',[req.user.id])).rows[0].bytes);
      if(used+bytes>MAX_ACCOUNT_BYTES)return {error:'project_storage_limit',status:409};
      let project,parent=null;
      if(b.project_id){
        project=(await c.query('SELECT id,mode,next_version FROM customer_planner_projects WHERE id=$1 AND user_id=$2 FOR UPDATE',[b.project_id,req.user.id])).rows[0];
        if(!project||project.mode!==b.mode)return {error:'not_found',status:404};
        const v=(await c.query('SELECT number FROM customer_planner_revisions WHERE project_id=$1 AND id=$2',[project.id,b.parent_id])).rows[0];
        if(!v)return {error:'not_found',status:404};parent=v.number;
        if(Number((await c.query('SELECT count(*) AS n FROM customer_planner_revisions WHERE project_id=$1',[project.id])).rows[0].n)>=30)return {error:'project_version_limit',status:409};
      }else{
        if(Number((await c.query('SELECT count(*) AS n FROM customer_planner_projects WHERE user_id=$1',[req.user.id])).rows[0].n)>=20)return {error:'project_limit',status:409};
        project={id:randomUUID(),mode:b.mode,next_version:1};await c.query('INSERT INTO customer_planner_projects(id,user_id,name,mode) VALUES($1,$2,$3,$4)',[project.id,req.user.id,b.name,b.mode]);
      }
      const revisionId=randomUUID(),number=project.next_version;
      await c.query('INSERT INTO customer_planner_revisions(id,project_id,number,parent,note,bytes,payload) VALUES($1,$2,$3,$4,$5,$6,$7)',[revisionId,project.id,number,parent,b.note,bytes,payload]);
      await c.query('UPDATE customer_planner_projects SET name=$1,next_version=next_version+1,updated_at=now() WHERE id=$2 AND user_id=$3',[b.name,project.id,req.user.id]);
      await audit(c,req.user.id,'planner.version.save','planner_project',project.id,{version:number});
      return {ref:{projectId:project.id,revisionId,number,name:b.name,parent,account:true}};
    });
    result.error?fail(res,result.status,result.error):res.status(201).json(result.ref);
  }));
  app.get(projects+'/:pid/:rid',auth,own,ah(async(req,res)=>{
    if(!id.safeParse(req.params.pid).success||!id.safeParse(req.params.rid).success)return fail(res,404,'not_found');
    const r=(await pool.query('SELECT p.id AS project_id,p.name,r.id,r.number,r.parent,r.payload FROM customer_planner_revisions r JOIN customer_planner_projects p ON p.id=r.project_id WHERE p.id=$1 AND r.id=$2 AND p.user_id=$3',[req.params.pid,req.params.rid,req.user.id])).rows[0];
    if(!r)return fail(res,404,'not_found');
    res.json({payload:r.payload,ref:{projectId:r.project_id,revisionId:r.id,number:r.number,parent:r.parent,name:r.name,account:true}});
  }));
  const remove=whole=>ah(async(req,res)=>{
    if(!id.safeParse(req.params.pid).success||(!whole&&!id.safeParse(req.params.rid).success))return fail(res,404,'not_found');
    const ok=await tx(async c=>{
      await lock(c,req.user.id);
      const p=(await c.query('SELECT id FROM customer_planner_projects WHERE id=$1 AND user_id=$2 FOR UPDATE',[req.params.pid,req.user.id])).rows[0];if(!p)return false;
      if(!whole&&!(await c.query('DELETE FROM customer_planner_revisions WHERE project_id=$1 AND id=$2',[p.id,req.params.rid])).rowCount)return false;
      if(whole||!(await c.query('SELECT 1 FROM customer_planner_revisions WHERE project_id=$1 LIMIT 1',[p.id])).rowCount)await c.query('DELETE FROM customer_planner_projects WHERE id=$1 AND user_id=$2',[p.id,req.user.id]);
      await audit(c,req.user.id,'planner.version.delete','planner_project',p.id,{whole});return true;
    });ok?res.json({ok:true}):fail(res,404,'not_found');
  });
  app.delete(projects+'/:pid',auth,own,remove(true));
  app.delete(projects+'/:pid/:rid',auth,own,remove(false));
}
