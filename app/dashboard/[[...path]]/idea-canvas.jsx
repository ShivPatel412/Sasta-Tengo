
'use client';

import { useEffect, useState } from 'react';
import { adminApi } from '../../../lib/dashboard-client.mjs';
import './idea-canvas.css';

const statuses = { planned: 'Planned', in_progress: 'In progress', completed: 'Completed' };
const canvasPolicy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src blob:; worker-src blob:; base-uri \'none\'; form-action \'none\'">';

export default function IdeaCanvas({ idea, roadmap, onOpenPlan }) {
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const completed = roadmap.filter(step => step.status === 'completed').length;

  useEffect(() => {
    const controller = new AbortController();
    adminApi('ideas/canvas', { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setHtml(data.html.replace('<head>', '<head>' + canvasPolicy));
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [attempt]);

  return <section className="idea-canvas" aria-label="Idea implementation canvas">
    <div className="idea-canvas-viewer">
      <h3>Notebook architecture</h3>
      {html ? <iframe title="Archify notebook architecture" sandbox="allow-scripts allow-downloads" srcDoc={html} /> :
        error ? <div role="alert" className="idea-canvas-note">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry canvas</button>
        </div> : <p role="status" className="idea-canvas-note">Loading architecture…</p>}
    </div>
    <section className="idea-canvas-details" aria-labelledby="idea-canvas-heading">
      <h3 id="idea-canvas-heading">Implementation</h3>
      <p className="idea-canvas-title">{idea.title}</p>
      {roadmap.length ? <>
        <progress aria-label="Selected idea implementation progress" value={completed} max={roadmap.length} />
        <p className="idea-canvas-note">{completed} of {roadmap.length} complete</p>
        <ul className="idea-canvas-steps">
          {roadmap.map(step => <li key={step.id}>
            <strong>{step.title}</strong>
            <span data-status={step.status}>{statuses[step.status] || 'Unknown'}</span>
            {(step.description || step.acceptance_criteria || step.due_date) && <details>
              <summary>Step details</summary>
              {step.description && <p>{step.description}</p>}
              {step.acceptance_criteria && <p><strong>Acceptance criteria</strong><br />{step.acceptance_criteria}</p>}
              {step.due_date && <p>Due <time dateTime={step.due_date}>{step.due_date}</time></p>}
            </details>}
          </li>)}
        </ul>
      </> : <p className="idea-canvas-note">No implementation steps yet</p>}
      <button type="button" className="button secondary" onClick={onOpenPlan}>Open implementation plan</button>
    </section>
  </section>;
}
