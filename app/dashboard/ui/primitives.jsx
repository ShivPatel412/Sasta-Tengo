'use client';
import {useId} from 'react';
import './design-system.css';
export function DesignSurface({theme='inherit',children}){return <div className="shiv-ui" data-theme={theme==='dark'?'dark':theme==='light'?'light':undefined}>{children}</div>}
export function Card({title,description,glass=false,children}){return <section className="su-card" data-glass={glass}><h2>{title}</h2>{description&&<p className="su-muted">{description}</p>}{children}</section>}
export function Button({variant='secondary',type='button',children,...props}){return <button {...props} type={type} className="su-button" data-variant={['primary','secondary','danger'].includes(variant)?variant:'secondary'}>{children}</button>}
export function Status({tone='neutral',children}){return <span className="su-status" data-tone={['neutral','success','warning','danger','info'].includes(tone)?tone:'neutral'}>{children}</span>}
export function Field({label,error,hint,id:providedId,...props}){const generatedId=useId();const id=providedId||generatedId;return <div className="su-field"><label htmlFor={id}>{label}</label><input {...props} id={id} className="su-input" aria-invalid={Boolean(error)} aria-describedby={[hint&&id+'-hint',error&&id+'-error'].filter(Boolean).join(' ')||undefined}/>{hint&&<small className="su-muted" id={id+'-hint'}>{hint}</small>}{error&&<small className="su-error" id={id+'-error'}>{error}</small>}</div>}
export function Table({caption,columns,rows}){return <div className="su-table-wrap" role="region" aria-label={caption} tabIndex={0}><table className="su-table"><caption>{caption}</caption><thead><tr>{columns.map(col=><th key={col.key} scope="col">{col.label}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.id}>{columns.map(col=><td key={col.key}>{row[col.key]??'Unavailable'}</td>)}</tr>)}</tbody></table></div>}
export function State({kind='empty',children}){return <div className="su-state" role={kind==='error'?'alert':'status'} aria-busy={kind==='loading'}>{children}</div>}
export function Grid({children}){return <div className="su-grid">{children}</div>}
