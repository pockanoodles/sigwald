"use client";

import { useEffect, useState } from "react";

import { toast } from "sonner";

import { UrlAsk } from "@/components/navigation/UrlAsk";
import { TaskList } from "@/components/tasks/TaskList";
import { useTasksLenses } from "@/components/tasks/use-tasks-lenses";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

import { useProjectStore } from "@/store/project";
import { useTaskStore } from "@/store/task";
import { useTaskModalStore } from "@/store/taskModal";

import { Task, TaskStatus } from "@/types/task";

/**
 * Focus › All: every task on one sheet. It was the Tasks page until
 * 2026-12-13; Focus › Now says what to do next, the calendar says when, and
 * this is the whole list. Editing opens the one task pane (TaskModalHost).
 */
export function FocusAll() {
  const {
    tasks,
    loading,
    error,
    fetchTasks,
    fetchTags,
    patchTask,
    createSubtask,
    deleteTask,
  } = useTaskStore();
  const { fetchProjects } = useProjectStore();
  // What the modules add to the page: Ladder's goal tabs along the bottom.
  const lenses = useTasksLenses();
  const openEdit = useTaskModalStore((s) => s.openEdit);

  // A task asked for by the top bar's search (?task=…), resolved once this
  // visit's fetch is in: a list from an earlier visit may not have it yet.
  const [fetched, setFetched] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string } | null>(null);

  // Fetch tasks, tags and projects on mount
  useEffect(() => {
    void fetchTasks().finally(() => setFetched(true));
    fetchTags();
    fetchProjects();
  }, [fetchTasks, fetchTags, fetchProjects]);

  useEffect(() => {
    if (!asked || !fetched) return;
    setAsked(null);
    const task = tasks.find((t) => t.id === asked);
    if (!task) {
      toast.error("That task isn't in your list any more");
    } else {
      setReveal({ id: task.id });
    }
  }, [asked, fetched, tasks]);

  /** Asks first; says whether it deleted. */
  const handleDeleteTask = async (taskId: string): Promise<boolean> => {
    if (!confirm("Are you sure you want to delete this task?")) return false;
    await deleteTask(taskId);
    await fetchTasks();
    await fetchProjects();
    return true;
  };

  const handleStatusChange = async (taskId: string, status: TaskStatus) => {
    try {
      await patchTask(taskId, { status });
    } catch {
      toast.error("Failed to update task");
    }
  };

  const handleInlineEdit = async (task: Task & { goalId?: string | null }) => {
    // goalLinks is a relation (display-only); the Goal cell edits it through
    // the API's single-goal `goalId` setter instead.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, tags, createdAt, updatedAt, project, goalLinks, ...updates } =
      task;
    try {
      await patchTask(id, updates);
    } catch {
      toast.error("Failed to update task", {
        description: "Please try again later.",
      });
    }
  };

  const handleCreateSubtask = async (parentId: string, title: string) => {
    try {
      await createSubtask(parentId, title);
    } catch {
      toast.error("Failed to add subtask");
      throw new Error("Failed to add subtask");
    }
  };

  return (
    // A module's tabs run along the bottom as a sheet-tab strip at every
    // width (Ladder: one per top goal).
    <div className="flex h-full flex-col">
      <div className="flex flex-1 flex-col overflow-hidden" data-task-page>
        {error && (
          <Alert variant="destructive" className="m-4 mb-0">
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <TaskList
            tasks={tasks}
            onEdit={openEdit}
            onDelete={handleDeleteTask}
            onStatusChange={handleStatusChange}
            onInlineEdit={handleInlineEdit}
            onCreateSubtask={handleCreateSubtask}
            reveal={reveal}
          />
        </div>

        <UrlAsk names={["task"]} onAsk={({ task }) => setAsked(task)} />

        {/* Only a first load with nothing to show yet gets the spinner. The
            refetch on every visit (and each save) runs under the sheet that's
            already drawn; covering it flashed the page on every switch to All. */}
        {loading && tasks.length === 0 && (
          <div className="fixed inset-0 flex items-center justify-center bg-background/80 backdrop-blur-sm">
            <div className="border bg-background p-4">
              <LoadingSpinner size="lg" />
            </div>
          </div>
        )}
      </div>

      {lenses.map((lens, i) => (lens.Tabs ? <lens.Tabs key={i} /> : null))}
    </div>
  );
}
