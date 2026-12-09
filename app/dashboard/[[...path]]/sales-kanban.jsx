'use client';

import { useEffect, useMemo, useState } from 'react';
import { adminApi, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel } from '../../../lib/dashboard.mjs';
import { Button, State, Status } from '../ui/primitives';

export const kanbanStages = [
  ['new', 'New'],
  ['contacted', 'Contacted'],
  ['qualified', 'Qualified'],
  ['proposal_sent', 'Proposal sent'],
  ['negotiation', 'Negotiation'],
  ['won', 'Won'],
  ['lost', 'Lost'],
  ['on_hold', 'On hold']
];

const priorityTone = priority =>
  priority === 'urgent' ? 'danger' :
  priority === 'high' ? 'warning' :
  priority === 'low' ? 'neutral' :
  'info';

export function groupCurrencyTotals(rows) {
  const totals = new Map();
  for (const row of rows) {
    if (row.estimated_value === null || row.estimated_value === undefined || row.estimated_value === '') continue;
    const match = String(row.estimated_value).trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!match) continue;
    const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
    const cur = String(row.currency || 'INR').toUpperCase();
    totals.set(cur, (totals.get(cur) || 0n) + cents);
  }
  return [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([currency, cents]) => `${currency} ${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`);
}

export default function SalesKanbanBoard({
  search,
  priority,
  currency = '',
  refresh,
  revision,
  readOnly,
  onSelectLead,
  onEditLead,
  onBoardChanged
}) {
  const [leads, setLeads] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moveError, setMoveError] = useState('');
  const [busyIds, setBusyIds] = useState(() => new Set());
  const [dragOverStage, setDragOverStage] = useState('');
  const [boardReload, setBoardReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setMoveError('');

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          search,
          priority,
          ...(currency ? { currency } : {}),
          page: '1'
        });
        const res = await adminApi(`sales-leads/board?${params}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setLeads(res.data || []);
        setTotal(Number(res.count || 0));
        setHasMore(Boolean(res.hasMore));
        setPage(1);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);

    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, priority, currency, refresh, revision, boardReload]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const params = new URLSearchParams({
        search,
        priority,
        ...(currency ? { currency } : {}),
        page: String(nextPage)
      });
      const res = await adminApi(`sales-leads/board?${params}`);
      setLeads(prev => [
        ...prev,
        ...(res.data || []).filter(item => !prev.some(old => old.id === item.id))
      ]);
      setTotal(Number(res.count || 0));
      setHasMore(Boolean(res.hasMore));
      setPage(nextPage);
    } catch (err) {
      setMoveError(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  async function moveLeadStage(lead, targetStage) {
    if (readOnly || !lead || lead.stage === targetStage || busyIds.has(lead.id)) return;

    const snapshot = leads;
    setMoveError('');
    setBusyIds(prev => new Set(prev).add(lead.id));
    setLeads(prev => prev.map(item => (item.id === lead.id ? { ...item, stage: targetStage } : item)));

    try {
      const updated = await adminApi(
        `sales-leads/${lead.id}/stage`,
        jsonRequest('PATCH', { stage: targetStage, version: Number(lead.version) })
      );
      setLeads(prev => prev.map(item => (
        item.id === lead.id ? { ...item, stage: updated.stage, version: Number(updated.version) } : item
      )));
      onBoardChanged?.();
    } catch (err) {
      // Revert optimistic move on conflict or error.
      setLeads(snapshot);
      setMoveError(`${lead.title}: ${err.message}`);
    } finally {
      setBusyIds(prev => {
        const next = new Set(prev);
        next.delete(lead.id);
        return next;
      });
    }
  }

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const grouped = useMemo(() => {
    const map = new Map(kanbanStages.map(([key]) => [key, []]));
    for (const lead of leads) {
      const col = map.has(lead.stage) ? lead.stage : 'new';
      map.get(col).push(lead);
    }
    return map;
  }, [leads]);

  if (loading) return <State kind="loading">Loading pipeline board…</State>;
  if (error) return <State kind="error">{error}</State>;

  return (
    <div className="sales-kanban-wrap">
      <div className="sales-kanban-meta">
        <span>
          Showing <strong>{leads.length}</strong> of <strong>{total}</strong> leads across 8 stages
        </span>
        {hasMore && (
          <Button disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? 'Loading remaining…' : `Load remaining leads (${total - leads.length})`}
          </Button>
        )}
      </div>

      {moveError && (
        <div className="sales-kanban-alert" role="alert">
          <span>{moveError}</span>
          <Button onClick={() => setBoardReload(v => v + 1)}>Reload board</Button>
        </div>
      )}

      {!leads.length && (
        <State>No matching sales leads on the board.</State>
      )}

      <div
        className="sales-kanban-scroll"
        role="region"
        aria-label="Sales pipeline Kanban board"
        tabIndex={0}
      >
        <div className="sales-kanban-board">
          {kanbanStages.map(([stageKey, stageLabel], colIndex) => {
            const cards = grouped.get(stageKey) || [];
            const currencySummaries = groupCurrencyTotals(cards);
            const isOver = dragOverStage === stageKey;

            return (
              <section
                key={stageKey}
                className={`sales-kanban-col ${isOver ? 'is-drop-target' : ''}`}
                aria-label={`${stageLabel} column`}
                data-stage={stageKey}
                onDragOver={e => {
                  if (!readOnly) {
                    e.preventDefault();
                    if (dragOverStage !== stageKey) setDragOverStage(stageKey);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverStage === stageKey) setDragOverStage('');
                }}
                onDrop={e => {
                  e.preventDefault();
                  setDragOverStage('');
                  if (readOnly) return;
                  const droppedId = e.dataTransfer.getData('text/plain');
                  const lead = leads.find(item => item.id === droppedId);
                  if (lead && lead.stage !== stageKey) {
                    moveLeadStage(lead, stageKey);
                  }
                }}
              >
                <header className="sales-kanban-col-head">
                  <div className="sales-kanban-col-title">
                    <h3>{stageLabel}</h3>
                    <Status tone={stageKey === 'won' ? 'success' : stageKey === 'lost' ? 'danger' : stageKey === 'on_hold' ? 'warning' : 'neutral'}>
                      {cards.length}
                    </Status>
                  </div>
                  <div className="sales-kanban-col-values">
                    {currencySummaries.length ? (
                      currencySummaries.map(text => <small key={text}>{text}</small>)
                    ) : (
                      <small className="su-muted">No estimated value</small>
                    )}
                  </div>
                </header>

                <div className="sales-kanban-cards">
                  {!cards.length ? (
                    <p className="sales-kanban-empty">No leads in this stage.</p>
                  ) : (
                    cards.map(lead => {
                      const isBusy = busyIds.has(lead.id);
                      const isOverdue = Boolean(
                        lead.expected_close_date &&
                        lead.expected_close_date < todayIso &&
                        !['won', 'lost'].includes(lead.stage)
                      );
                      const prevStage = colIndex > 0 ? kanbanStages[colIndex - 1][0] : null;
                      const nextStage = colIndex < kanbanStages.length - 1 ? kanbanStages[colIndex + 1][0] : null;

                      return (
                        <article
                          key={lead.id}
                          className={`sales-kanban-card ${isBusy ? 'is-busy' : ''}`}
                          draggable={!readOnly && !isBusy}
                          onDragStart={e => {
                            e.dataTransfer.setData('text/plain', lead.id);
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onKeyDown={e => {
                            if (readOnly || isBusy || e.target.tagName === 'SELECT') return;
                            if (e.altKey && e.key === 'ArrowLeft' && prevStage) {
                              e.preventDefault();
                              moveLeadStage(lead, prevStage);
                            } else if (e.altKey && e.key === 'ArrowRight' && nextStage) {
                              e.preventDefault();
                              moveLeadStage(lead, nextStage);
                            }
                          }}
                        >
                          <div className="sales-kanban-card-top">
                            <Status tone={priorityTone(lead.priority)}>{lead.priority}</Status>
                            {isOverdue && <Status tone="danger">Overdue</Status>}
                          </div>

                          <button
                            type="button"
                            className="sales-title-btn"
                            onClick={() => onSelectLead(lead.id)}
                          >
                            {lead.title}
                          </button>

                          {lead.category && (
                            <small className="sales-category">{lead.category}</small>
                          )}

                          <div className="sales-kanban-card-meta">
                            <span>
                              {lead.estimated_value === null
                                ? 'Not estimated'
                                : `${lead.currency} ${lead.estimated_value}`}
                            </span>
                            {lead.expected_close_date && (
                              <small>Close: {dateLabel(lead.expected_close_date)}</small>
                            )}
                          </div>

                          <div className="sales-kanban-contact">
                            {lead.contact_id ? (
                              <small>{lead.contact_name || `Contact #${lead.contact_id}`}</small>
                            ) : (
                              <small className="su-muted">Unlinked contact</small>
                            )}
                          </div>

                          <div className="sales-kanban-card-controls">
                            <label className="sales-kanban-select-wrap">
                              <select
                                aria-label={`Move ${lead.title} to stage`}
                                value={lead.stage}
                                disabled={readOnly || isBusy}
                                onChange={e => moveLeadStage(lead, e.target.value)}
                              >
                                {kanbanStages.map(([k, lbl]) => (
                                  <option key={k} value={k}>{lbl}</option>
                                ))}
                              </select>
                            </label>

                            <div className="sales-kanban-kbd-moves">
                              <button
                                type="button"
                                className="sales-mini-btn"
                                aria-label={`Move ${lead.title} left`}
                                disabled={readOnly || isBusy || !prevStage}
                                onClick={() => prevStage && moveLeadStage(lead, prevStage)}
                              >
                                ←
                              </button>
                              <button
                                type="button"
                                className="sales-mini-btn"
                                aria-label={`Move ${lead.title} right`}
                                disabled={readOnly || isBusy || !nextStage}
                                onClick={() => nextStage && moveLeadStage(lead, nextStage)}
                              >
                                →
                              </button>
                              <button
                                type="button"
                                className="sales-mini-btn"
                                aria-label={`Quick edit ${lead.title}`}
                                disabled={readOnly || isBusy}
                                onClick={() => onEditLead(lead)}
                              >
                                Edit
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
