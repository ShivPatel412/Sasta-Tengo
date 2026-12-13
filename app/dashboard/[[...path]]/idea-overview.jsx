
import { ChevronRight, ArrowUpRight, FileText, Image } from './dashboard-icons';
import { BookOpen } from '@phosphor-icons/react/dist/csr/BookOpen';
import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { Circle } from '@phosphor-icons/react/dist/csr/Circle';
import { CircleDashed } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { LinkSimple } from '@phosphor-icons/react/dist/csr/LinkSimple';
import { ListChecks } from '@phosphor-icons/react/dist/csr/ListChecks';
import { ChatCircle } from '@phosphor-icons/react/dist/csr/ChatCircle';
import { Graph } from '@phosphor-icons/react/dist/csr/Graph';

const icons = { conversations: ChatCircle, documents: FileText, links: LinkSimple, roadmap: ListChecks };

function Atlas({ title, groups, onOpen }) {
  return <section className="notebook-graph" aria-labelledby="idea-graph-heading">
    <div className="notebook-section-head"><h3 id="idea-graph-heading"><Graph /> Knowledge graph</h3></div>
    <div className="notebook-graph-map">
      <svg viewBox="0 0 400 224" preserveAspectRatio="none" aria-hidden="true">
        <path d="M200 112 L80 56 M200 112 L320 56 M200 112 L80 168 M200 112 L320 168" />
      </svg>
      <div className="notebook-graph-center" title={title}><BookOpen /><span>{title}</span></div>
      {groups.map(({ key, name, target, count }) => {
        const Icon = icons[key];
        return <button key={key} className={'notebook-node notebook-node-' + key} type="button" onClick={() => onOpen(target)}>
          <span className="notebook-node-mark"><Icon /></span>
          <span>{name} <small>{count}</small></span>
        </button>;
      })}
    </div>
  </section>;
}

function Material({ icon: Icon, title, items, empty, onOpen, links = false }) {
  return <section className="notebook-panel notebook-material">
    <div className="notebook-section-head">
      <h3><Icon /> {title}</h3>
      <button type="button" className="notebook-icon-button" onClick={onOpen} aria-label={'View ' + title.toLowerCase()}><ChevronRight /></button>
    </div>
    {items.length ? <ul>
      {items.slice(0, 3).map(item => <li key={item.id}>
        {links
          ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}<ArrowUpRight /></a>
          : <button type="button" onClick={onOpen}>{item.title}</button>}
      </li>)}
    </ul> : <p className="notebook-muted">{empty}</p>}
  </section>;
}

export default function IdeaOverview({ detail, onOpen }) {
  const { idea, conversations, documents, resources, roadmap } = detail;
  const references = resources.filter(resource => resource.kind === 'reference');
  const links = resources.filter(resource => resource.kind !== 'reference');
  const completed = roadmap.filter(item => item.status === 'completed').length;
  const groups = [
    { key: 'conversations', name: 'Conversations', target: 'conversations', count: conversations.length },
    { key: 'documents', name: 'Documents', target: 'docs', count: documents.length },
    { key: 'links', name: 'Links', target: 'docs', count: resources.length },
    { key: 'roadmap', name: 'Implementation', target: 'roadmap', count: roadmap.length }
  ];
  return <div className="notebook-overview">
    <div className="notebook-overview-top">
      <Atlas title={idea.title} groups={groups} onOpen={onOpen} />
      <section className="notebook-panel notebook-brief">
        <div className="notebook-section-head">
          <h3>The idea</h3>
          <button type="button" className="notebook-text-button" onClick={() => onOpen('core')}>Details <ChevronRight /></button>
        </div>
        {idea.description || idea.problem_statement
          ? <p className="notebook-description">{idea.description || idea.problem_statement}</p>
          : <p className="notebook-muted">No description yet</p>}
        {idea.tags?.length > 0 && <ul className="notebook-tags" aria-label="Tags">{idea.tags.map((tag, index) => <li key={index}>{tag}</li>)}</ul>}
        {references.length > 0 && <div className="notebook-references">
          <h4><Image /> Visual references</h4>
          <ul>{references.slice(0, 3).map(reference => <li key={reference.id}>
            <a href={reference.url} target="_blank" rel="noopener noreferrer">{reference.title}<ArrowUpRight /></a>
          </li>)}</ul>
          {references.length > 3 && <button type="button" className="notebook-text-button" onClick={() => onOpen('docs')}>View all references <ChevronRight /></button>}
        </div>}
      </section>
    </div>
    <div className="notebook-materials">
      <Material icon={ChatCircle} title="Conversations" items={conversations} empty="No saved conversations" onOpen={() => onOpen('conversations')} />
      <Material icon={FileText} title="Documents" items={documents} empty="No saved documents" onOpen={() => onOpen('docs')} />
      <Material icon={LinkSimple} title="Saved links" items={links} empty="No saved links" onOpen={() => onOpen('docs')} links />
    </div>
    <section className="notebook-panel notebook-plan">
      <div className="notebook-section-head">
        <h3><ListChecks /> Implementation</h3>
        <button type="button" className="notebook-text-button" onClick={() => onOpen('roadmap')}>Open plan <ChevronRight /></button>
      </div>
      {roadmap.length ? <>
        <div className="notebook-progress">
          <progress aria-label="Implementation progress" value={completed} max={roadmap.length} />
          <span>{completed} of {roadmap.length} complete</span>
        </div>
        <ul>{roadmap.slice(0, 4).map(item => {
          const Icon = item.status === 'completed' ? CheckCircle : item.status === 'in_progress' ? CircleDashed : Circle;
          const status = item.status === 'completed' ? 'Completed' : item.status === 'in_progress' ? 'In progress' : 'Planned';
          return <li key={item.id} data-status={item.status}><Icon /><span>{item.title}</span><small>{status}</small></li>;
        })}</ul>
      </> : <p className="notebook-muted">No implementation steps yet</p>}
    </section>
  </div>;
}
