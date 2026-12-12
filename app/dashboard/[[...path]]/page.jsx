import {notFound,redirect} from 'next/navigation';
import Dashboard from './workspace';
import {sections} from '../../../lib/dashboard.mjs';
import {retiredDashboardRoutes} from '../../../lib/master-module-registry.mjs';
import {isMasterDashboard,isLocalMaster} from '../../../lib/master-dashboard.mjs';
export const metadata = { title: 'Dashboard | Shiv Patel', robots: { index: false, follow: false } };
export default async function DashboardPage({ params }) {
  const { path = [] } = await params;
  if (retiredDashboardRoutes.includes(path[0])) redirect('/dashboard');
  if (path.length===1&&path[0]==='approvals') redirect('/dashboard/projects/github');
  if (path.length===1&&path[0]==='types') redirect('/dashboard/projects/types');
  if (path.length>2||(path[0]!=='login'&&path[0]&&!Object.hasOwn(sections,path[0]))) notFound();
  if (path[0]==='projects'&&['github','types'].includes(path[1])) {
    return <Dashboard key={path.join('/')} section={path[1]==='github'?'approvals':'types'} master={isMasterDashboard()} local={isLocalMaster()} />;
  }
  const liveExecution = path[0]==='gaming-v7'&&path[1]==='live';
  if (path.length===2&&!liveExecution&&!['projects','experiences','contacts','appointments','forms','jobs'].includes(path[0])) notFound();
  return <Dashboard key={path.join('/')} section={path[0] || 'overview'} recordId={path[1]} master={isMasterDashboard()} local={isLocalMaster()} />;
}
