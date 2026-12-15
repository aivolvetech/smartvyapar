import { useEffect, useState } from 'react';
import { Button, Select } from '../ui';
import { STANDARD_ROLES, type StandardRoleId } from '../../../shared/models/standard-role-migration';
import { standardPermissionRows } from '../../../shared/models/standard-role-permissions';
import { ACTION_LABELS, FEATURE_REGISTRY, type Capability, type FeatureId } from '../../../shared/models/feature-control';
import { accessRights, supportedFor, isManagement, migrationRoleOptions, type AccessRequest, type AccessReview } from '../../../shared/models/live-access';

const roles = Object.keys(STANDARD_ROLES) as StandardRoleId[];
const columns = {read:'Read',create:'Create',edit:'Edit',delete:'Delete',viewAll:'View All',modifyAll:'Modify All',additional:'Additional actions'};
const modules = [...new Set(accessRights.map(c=>c.split('.')[0] as FeatureId))].filter(f=>!['branches','companyProfile','companyWorkspace'].includes(f));

export default function StandardAccessPanel({logout,mode='roles'}:{logout?:()=>void;mode?:'roles'|'modules'}) {
  const [state,setState]=useState<AccessReview>();
  const [owner,setOwner]=useState(false);
  const [password,setPassword]=useState('');
  const [demoRecovery,setDemoRecovery]=useState(false);
  const [adminPassword,setAdminPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [target,select]=useState<StandardRoleId>('BRANCH_SALES_USER');
  const [rights,setRights]=useState<readonly Capability[]>([]);
  const [disabled,setDisabled]=useState<FeatureId[]>([]);
  const [assignments,assign]=useState<Record<string,StandardRoleId>>({});
  const [repairSelections,setRepairSelections]=useState<Record<string,Capability[]>>({});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function submit(request:AccessRequest) {
    setBusy(true);
    try {
      const result=await window.smartVyapar.standardAccess(request);
      if (!result.success || !result.data) throw Error(result.error || 'Access review failed');
      if (request.action==='recoverDemoOwner' || request.action==='enrollOwner' || request.action==='activate' || (request.action!=='review' && result.data.active)) {
        setPassword('');
        logout?.();
        return;
      }
      const next=result.data;
      setState(next);
      setRepairSelections({});
      setRights(next.policy.grants[target]);
      setDisabled(next.disabled);
      if (request.action==='review') assign(Object.fromEntries(next.accounts.flatMap(a=>{const options=migrationRoleOptions(a);const role=options.length===1?options[0]:a.role;return role && options.includes(role)?[[a.userId,role]]:[];})));
      setMessage(request.action==='save'?'Review saved':'');
    } catch(error) { setMessage(String(error)); } finally {setBusy(false);}
  }
  useEffect(()=>{
    void window.smartVyapar.dmsSession().then(r=>setOwner(r.data?.user?.roleTemplate==='COMPANY_OWNER')).catch(()=>setOwner(false));
    void submit({action:'review'});
  },[]);
  const expectedRevision=state?.policy.revision ?? 0;
  const supported=supportedFor(target);
  function toggle(c:Capability,checked:boolean){
    const next=new Set(rights);
    const [feature,action]=c.split('.');
    const view=(feature+'.view') as Capability;
    if(checked){
      next.add(c);
      if(supported.includes(view)) next.add(view);
      if(action==='modifyAll') next.add('salesOrders.viewAll');
    } else {
      next.delete(c);
      if(action==='view') for(const right of next) if(right.startsWith(feature+'.')) next.delete(right);
      if(action==='viewAll') next.delete('salesOrders.modifyAll');
    }
    setRights([...next]);
  }
  return <section className="sv-card" style={{padding:18,overflow:'auto'}}>
    <h2>{mode==='roles'?'Role permissions':'Company module access'}</h2>
    <p role="status">{message}</p>
    <Button variant="secondary" size="sm" disabled={busy} onClick={()=>submit({action:'review'})}>Reload saved permissions</Button>
    {state && <fieldset disabled={busy} style={{border:0,minWidth:0}}>
      <p>{state.active?'Live changes sign everyone out.':'Five-role setup: review and save all five templates, assign existing users, then activate. Existing users retain legacy access until activation.'} Revision {expectedRevision}</p>
      {!state.active && <p><strong>{state.reviewed.length}/5 roles reviewed.</strong> {owner?'Review the user assignments below.':'Company Owner approval is required.'}</p>}
      {!state.active && !owner && state.ownerEnrollmentAvailable && <div className="sv-card" style={{padding:12,marginBottom:12}}>
        <h3>Enroll the first Company Owner</h3><p>This legacy company has no owner account. An authorized existing administrator may enroll their own account after password verification and local confirmation. Existing users and business data are preserved.</p>
        <input aria-label="Current administrator password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
        <button className="sv-btn sv-btn-primary" disabled={!password} onClick={()=>{const current=password;setPassword('');void submit({action:'enrollOwner',password:current});}}>Enroll owner and sign out</button>
      </div>}
      {!state.active && !owner && !state.ownerEnrollmentAvailable && <p>Sign in as Company Owner {state.ownerUsername ? `(${state.ownerUsername})` : '(contact your company owner)'} to review the protected management templates and activate the policy.</p>}
      {!state.active && !owner && state.demoOwnerRecoveryAvailable && state.ownerUsername && <div style={{margin:'12px 0'}}>
        <Button variant="secondary" onClick={()=>setDemoRecovery(v=>!v)}>Recover demo owner password</Button>
        {demoRecovery && <div style={{display:'grid',gap:8,maxWidth:420,marginTop:12}}>
          <p>Distributor Demo only. Re-enter your administrator password and choose a temporary password for {state.ownerUsername}.</p>
          <input aria-label="Administrator current password" type="password" autoComplete="current-password" value={adminPassword} onChange={e=>setAdminPassword(e.target.value)}/>
          <input aria-label="Owner temporary password" type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/>
          <input aria-label="Confirm owner temporary password" type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/>
          <Button variant="primary" disabled={!adminPassword || newPassword.length<12 || newPassword.length>200 || newPassword!==confirmPassword}
            onClick={()=>{const request:AccessRequest={action:'recoverDemoOwner',username:state.ownerUsername!,administratorPassword:adminPassword,password:newPassword};setAdminPassword('');setNewPassword('');setConfirmPassword('');void submit(request);}}>Recover and sign out</Button>
        </div>}
      </div>}
      {mode==='roles' && <><div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',margin:'12px 0'}}><Select style={{width:300,maxWidth:'100%'}} aria-label="Permission role" value={target} onChange={e=>{
        const role=e.target.value as StandardRoleId;
        select(role); setRights(state.policy.grants[role]); setMessage('');
      }}>{roles.map(r=><option key={r} value={r}>{STANDARD_ROLES[r]}{!state.active && state.reviewed.includes(r)?' (reviewed)':''}</option>)}</Select>{!owner && isManagement(target) && <span className="sv-section-sub">Owner-managed template (read only). Select a branch role to edit.</span>}</div>
      <fieldset disabled={!owner && isManagement(target)} style={{border:0,minWidth:0,padding:0}}><div style={{maxHeight:420,overflow:'auto',border:'1px solid #E2E8F0',borderRadius:8}}>
        <table className="sv-table" style={{minWidth:850}}><thead style={{position:'sticky',top:0,zIndex:1,background:'#F8FAFC'}}><tr><th>Module</th>{Object.values(columns).map(c=><th key={c}>{c}</th>)}</tr></thead>
          <tbody>{standardPermissionRows(supported,rights).map(({feature,cells})=><tr key={feature}>
            <th>{FEATURE_REGISTRY[feature]}</th>{Object.keys(columns).map(col=><td key={col}>
              {cells.filter(c=>c.column===col).map(({capability:c,checked})=><label key={c} style={{display:'inline-block',margin:4}}>
                <input aria-label={c} type="checkbox" checked={checked} onChange={e=>toggle(c,e.target.checked)}/>
                {col==='additional' && (ACTION_LABELS[c.split('.')[1]] ?? c.split('.')[1])}
              </label>)}
            </td>)}</tr>)}</tbody></table></div>
        <div style={{display:'flex',justifyContent:'flex-end',marginTop:12}}><Button variant="primary" disabled={!owner && isManagement(target)} onClick={()=>submit({action:'save',target,permissions:[...rights],expectedRevision})}>Save role permissions</Button></div>
      </fieldset></>}
      {mode==='modules' && !state.active && <p>Complete the role review and activation first. Existing company module settings are unchanged.</p>}
      {mode==='modules' && state.active && <div><h3>Enabled modules</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:10}}>
        {modules.map(f=><label key={f} style={{display:'block'}}><input type="checkbox" checked={!disabled.includes(f)}
          onChange={e=>setDisabled(e.target.checked?disabled.filter(x=>x!==f):[...disabled,f])}/>{FEATURE_REGISTRY[f]}</label>)}
        </div><Button variant="primary" onClick={()=>submit({action:'modules',disabled,expectedRevision})}>Save modules and sign out</Button>
      </div>}
      {mode==='roles'&&state.active&&state.restrictions&&<details style={{marginTop:20}}><summary>Effective Access & Restriction Reconciliation</summary>
      <p className="sv-section-sub">Read-only dry run. Ambiguous legacy restrictions remain enforced until individually approved by the Company Owner. Proven explicit restrictions cannot be removed here. Counts below describe operational role grants, not transaction-level authorization.</p>
      {state.restrictions.users.map(u=><details key={u.userId} className="sv-card"><summary>{u.username} — {u.role||'Unassigned'} — {u.roleGrants.length} grants / {u.denied.length} denies / {u.effective.length} effective</summary>
      <p>Branches: {u.branchIds.join(', ')||'None assigned'} · Locations: {u.locationIds.join(', ')||'None assigned'} · Visibility: {u.visibility||'Unspecified'}</p>
      <p>Disabled company modules: {state.disabled.join(', ')||'None'}</p>
      <p>Inherited role grants: {u.roleGrants.join(', ')||'None'}</p><p>Effective grants: {u.effective.join(', ')||'None'}</p><p>Explicit / protected restrictions: {u.explicit.join(', ')||'None proven'}</p>
      <p>Potential effective grants if all ambiguous restrictions are approved: {u.afterApproved.length}</p>
      {u.ambiguous.map(c=><label key={c} style={{display:'block'}}><input type="checkbox" disabled={!owner} checked={(repairSelections[u.userId]??[]).includes(c)} onChange={e=>setRepairSelections(old=>({...old,[u.userId]:e.target.checked?[...(old[u.userId]??[]),c]:(old[u.userId]??[]).filter(x=>x!==c)}))}/> Approve removal: {c}</label>)}
      </details>)}
      {owner&&<><Button variant="primary" disabled={!Object.values(repairSelections).some(x=>x.length)} onClick={()=>void submit({action:'repairRestrictions',expectedRevision,review:state.review,selections:repairSelections})}>Approve selected restrictions & back up</Button>
      {state.restrictions.rollbackEvents.map(e=><div key={e.id}><Button onClick={()=>void submit({action:'rollbackRestrictions',expectedRevision,review:state.review,eventId:e.id})}>Rollback reconciliation #{e.id} ({e.occurredAt})</Button></div>)}</>}
      </details>}
      {mode==='roles' && !state.active && owner && <details open><summary>Review all users and activate</summary>
        <p>Activation replaces legacy roles with the saved permissions and signs everyone out. Check each assignment before continuing.</p>
        {state.accounts.map(a=><label key={a.userId} style={{display:'block'}}>{a.username} ({a.previous}){' '}
          <Select style={{width:260,maxWidth:'100%',margin:'4px 0'}} value={assignments[a.userId]??''} onChange={e=>assign({...assignments,[a.userId]:e.target.value as StandardRoleId})}>
            <option disabled value="">Select role</option>
            {migrationRoleOptions(a).map(r=><option key={r} value={r}>{STANDARD_ROLES[r]}</option>)}
          </Select></label>)}
        <button disabled={state.reviewed.length!==5 || state.accounts.some(a=>!migrationRoleOptions(a).includes(assignments[a.userId]))}
          onClick={()=>{if(window.confirm('Activate saved roles and end all sessions?')) void submit({action:'activate',assignments,review:state.review,expectedRevision});}}>Activate five roles</button>
      </details>}
    </fieldset>}
  </section>;
}
