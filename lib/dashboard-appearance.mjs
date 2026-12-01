import {z} from 'zod';

export const dashboardColors = {
  dark: {label:'Main black', default:'#121212', variable:'--dashboard-dark'},
  white: {label:'Main white', default:'#ffffff', variable:'--dashboard-white'},
  primary: {label:'Green accent', default:'#98ff02', variable:'--dashboard-accent'},
  secondary: {label:'Light tint', default:'#e7eddc', variable:'--dashboard-tint'}
};
export const dashboardFonts = {
  system:{label:'Modern sans',family:'Manrope, ui-sans-serif, system-ui, sans-serif'},
  soft:{label:'Soft sans',family:'"Trebuchet MS", Verdana, sans-serif'},
  serif:{label:'Classic serif',family:'Georgia, "Times New Roman", serif'},
  mono:{label:'Monospace',family:'ui-monospace, "SFMono-Regular", Consolas, monospace'}
};

const hex = z.string().regex(/^#[0-9a-f]{6}$/i,'Use a six-digit hex color, such as #98ff02.').transform(value=>value.toLowerCase());
export const appearanceSchema = z.object({
  dark:hex.default(dashboardColors.dark.default),
  white:hex.default(dashboardColors.white.default),
  primary:hex,
  secondary:hex,
  fontStyle:z.enum(['system','soft','serif','mono']).default('mono'),
  textSize:z.number().int().min(12).max(20).default(14),
  headingSize:z.number().int().min(24).max(44).default(35)
}).strict();
export const defaultAppearance = appearanceSchema.parse({
  primary:dashboardColors.primary.default,
  secondary:dashboardColors.secondary.default
});

export function appearanceVariables(input){
  const appearance = Object.fromEntries(Object.keys(defaultAppearance).map(key=>{
    const parsed = appearanceSchema.shape[key].safeParse(input?.[key]);
    return [key,parsed.success ? parsed.data : defaultAppearance[key]];
  }));
  return {
    ...Object.fromEntries(Object.entries(dashboardColors).map(([key,{variable}])=>[variable,appearance[key]])),
    '--dashboard-font':dashboardFonts[appearance.fontStyle].family,
    '--dashboard-text-size':`${appearance.textSize}px`,
    '--dashboard-heading-size':`${appearance.headingSize}px`
  };
}
