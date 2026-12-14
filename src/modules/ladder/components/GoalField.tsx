"use client";

import { useEffect, useState } from "react";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TaskFormFieldProps } from "@/components/tasks/lens";

/**
 * The task dialog's Goal field: links the task to a goal in the running
 * block. Drawn only while Stats' Tasks lens is live, so the dialog itself
 * never asks whether Stats is on.
 */
export function GoalField({ open, goalId, onGoalChange }: TaskFormFieldProps) {
  const [goals, setGoals] = useState<{ id: string; title: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/sigwald/goals")
      .then((res) => (res.ok ? res.json() : []))
      .then((json: { id: string; title: string }[]) => {
        if (!cancelled) setGoals(json);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (goals.length === 0 && !goalId) return null;
  return (
    <div>
      <Label htmlFor="goal">Goal</Label>
      <Select
        value={goalId || "none"}
        onValueChange={(value) => onGoalChange(value === "none" ? null : value)}
      >
        <SelectTrigger>
          <SelectValue placeholder="No Goal" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No Goal</SelectItem>
          {goals.map((goal) => (
            <SelectItem key={goal.id} value={goal.id}>
              {goal.title}
            </SelectItem>
          ))}
          {goalId && !goals.some((g) => g.id === goalId) ? (
            <SelectItem value={goalId}>Linked goal (past season)</SelectItem>
          ) : null}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        Goal-linked tasks rank higher this season
      </p>
    </div>
  );
}
