import { closestCorners, DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, TouchSensor, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, EllipsisVertical, MessageSquare, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { labels, TaskStatus, type Board, type MoveTask, type SprintList, type Task } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button, IconButton } from '@/components/ui/button';
import { Avatar, Loaded, Skeleton } from '@/components/ui/display';
import { Select } from '@/components/ui/field';
import { Menu } from '@/components/ui/overlay';
import { memberOptions, useMembers, workers } from '@/features/people';
import { useProject } from '@/features/projects/context';
import { api, query, useGet, useSend } from '@/lib/api';
import { formatDay } from '@/lib/format';
import { Priority, TypeIcon } from './parts';
import { NewTaskDialog } from './task-form';

type Columns = Record<TaskStatus, string[]>;

/** The pointer decides; between cards, and for the keyboard, the nearest corners do. */
const collisions: CollisionDetection = (args) => {
  const under = pointerWithin(args);
  return under.length ? under : closestCorners(args);
};

export function ProjectBoard() {
  const { at, can } = useWorkspace();
  const project = useProject();
  const client = useQueryClient();
  const members = workers(useMembers());
  const [assigneeId, setAssignee] = useState('');
  const [sprintId, setSprint] = useState('');
  const [visible, setVisible] = useState<TaskStatus>('TODO');
  const [creating, setCreating] = useState<TaskStatus | null>(null);
  const [drag, setDrag] = useState<{ id: string; columns: Columns } | null>(null);
  const sprints = useGet<SprintList>(at(`/sprints${query({ projectId: project.id, state: 'PLANNED,ACTIVE' })}`)).data?.items ?? [];
  const path = at(`/board${query({ projectId: project.id, assigneeId, sprintId })}`);
  const board = useGet<Board>(path);
  const editable = can('MEMBER') && !project.archivedAt;

  const byId = useMemo(() => new Map(board.data?.columns.flatMap((c) => c.tasks).map((t) => [t.id, t])), [board.data]);
  const saved = useMemo(() => Object.fromEntries(TaskStatus.options.map((s) => [s, board.data?.columns.find((c) => c.status === s)?.tasks.map((t) => t.id) ?? []])) as Columns, [board.data]);
  const columns = drag?.columns ?? saved;
  const columnOf = (id: string, all: Columns) => (id in all ? (id as TaskStatus) : TaskStatus.options.find((s) => all[s].includes(id)));

  const send = useSend(({ id, ...body }: MoveTask & { id: string }) => api<Task>('POST', at(`/tasks/${id}/move`), body));
  /** The card moves at once. If the server refuses, the board reloads and the card returns. */
  const move = (task: Task, status: TaskStatus, order: string[]) => {
    const afterTaskId = order[order.indexOf(task.id) - 1] ?? null;
    void client.cancelQueries({ queryKey: [path] });
    client.setQueryData<Board>([path], (old) => old && {
      columns: old.columns.map((c) => {
        const difference = (c.status === status ? 1 : 0) - (c.status === task.status ? 1 : 0);
        if (c.status !== status) return { ...c, total: c.total + difference, tasks: c.tasks.filter((t) => t.id !== task.id) };
        return { ...c, total: c.total + difference, tasks: order.map((id) => (id === task.id ? { ...task, status } : byId.get(id)!)) };
      }),
    });
    send.mutate({ id: task.id, status, afterTaskId, version: task.version }, { onError: () => void client.invalidateQueries({ queryKey: [path] }) });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !drag) return;
    const from = columnOf(String(active.id), drag.columns);
    const to = columnOf(String(over.id), drag.columns);
    if (!from || !to || from === to) return;
    const target = drag.columns[to];
    const at = target.indexOf(String(over.id));
    // Below the middle of the card under the pointer means after it.
    const below = at >= 0 && (active.rect.current.translated?.top ?? 0) > over.rect.top + over.rect.height / 2;
    const index = at < 0 ? target.length : at + (below ? 1 : 0);
    setDrag({ ...drag, columns: { ...drag.columns, [from]: drag.columns[from].filter((id) => id !== active.id), [to]: target.toSpliced(index, 0, String(active.id)) } });
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const task = byId.get(id);
    const status = drag && columnOf(id, drag.columns);
    if (over && task && status) {
      const list = drag.columns[status];
      const target = list.indexOf(String(over.id));
      const order = target < 0 ? list : arrayMove(list, list.indexOf(id), target);
      if (status !== task.status || order.join() !== saved[status].join()) move(task, status, order);
    }
    setDrag(null);
  };
  const dragged = drag && byId.get(drag.id);
  const name = (id: string | number) => byId.get(String(id))?.title ?? '';
  const place = (id: string | number) => labels.taskStatus[columnOf(String(id), columns) ?? 'BACKLOG'];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="w-full md:hidden"><Select label="Column" hideLabel value={visible} onChange={(e) => setVisible(e.target.value as TaskStatus)} options={(board.data?.columns ?? []).map((c) => [c.status, `${labels.taskStatus[c.status]} (${c.total})`])} /></div>
        <Select label="Assignee" hideLabel className="!w-auto" value={assigneeId} onChange={(e) => setAssignee(e.target.value)} options={[['', 'Anyone'], ['me', 'Assigned to me'], ['none', 'Unassigned'], ...memberOptions(members)]} />
        <Select label="Sprint" hideLabel className="!w-auto" value={sprintId} onChange={(e) => setSprint(e.target.value)} options={[['', 'All tasks'], ['none', 'Not in a sprint'], ...sprints.map((s) => [s.id, s.name] as const)]} />
        {editable && <Button variant="primary" icon={Plus} className="ml-auto" onClick={() => setCreating('BACKLOG')}>New task</Button>}
      </div>
      <Loaded query={board} loading={<div role="status" aria-label="Loading" className="flex gap-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-96 w-72 rounded-card" />)}</div>}>
        {(data) => (
          <DndContext sensors={sensors} collisionDetection={collisions} onDragStart={({ active }) => setDrag({ id: String(active.id), columns: saved })} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setDrag(null)}
            accessibility={{
              screenReaderInstructions: { draggable: 'Press Space to pick up the card, use the arrow keys to move it, and Space to put it down. Escape cancels. The card menu also moves it.' },
              announcements: {
                onDragStart: ({ active }) => `Picked up ${name(active.id)}`, onDragOver: ({ active, over }) => (over ? `${name(active.id)} is in ${place(over.id)}` : undefined),
                onDragEnd: ({ active }) => `${name(active.id)} put down in ${place(active.id)}`, onDragCancel: ({ active }) => `Move canceled. ${name(active.id)} is back where it was`,
              },
            }}>
            <div className="flex items-start gap-4 pb-3 md:overflow-x-auto" tabIndex={0} role="group" aria-label="Board columns">
              {data.columns.map((c) => (
                <ColumnView key={c.status} status={c.status} total={c.total} loaded={c.tasks.length} ids={columns[c.status]} hidden={c.status !== visible} onAdd={editable ? () => setCreating(c.status) : undefined}>
                  {columns[c.status].map((id, index) => {
                    const task = byId.get(id);
                    return task && (
                      <Card key={id} task={task} editable={editable} onMove={(status) => move(task, status, status === task.status ? saved[status] : [...saved[status], id])}
                        onStep={(step) => { const target = index + step; if (target >= 0 && target < saved[c.status].length) move(task, c.status, arrayMove(saved[c.status], index, target)); }} />
                    );
                  })}
                </ColumnView>
              ))}
            </div>
            <DragOverlay>{dragged && <div className="rounded-control bg-raised p-3 shadow-[0_12px_32px_#060a1399] ring-1 ring-primary"><CardBody task={dragged} /></div>}</DragOverlay>
          </DndContext>
        )}
      </Loaded>
      {creating && <NewTaskDialog initial={{ projectId: project.id, status: creating, sprintId: sprintId === 'none' ? '' : sprintId }} onClose={() => setCreating(null)} />}
    </>
  );
}

