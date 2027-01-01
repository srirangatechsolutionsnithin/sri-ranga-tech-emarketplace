// Customer-only enrollment. Reuse the same vetted password, encrypted TOTP
// and recovery-code primitives as staff. Never return a stored active secret.
import { newMfaSecret, hashPassword, normaliseBackup, verifyPassword, totpStep } from '../security.js';
import { randomBytes } from 'node:crypto';
import { sealMfaSecret, openMfaSecret, isSealed } from '../mfaSecret.js';
import { authenticatorQrImage } from '../mfaQr.js';

// New customer recovery codes carry 80 random bits and use salted Argon2id.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const customerCodes=()=>Array.from({length:8},()=>Array.from(randomBytes(16),b=>alphabet[b%32]).join('').match(/.{4}/g).join('-'));
export async function consumeCustomerRecovery(c,id,code){
  const normal=normaliseBackup(code);
  if(normal.length!==16)return false;
  const rows=(await c.query('SELECT code_hash FROM mfa_backup_codes WHERE user_id=$1 AND used_at IS NULL LIMIT 8',[id])).rows;
  for(const r of rows)if(r.code_hash.startsWith('$argon2id$')&&await verifyPassword(r.code_hash,normal))
    return (await c.query('UPDATE mfa_backup_codes SET used_at=now() WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL',[id,r.code_hash])).rowCount===1;
  return false;
}
export function mountCustomerMfa(app, { auth, fail, parse, ah, z, V, pool, tx, audit, config, limiter, sessionId, email }) {
  const customer = (req,res,next) => req.user.role === 'customer' ? next() : fail(res,403,'forbidden');
  const password = z.string().min(1).max(128);
  const code = z.string().regex(/^\d{6}$/);
  const recovery = z.string().regex(/^(?:[A-Za-z2-7]{4}-?){3}[A-Za-z2-7]{4}$/);
  const locked = u => u.locked_until && new Date(u.locked_until) > new Date();
  const send = (res,r) => r.error ? fail(res,r.status,r.error) : res.json(r.body);
  const notify = async (c,u,event) => {
    await audit(c,u.id,'auth.customer_mfa_'+event,'user',u.id);
    await email(c,u.email,'Sri Ranga Tech Emarket: sign-in security changed',
      'Two-factor authentication was '+event+' for your customer account. If you did not make this change, contact Sri Ranga Tech Solutions immediately.');
  };
  const lockUser = async (c,id) => (await c.query('SELECT id,email,password_hash,mfa_secret,mfa_last_step,locked_until FROM users WHERE id=$1 AND role=\'customer\' AND is_active FOR UPDATE',[id])).rows[0];
  // Password failures share the existing login lockout (the IP limiter alone is
  // insufficient when an attacker can rotate addresses).
  const prove = async (c,u,pw) => {
    if(!u || locked(u)) return false;
    if(await verifyPassword(u.password_hash,pw)) return true;
    await c.query("UPDATE users SET failed_logins=failed_logins+1,locked_until=CASE WHEN failed_logins+1>=5 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1",[u.id]);
    await audit(c,u.id,'auth.customer_mfa_failed','user',u.id);return false;
  };
  app.get(`${V}/me/mfa`,auth,customer,ah(async(req,res)=>{
    const u=(await pool.query('SELECT mfa_secret IS NOT NULL AS enabled FROM users WHERE id=$1',[req.user.id])).rows[0];
    res.json({enabled:!!u?.enabled,enrollment_available:!!config.mfaKeys?.size});
  }));
  // A registration preference only controls the optional setup prompt; it cannot enable or disable MFA.
  app.post(`${V}/me/mfa/defer`,auth,customer,limiter,ah(async(req,res)=>{
    const b=parse(z.object({}).strict(),req.body,res);if(!b)return;
    await pool.query("UPDATE users SET mfa_setup_requested=false WHERE id=$1 AND role='customer'",[req.user.id]);
    res.json({setup_requested:false});
  }));
  app.post(`${V}/me/mfa/start`,auth,customer,limiter,ah(async(req,res)=>{
    const b=parse(z.object({password}).strict(),req.body,res);if(!b)return;
    if(!config.mfaKeys?.size)return fail(res,503,'mfa_encryption_unavailable');
    const result=await tx(async c=>{
      const u=await lockUser(c,req.user.id);
      if(!await prove(c,u,b.password))return {status:401,error:'invalid_credentials'};
      if(u.mfa_secret)return {status:409,error:'mfa_already_enabled'};
      const secret=newMfaSecret(),sealed=sealMfaSecret(secret,config.mfaKeys);
      if(!isSealed(sealed))return {status:503,error:'mfa_encryption_unavailable'};
      await c.query("INSERT INTO customer_mfa_pending(user_id,session_id,secret,expires_at,attempts) VALUES($1,$2,$3,now()+interval '10 minutes',0) ON CONFLICT(user_id) DO UPDATE SET session_id=EXCLUDED.session_id,secret=EXCLUDED.secret,expires_at=EXCLUDED.expires_at,attempts=0",[u.id,sessionId(req),sealed]);
      return {body:{setup_key:secret,issuer:'Sri Ranga Tech Emarket',account:u.email,period:30,digits:6,expires_in:600}};
    });
    // Encode the pending key locally only after successful password confirmation.
    // If QR rendering is unavailable, manual enrollment still works.
    if(result.body?.setup_key){
      try { result.body.qr_image=authenticatorQrImage(result.body); } catch { /* manual key remains available */ }
    }
    send(res,result);
  }));
  app.post(`${V}/me/mfa/confirm`,auth,customer,limiter,ah(async(req,res)=>{
    const b=parse(z.object({totp:code}).strict(),req.body,res);if(!b)return;
    const result=await tx(async c=>{
      const u=await lockUser(c,req.user.id);
      if(!u||locked(u))return {status:401,error:'invalid_credentials'};
      if(u.mfa_secret)return {status:409,error:'mfa_already_enabled'};
      const p=(await c.query('SELECT secret,attempts FROM customer_mfa_pending WHERE user_id=$1 AND session_id=$2 AND expires_at>now() FOR UPDATE',[u.id,sessionId(req)])).rows[0];
      if(!p||p.attempts>=5)return {status:409,error:'mfa_setup_expired'};
      const step=totpStep(openMfaSecret(p.secret,config.mfaKeys),b.totp);
      if(!step){
        await c.query('UPDATE customer_mfa_pending SET attempts=attempts+1 WHERE user_id=$1',[u.id]);
        return {status:400,error:'invalid_mfa_code'};
      }
      const codes=customerCodes();
      await c.query('UPDATE users SET mfa_secret=$1,mfa_last_step=$2,mfa_setup_requested=false,failed_logins=0,locked_until=NULL WHERE id=$3',[p.secret,step,u.id]);
      await c.query('DELETE FROM mfa_backup_codes WHERE user_id=$1',[u.id]);
      for(const k of codes)await c.query('INSERT INTO mfa_backup_codes(user_id,code_hash) VALUES($1,$2)',[u.id,await hashPassword(normaliseBackup(k))]);
      await c.query('DELETE FROM customer_mfa_pending WHERE user_id=$1',[u.id]);
      await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1 AND id<>$2',[u.id,sessionId(req)]);
      await notify(c,u,'enabled');
      return {body:{enabled:true,backup_codes:codes}};
    });send(res,result);
  }));
  app.post(`${V}/me/mfa/disable`,auth,customer,limiter,ah(async(req,res)=>{
    const b=parse(z.object({password,totp:code.optional(),backup_code:recovery.optional()}).strict().refine(v=>!!v.totp!==!!v.backup_code),req.body,res);if(!b)return;
    const result=await tx(async c=>{
      const u=await lockUser(c,req.user.id);
      if(!await prove(c,u,b.password))return {status:401,error:'invalid_credentials'};
      if(!u.mfa_secret)return {status:409,error:'mfa_not_enabled'};
      const step=b.totp?totpStep(openMfaSecret(u.mfa_secret,config.mfaKeys),b.totp):null;
      const valid=b.totp?!!step&&step>Number(u.mfa_last_step):await consumeCustomerRecovery(c,u.id,b.backup_code);
      if(!valid){
        await c.query("UPDATE users SET failed_logins=failed_logins+1,locked_until=CASE WHEN failed_logins+1>=5 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1",[u.id]);
        await audit(c,u.id,'auth.customer_mfa_failed','user',u.id);return {status:400,error:'invalid_mfa_code'};
      }
      await c.query('UPDATE users SET mfa_secret=NULL,mfa_last_step=0,failed_logins=0,locked_until=NULL WHERE id=$1',[u.id]);
      await c.query('DELETE FROM mfa_backup_codes WHERE user_id=$1',[u.id]);
      await c.query('DELETE FROM customer_mfa_pending WHERE user_id=$1',[u.id]);
      await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1 AND id<>$2',[u.id,sessionId(req)]);
      await notify(c,u,'disabled');return {body:{enabled:false}};
    });send(res,result);
  }));
}
