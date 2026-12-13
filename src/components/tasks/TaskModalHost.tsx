"use client";

import { useEffect } from "react";

import { toast } from "sonner";

import { TaskModal } from "@/components/tasks/TaskModal";

import { useProjectStore } from "@/store/project";
import { useTaskStore } from "@/store/task";
import { useTaskModalStore } from "@/store/taskModal";

import type { NewTask } from "@/types/task";

/**
 * The one task editor. It is mounted once, in the app layout, so Focus, the
 * calendar's four views and ⌘K all open the same pane through
 * `useTaskModalStore` instead of each page carrying its own copy with its own
 * save and delete rules.
 */
export function TaskModalHost() {
  const { isOpen, editingTask, initialGoalId, close } = useTaskModalStore();
  const tags = useTaskStore((s) => s.tags);
  // Tags are only needed once the pane opens, from whichever page opened it.
  useEffect(() => {
    if (isOpen) void useTaskStore.getState().fetchTags();
  }, [isOpen]);

  const refresh = async () => {
    const { fetchTasks } = useTaskStore.getState();
    await Promise.all([
      fetchTasks(),
      useProjectStore.getState().fetchProjects(),
    ]);
  };

  const onSave = async (task: NewTask) => {
    const { createTask, updateTask } = useTaskStore.getState();
    if (editingTask) {
      await updateTask(editingTask.id, task);
    } else {
      await createTask(task);
    }
    await refresh();
  };

  const onDelete = async (id: string) => {
    if (!confirm("Delete this task?")) return;
    try {
      await useTaskStore.getState().deleteTask(id);
      close();
      await refresh();
    } catch {
      toast.error("Couldn't delete the task");
    }
  };

  const onCreateTag = async (name: string, color?: string) => {
    const { createTag, fetchTags } = useTaskStore.getState();
    const tag = await createTag({ name, color });
    await fetchTags();
    return tag;
  };

  return (
    <TaskModal
      isOpen={isOpen}
      onClose={close}
      onSave={onSave}
      task={editingTask}
      tags={tags}
      onCreateTag={onCreateTag}
      initialGoalId={initialGoalId}
      onDelete={onDelete}
    />
  );
}