function ColumnView({ status, total, loaded, ids, hidden, onAdd, children }: { status: TaskStatus; total: number; loaded: number; ids: string[]; hidden: boolean; onAdd?: () => void; children: React.ReactNode }) {
  const { to } = useWorkspace();
  const project = useProject();
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section aria-label={labels.taskStatus[status]} className={`${hidden ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col rounded-card bg-sidebar md:w-72`}>
      <header className="flex h-11 items-center gap-2 pr-1.5 pl-4">
        <h2 className="text-sm">{labels.taskStatus[status]}</h2>
        <span className="text-[13px] text-muted tabular-nums">{total}</span>
        {onAdd && <IconButton icon={Plus} label={`New task in ${labels.taskStatus[status]}`} className="ml-auto !size-8" onClick={onAdd} />}
      </header>
      <div ref={setNodeRef} className={`min-h-24 flex-1 rounded-b-card px-2 pb-2 transition-colors duration-150 md:max-h-[calc(100dvh-330px)] md:min-h-60 md:overflow-y-auto ${isOver ? 'bg-raised/40' : ''}`}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}><ul className="space-y-2">{children}</ul></SortableContext>
        {total > loaded && <Link to={to(`/projects/${project.key}/tasks${query({ status })}`)} className="mt-2 block rounded-control px-2 py-2 text-center text-[13px] text-muted hover:bg-raised hover:text-text">{total - loaded} more in the task list</Link>}
      </div>
    </section>
  );
}

