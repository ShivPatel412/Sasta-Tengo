import test from 'node:test';
import assert from 'node:assert/strict';
import {appearanceSchema,defaultAppearance,appearanceVariables,dashboardColors} from '../lib/dashboard-appearance.mjs';
import {loadAppearance,saveAppearance} from '../lib/dashboard-preferences.mjs';

test('all four palette colors are validated and drive dashboard CSS',()=>{
  const palette = {dark:'#112233',white:'#F5F6F7',primary:'#334455',secondary:'#667788'};
  const variables = appearanceVariables(palette);
  for(const [key,{variable}] of Object.entries(dashboardColors)){
    assert.equal(variables[variable],palette[key].toLowerCase());
    const invalid = {...palette,[key]:'url(https://bad.test)'};
    assert.equal(appearanceSchema.safeParse(invalid).success,false);
    assert.equal(appearanceVariables(invalid)[variable],defaultAppearance[key]);
  }
  assert.equal(appearanceSchema.safeParse({...palette,user_id:2}).success,false);
});

test('account preferences retain legacy typography and round-trip the four colors',async()=>{
  let stored;
  const run = async(sql,values)=>{
    if(sql.startsWith('INSERT')){
      const [id,primary_color,secondary_color,dark_color,white_color,font_style,text_size,heading_size] = values;
      assert.equal(id,'7');
      stored = {primary_color,secondary_color,dark_color,white_color,font_style,text_size,heading_size};
      return {affectedRows:1};
    }
    assert(sql.includes('WHERE user_id=?'));
    assert.deepEqual(values,['7']);
    return stored?[stored]:[];
  };
  assert.deepEqual(await loadAppearance('7',run),defaultAppearance);
  stored = {primary_color:'#8cbf88',secondary_color:'#e8a77a',font_style:'serif',text_size:18,heading_size:40};
  const typography = {fontStyle:'serif',textSize:18,headingSize:40};
  assert.deepEqual(await loadAppearance('7',run),{...defaultAppearance,...typography});
  const palette = {dark:'#222222',white:'#eeeeee',primary:'#123456',secondary:'#abcdef'};
  await saveAppearance('7',{...palette,...typography},run);
  assert.deepEqual(await loadAppearance('7',run),{...palette,...typography});
  await saveAppearance('7',{primary:'#654321',secondary:'#fedcba'},run);
  assert.deepEqual(await loadAppearance('7',run),{...palette,...typography,primary:'#654321',secondary:'#fedcba'});
  await assert.rejects(saveAppearance('7',{...palette,dark:'bad'},()=>{throw Error('Must not write invalid input');}));
});

test('typography uses allowlisted fonts and bounded integer sizes',()=>{
  for(const settings of [{fontStyle:'url(https://bad.test)'},{textSize:8},{textSize:21},{textSize:14.5},{headingSize:100},{headingSize:23}])assert.equal(appearanceSchema.safeParse({...defaultAppearance,...settings}).success,false);
  const vars=appearanceVariables({...defaultAppearance,fontStyle:'serif',textSize:20,headingSize:44});
  assert(vars['--dashboard-font'].includes('Georgia'));
  assert.equal(vars['--dashboard-text-size'],'20px');
  assert.equal(vars['--dashboard-heading-size'],'44px');
});
