import { useEffect, useState } from 'react';
import { STANDARD_ROLES, type StandardRoleId } from '../../../shared/models/standard-role-migration';
import { standardPermissionRows } from '../../../shared/models/standard-role-permissions';
import { ACTION_LABELS, FEATURE_REGISTRY, type Capability, type FeatureId } from '../../../shared/models/feature-control';
import { accessRights, supportedFor, isManagement, migrationRoleOptions, type AccessRequest, type AccessReview } from '../../../shared/models/live-access';

const roles = Object.keys(STANDARD_ROLES) as StandardRoleId[];
const columns = {read:'Read',create:'Create',edit:'Edit',delete:'Delete',viewAll:'View All',modifyAll:'Modify All',additional:'Additional actions'};
const modules = [...new Set(accessRights.map(c=>c.split('.')[0] as FeatureId))].filter(f=>!['branches','companyProfile','companyWorkspace'].includes(f));

export default function StandardAccessPanel({logout}:{logout?:()=>void}) {
  const [state,setState]=useState<AccessReview>();
  const [owner,setOwner]=useState(false);
  const [password,setPassword]=useState('');
  const [target,select]=useState<StandardRoleId>('BRANCH_SALES_USER');
  const [rights,setRights]=useState<readonly Capability[]>([]);
  const [disabled,setDisabled]=useState<FeatureId[]>([]);
  const [assignments,assign]=useState<Record<string,StandardRoleId>>({});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function submit(request:AccessRequest) {
    setBusy(true);
    try {
      const result=await window.smartVyapar.standardAccess(request);
      if (!result.success || !result.data) throw Error(result.error || 'Access review failed');
      if (request.action==='enrollOwner' || request.action==='activate' || (request.action!=='review' && result.data.active)) {
        setPassword('');
        logout?.();
        return;
      }
      const next=result.data;
      setState(next);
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
    <h2>Role permissions</h2>
    <p role="status">{message}</p>
    <button disabled={busy} onClick={()=>submit({action:'review'})}>Reload saved permissions</button>
    {state && <fieldset disabled={busy} style={{border:0,minWidth:0}}>
      <p>{state.active?'Live changes sign everyone out.':'Five-role setup: review and save all five templates, assign existing users, then activate. New user creation and role editing are available after activation.'} Revision {expectedRevision}</p>
      {!state.active && <p><strong>{state.reviewed.length}/5 roles reviewed.</strong> {owner?'Review the user assignments below.':'Company Owner approval is required.'}</p>}
      {!state.active && !owner && state.ownerEnrollmentAvailable && <div className="sv-card" style={{padding:12,marginBottom:12}}>
        <h3>Enroll the first Company Owner</h3><p>This legacy company has no owner account. An authorized existing administrator may enroll their own account after password verification and local confirmation. Existing users and business data are preserved.</p>
        <input aria-label="Current administrator password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
        <button className="sv-btn sv-btn-primary" disabled={!password} onClick={()=>{const current=password;setPassword('');void submit({action:'enrollOwner',password:current});}}>Enroll owner and sign out</button>
      </div>}
      {!state.active && !owner && !state.ownerEnrollmentAvailable && <p>Sign in as the existing Company Owner to activate the reviewed role policy.</p>}
      <select aria-label="Permission role" value={target} onChange={e=>{
        const role=e.target.value as StandardRoleId;
        select(role); setRights(state.policy.grants[role]); setMessage('');
      }}>{roles.map(r=><option key={r} value={r}>{STANDARD_ROLES[r]}{!state.active && state.reviewed.includes(r)?' (reviewed)':''}</option>)}</select>
      <fieldset disabled={!owner && isManagement(target)} style={{border:0,overflowX:'auto'}}>
        <table className="sv-table"><thead><tr><th>Module</th>{Object.values(columns).map(c=><th key={c}>{c}</th>)}</tr></thead>
          <tbody>{standardPermissionRows(supported,rights).map(({feature,cells})=><tr key={feature}>
            <th>{FEATURE_REGISTRY[feature]}</th>{Object.keys(columns).map(col=><td key={col}>
              {cells.filter(c=>c.column===col).map(({capability:c,checked})=><label key={c} style={{display:'inline-block',margin:4}}>
                <input aria-label={c} type="checkbox" checked={checked} onChange={e=>toggle(c,e.target.checked)}/>
                {col==='additional' && (ACTION_LABELS[c.split('.')[1]] ?? c.split('.')[1])}
              </label>)}
            </td>)}</tr>)}</tbody></table>
        <button className="sv-btn sv-btn-primary" onClick={()=>submit({action:'save',target,permissions:[...rights],expectedRevision})}>Save role permissions</button>
      </fieldset>
      {state.active && <details><summary>Company modules</summary>
        {modules.map(f=><label key={f} style={{display:'block'}}><input type="checkbox" checked={!disabled.includes(f)}
          onChange={e=>setDisabled(e.target.checked?disabled.filter(x=>x!==f):[...disabled,f])}/>{FEATURE_REGISTRY[f]}</label>)}
        <button onClick={()=>submit({action:'modules',disabled,expectedRevision})}>Save modules and sign out</button>
      </details>}
      {!state.active && owner && <details open><summary>Review all users and activate</summary>
        <p>Activation replaces legacy roles with the saved permissions and signs everyone out. Check each assignment before continuing.</p>
        {state.accounts.map(a=><label key={a.userId} style={{display:'block'}}>{a.username} ({a.previous}){' '}
          <select value={assignments[a.userId]??''} onChange={e=>assign({...assignments,[a.userId]:e.target.value as StandardRoleId})}>
            <option disabled value="">Select role</option>
            {migrationRoleOptions(a).map(r=><option key={r} value={r}>{STANDARD_ROLES[r]}</option>)}
          </select></label>)}
        <button disabled={state.reviewed.length!==5 || state.accounts.some(a=>!migrationRoleOptions(a).includes(assignments[a.userId]))}
          onClick={()=>{if(window.confirm('Activate saved roles and end all sessions?')) void submit({action:'activate',assignments,review:state.review,expectedRevision});}}>Activate five roles</button>
      </details>}
    </fieldset>}
  </section>;
}