function CardBody({ task }: { task: Task }) {
  const { to } = useWorkspace();
  return (
    <>
      <div className="flex items-center gap-2 pr-7 text-[13px] text-muted"><TypeIcon type={task.type} /><span className="tabular-nums">{task.key}</span></div>
      <Link to={to(`/tasks/${task.key}`)} className="mt-1.5 block font-medium break-words hover:text-primary" draggable={false}>{task.title}</Link>
      <div className="mt-2.5 flex items-center gap-3 text-[13px] text-muted">
        <Priority value={task.priority} compact />
        {task.estimate !== null && <span title="Estimate" className="tabular-nums">{task.estimate} pt</span>}
        {task.dueDate && <span className={`inline-flex items-center gap-1 ${task.overdue ? 'text-danger' : ''}`}><CalendarDays className="size-3.5" aria-hidden />{formatDay(task.dueDate)}{task.overdue && <span className="sr-only"> overdue</span>}</span>}
        {task.commentCount > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" aria-hidden />{task.commentCount}<span className="sr-only"> comments</span></span>}
        {task.assignee && <span className="ml-auto"><Avatar name={task.assignee.name} /><span className="sr-only">Assigned to {task.assignee.name}</span></span>}
      </div>
    </>
  );
}

function Card({ task, editable, onMove, onStep }: { task: Task; editable: boolean; onMove: (status: TaskStatus) => void; onStep: (step: -1 | 1) => void }) {
  const { setNodeRef, transform, transition, isDragging, listeners, attributes } = useSortable({ id: task.id, disabled: !editable });
  return (
    <li ref={setNodeRef} style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={`relative rounded-control bg-card p-3 ${isDragging ? 'opacity-40' : 'hover:bg-raised'} ${editable ? 'cursor-grab touch-manipulation' : ''}`}
      {...(editable ? listeners : {})}>
      <CardBody task={task} />
      {editable && (
        // The card listens for drags, so events of its own controls stay inside them.
        <span className="absolute top-1 right-1 flex" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (!(e.target as HTMLElement).dataset.drag) e.stopPropagation(); }}>
          <button type="button" data-drag="true" {...attributes} role="button" aria-roledescription="draggable card" aria-label={`Move ${task.key} with the keyboard`} className="sr-only rounded px-1.5 text-xs focus:not-sr-only focus:bg-raised focus:leading-8">Space to move</button>
          <Menu icon={EllipsisVertical} label={`Move ${task.key}`} className="!size-8" items={[
            ...TaskStatus.options.filter((s) => s !== task.status).map((s) => ({ label: `Move to ${labels.taskStatus[s]}`, onSelect: () => onMove(s) })),
            { label: 'Move up', onSelect: () => onStep(-1) }, { label: 'Move down', onSelect: () => onStep(1) },
          ]} />
        </span>
      )}
    </li>
  );
}
