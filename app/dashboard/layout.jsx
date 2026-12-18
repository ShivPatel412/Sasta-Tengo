import {themeBootstrap} from '../../lib/master-theme.mjs';
import {dashboardSession} from '../../lib/dashboard-session.mjs';
import {isMasterDashboard} from '../../lib/master-dashboard.mjs';
import DashboardPreferences from './preferences';

export default async function DashboardLayout({children}) {
  // An authenticated HTML load carries the same data as the private session endpoint.
  // The browser keeps the existing login/error flow when bootstrap is unavailable.
  const initialSession=await dashboardSession().catch(()=>null);
  return <><script dangerouslySetInnerHTML={{__html:themeBootstrap}}/>
    <DashboardPreferences initialSession={initialSession} master={isMasterDashboard()}>{children}</DashboardPreferences>
  </>;
}
