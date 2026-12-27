import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/card';
import { NewTaskDialog } from './task-form';
import { TaskList } from './task-list';

export function TasksPage() {
  const { can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [params] = useSearchParams();
  return (
    <>
      <PageHeader title="Tasks" description="All work in this workspace, across projects." actions={can('MEMBER') && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New task</Button>} />
      <TaskList />
      {creating && <NewTaskDialog initial={params.get('projectId') ? { projectId: params.get('projectId')! } : {}} onClose={() => setCreating(false)} />}
    </>
  );
}
