import { useEffect, useState } from 'react';
import { DEFAULT_DOCUMENT_TEMPLATE, documentWatermark, type DocumentTemplateSettings, type DocumentSettingsScope } from '../../../shared/models/document-template';
import { Button, ErrorState, FormField, FormGrid, FormSection, Input, PageLayout, Select } from '../ui';

export default function DocumentSettingsView({readOnly}:{readOnly:boolean}) {
  const [scope,setScope]=useState<DocumentSettingsScope>('company');
  const [settings,setSettings]=useState<DocumentTemplateSettings>({...DEFAULT_DOCUMENT_TEMPLATE});
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [branch,setBranch]=useState<string|null>(null),[inherited,setInherited]=useState(false);
  useEffect(()=>{
    let active=true;setReady(false);setError('');setMessage('');
    void window.smartVyapar.getDocumentSettings(scope).then(r=>{
      if(!active)return;
      if(!r.success||!r.data){setError(r.error||'Could not load settings.');return;}
      setSettings(r.data.settings);setBranch(r.data.branchName);setInherited(r.data.inherited);setReady(true);
    }).catch(()=>{if(active)setError('Could not load settings.');});
    return ()=>{active=false;};
  },[scope]);
  const change=<K extends keyof DocumentTemplateSettings,>(key:K,value:DocumentTemplateSettings[K])=>setSettings(s=>({...s,[key]:value}));
  const wm=documentWatermark('CONFIRMED',settings);
  async function save(){
    setBusy(true);setError('');setMessage('');
    try{const r=await window.smartVyapar.saveDocumentSettings(scope,settings);
      if(!r.success||!r.data)throw new Error(r.error||'Could not save settings.');
      setSettings(r.data.settings);setInherited(r.data.inherited);setMessage('PDF settings saved.');
    }catch(e){setError(e instanceof Error?e.message:'Could not save settings.');}finally{setBusy(false);}
  }
  async function resetBranch(){setBusy(true);setError('');try{const r=await window.smartVyapar.resetBranchDocumentSettings();if(!r.success||!r.data)throw new Error(r.error||'Reset failed.');setSettings(r.data.settings);setInherited(r.data.inherited);setMessage('Company defaults restored.');}catch(e){setError(e instanceof Error?e.message:'Reset failed.');}finally{setBusy(false);}}
  const disabled=readOnly||busy||!ready;
  return <PageLayout><ErrorState message={error}/><div role="status">{message}</div>
    <FormSection title="PDF & Print Settings" description="Sales Order · Premium A4 · Offline document configuration">
      <FormGrid columns={2}>
        <FormField label="Configuration scope"><Select value={scope} disabled={busy} onChange={e=>setScope(e.target.value==='branch'?'branch':'company')}><option value="company">Company default</option><option value="branch">Current branch override</option></Select></FormField>
        <FormField label="Document type"><Input value="Sales Order" disabled/></FormField>
      </FormGrid>
      {scope==='branch'&&<p>{branch||'Select an individual branch'} {inherited?'· Inherits company default':''}</p>}
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(260px,1fr))',gap:20}}>
        <fieldset disabled={disabled} style={{border:0,padding:0,minWidth:0}}>
          <h3>Watermark and branding</h3>
          <label><input type="checkbox" checked={settings.watermarkEnabled} onChange={e=>change('watermarkEnabled',e.target.checked)}/> Enable custom watermark</label>
          <FormField label="Watermark mode"><Select value={settings.watermarkMode??'TEXT'} onChange={e=>change('watermarkMode',e.target.value==='LOGO'?'LOGO':'TEXT')}><option value="TEXT">Text</option><option value="LOGO">Company logo</option></Select></FormField>
          <FormField label="Watermark text"><Input maxLength={60} value={settings.watermarkText} onChange={e=>change('watermarkText',e.target.value)}/></FormField>
          <FormField label="Color"><Input type="color" value={settings.watermarkColor} onChange={e=>change('watermarkColor',e.target.value)}/></FormField>
          {([['watermarkOpacity','Opacity (%)',3,30],['watermarkRotation','Rotation (°)',0,60],['watermarkFontSize','Font size (pt)',25,90]] as const).map(([key,label,min,max])=><FormField key={key} label={label}><Input type="range" min={min} max={max} value={settings[key]} onChange={e=>change(key,Number(e.target.value))}/><span>{settings[key]}</span></FormField>)}
          <p><label><input type="checkbox" checked={settings.showLogo} onChange={e=>change('showLogo',e.target.checked)}/> Company logo</label></p>
          <p><label><input type="checkbox" checked={settings.showWeight} onChange={e=>change('showWeight',e.target.checked)}/> Product weight</label></p>
          <FormField label="Authorized signature (PNG/JPEG/WebP, max 220 KB)"><Input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>220000){setError('Signature is too large.');return;}const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string')change('signatureDataUrl',reader.result);};reader.readAsDataURL(file);}}/></FormField>
          {settings.signatureDataUrl&&<><img alt="Signature preview" src={settings.signatureDataUrl} style={{maxWidth:140,maxHeight:65}}/><Button onClick={()=>change('signatureDataUrl',null)}>Remove signature</Button></>}
          <p>Draft and cancelled status watermarks cannot be disabled.</p>
          {scope==='branch'&&!inherited&&<Button disabled={disabled} onClick={()=>void resetBranch()}>Restore company defaults</Button>}
          <Button disabled={disabled} onClick={()=>setSettings({...DEFAULT_DOCUMENT_TEMPLATE})}>Reset form</Button>{' '}
          <Button variant="primary" disabled={disabled} onClick={()=>void save()}>{busy?'Saving…':'Save PDF Settings'}</Button>
        </fieldset>
        <div><h3>Watermark preview (sample)</h3><div style={{position:'relative',overflow:'hidden',aspectRatio:'210 / 297',background:'#fff',color:'#14243b',border:'1px solid #cbd5e1',padding:18}}>
          <h3>{settings.showLogo?'SV · ':''}SAMPLE COMPANY</h3><h2>SALES ORDER</h2><p>Sample only · Not a tax invoice</p><hr/><p>Order reference: SO-001</p><p>Bill To / Ship To</p><div style={{background:'#14243b',color:'white',padding:8}}>Product · Qty · {settings.showWeight?'Weight · ':''}Rate</div><p>Sample item · 10 · ₹100</p><hr/><b>Order total ₹1,000</b>
          {wm&&<div style={{position:'absolute',top:'48%',left:'50%',width:'100%',textAlign:'center',overflowWrap:'anywhere',fontWeight:700,color:wm.color,opacity:wm.opacity/100,fontSize:settings.watermarkFontSize*.55,transform:'translate(-50%,-50%) rotate(-'+settings.watermarkRotation+'deg)',pointerEvents:'none'}}>{wm.text}</div>}
        </div><p>Actual saved-order preview is available from Sales Order details.</p></div>
      </div>
    </FormSection></PageLayout>;
}
