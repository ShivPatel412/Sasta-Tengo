import {themeBootstrap} from '../../lib/master-theme.mjs';
import DashboardPreferences from './preferences';
export default function DashboardLayout({children}){return <><script dangerouslySetInnerHTML={{__html:themeBootstrap}}/><DashboardPreferences>{children}</DashboardPreferences></>;}
