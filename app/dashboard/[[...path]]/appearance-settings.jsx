'use client';
import {Check,RotateCcw} from './dashboard-icons';
import {appearanceSchema,defaultAppearance,dashboardColors,dashboardFonts} from '../../../lib/dashboard-appearance.mjs';

export default function AppearanceSettings({value,onChange,onSave,busy,readOnly}){
  const valid = appearanceSchema.safeParse(value).success;
  return <section className="workspace-panel appearance-editor">
    <div className="panel-heading"><h2>Dashboard appearance</h2></div>
    <form onSubmit={onSave}>
      <p className="appearance-description">Preview your colors and typography as you edit. Save to use them across your dashboard on every device.</p>
      <fieldset disabled={busy}>
        <legend>Colors</legend>
        <div className="appearance-colors">
          {Object.entries(dashboardColors).map(([key,{label,default:fallback}])=><div className="appearance-color" key={key}>
            <label htmlFor={`appearance-${key}`}>{label}</label>
            <div>
              <input type="color" aria-label={`${label} color picker`} value={/^#[0-9a-f]{6}$/i.test(value[key])?value[key]:fallback} onChange={e=>onChange({...value,[key]:e.target.value})}/>
              <input id={`appearance-${key}`} type="text" spellCheck={false} maxLength={7} pattern="#[0-9a-fA-F]{6}" required value={value[key]} onChange={e=>onChange({...value,[key]:e.target.value})}/>
            </div>
          </div>)}
        </div>
        <section className="appearance-typography">
          <h3>Typography</h3>
          <label htmlFor="appearance-font">Font style</label>
          <select id="appearance-font" value={value.fontStyle} onChange={e=>onChange({...value,fontStyle:e.target.value})}>
            {Object.entries(dashboardFonts).map(([key,font])=><option value={key} key={key}>{font.label}</option>)}
          </select>
          <div className="typography-size-grid">
            {[['textSize','Normal text size',12,20],['headingSize','Heading size',24,44]].map(([key,label,min,max])=><div key={key}>
              <label htmlFor={'appearance-'+key}>{label}</label>
              <select id={'appearance-'+key} value={value[key]} onChange={e=>onChange({...value,[key]:Number(e.target.value)})}>
                {Array.from({length:max-min+1},(_,i)=>min+i).map(size=><option value={size} key={size}>{size} px</option>)}
              </select>
            </div>)}
          </div>
        </section>
      </fieldset>
      <div className="appearance-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={()=>onChange({...defaultAppearance})}><RotateCcw size={14}/>Reset preview</button>
        <button type="submit" className="button primary" disabled={busy||readOnly||!valid}><Check size={15}/>{busy?'Saving…':'Save appearance'}</button>
      </div>
      {readOnly&&<p className="appearance-help">You can try colors in review mode. Saving is disabled.</p>}
    </form>
  </section>;
}
