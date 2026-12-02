import {redirect} from 'next/navigation';
import Dashboard from './workspace';
import {isMasterDashboard,isLocalMaster} from '../../../lib/master-dashboard.mjs';
export const metadata = { title: 'Dashboard | Shiv Patel', robots: { index: false, follow: false } };
export default async function DashboardPage({ params }) {
  const { path = [] } = await params;
  if (['youtube','workflows','agents','services'].includes(path[0])) redirect('/dashboard');
  return <Dashboard key={path.join('/')} section={path[0] || 'overview'} recordId={path[1]} master={isMasterDashboard()} local={isLocalMaster()} />;
}
