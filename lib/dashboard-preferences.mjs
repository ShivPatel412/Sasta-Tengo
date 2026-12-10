import {appearanceSchema,defaultAppearance} from './dashboard-appearance.mjs';
import {HttpError} from './db.mjs';
import {dialectSql} from './dialect-sql.mjs';

export async function loadAppearance(userId,run){
  const [row] = await run(dialectSql(
    'SELECT * FROM next_dashboard_preferences WHERE user_id=?',
    'SELECT * FROM next_dashboard_preferences WHERE user_id=$1'
  ),[userId]);
  if(!row)return {...defaultAppearance};
  const hasPalette = row.dark_color != null && row.white_color != null;
  return appearanceSchema.parse({
    dark:row.dark_color ?? undefined,
    white:row.white_color ?? undefined,
    primary:hasPalette ? row.primary_color : defaultAppearance.primary,
    secondary:hasPalette ? row.secondary_color : defaultAppearance.secondary,
    fontStyle:row.font_style,
    textSize:row.text_size,
    headingSize:row.heading_size
  });
}

export async function saveAppearance(userId,input,run){
  const colors = appearanceSchema.parse(input);
  const optional = ['dark','white','fontStyle','textSize','headingSize'];
  // Older tabs can send a partial appearance payload.
  if(optional.some(key=>!Object.hasOwn(input,key))){
    const current = await loadAppearance(userId,run);
    for(const key of optional)if(!Object.hasOwn(input,key))colors[key] = current[key];
  }
  try{
    await run(dialectSql(
      'INSERT INTO next_dashboard_preferences (user_id,primary_color,secondary_color,dark_color,white_color,font_style,text_size,heading_size,updated_at) VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE primary_color=VALUES(primary_color),secondary_color=VALUES(secondary_color),dark_color=VALUES(dark_color),white_color=VALUES(white_color),font_style=VALUES(font_style),text_size=VALUES(text_size),heading_size=VALUES(heading_size),updated_at=UTC_TIMESTAMP()',
      'INSERT INTO next_dashboard_preferences (user_id,primary_color,secondary_color,dark_color,white_color,font_style,text_size,heading_size,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_TIMESTAMP) ON CONFLICT (user_id) DO UPDATE SET primary_color=EXCLUDED.primary_color,secondary_color=EXCLUDED.secondary_color,dark_color=EXCLUDED.dark_color,white_color=EXCLUDED.white_color,font_style=EXCLUDED.font_style,text_size=EXCLUDED.text_size,heading_size=EXCLUDED.heading_size,updated_at=CURRENT_TIMESTAMP'
    ),[userId,colors.primary,colors.secondary,colors.dark,colors.white,colors.fontStyle,colors.textSize,colors.headingSize]);
  }catch(error){
    if(error.code==='ER_BAD_FIELD_ERROR' || error.code==='42703')throw new HttpError(503,'Dashboard appearance needs a database upgrade before it can be saved.');
    throw error;
  }
  return colors;
}
