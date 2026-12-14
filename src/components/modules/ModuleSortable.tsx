"use client";

import {
  type PointerEventHandler,
  type ReactNode,
  createContext,
  useContext,
} from "react";

import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  type SortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { MdDragIndicator } from "react-icons/md";

import { cn } from "@/lib/utils";

import { moveInOrder } from "@/modules";
import type { ModuleId, ModuleManifest } from "@/modules/types";

/**
 * Drag and drop for the modules page, shared by the grid and the list. A
 * pointer drags the whole card or row (after a few pixels, so a click still
 * opens it); the keyboard drags by the grip: Space picks a module up, the
 * arrows move it, Space drops it and Escape puts it back.
 */
export function ModuleSortable({
  modules,
  strategy,
  disabled,
  onReorder,
  children,
}: {
  modules: readonly ModuleManifest[];
  strategy: SortingStrategy;
  disabled: boolean;
  onReorder: (ids: ModuleId[]) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const ids = modules.map((m) => m.id);
  const nameOf = (id: unknown) =>
    modules.find((m) => m.id === id)?.name ?? "Module";
  const placeOf = (id: unknown) => ids.indexOf(id as ModuleId) + 1;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    onReorder(
      moveInOrder(ids, ids.indexOf(active.id as ModuleId), ids.indexOf(over.id as ModuleId))
    );
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            "Press Space to pick up the module. Use the arrow keys to move it, Space to drop it, Escape to cancel.",
        },
        announcements: {
          onDragStart: ({ active }) =>
            `Picked up ${nameOf(active.id)}, place ${placeOf(active.id)} of ${ids.length}.`,
          onDragOver: ({ active, over }) =>
            over
              ? `${nameOf(active.id)} is over place ${placeOf(over.id)} of ${ids.length}.`
              : `${nameOf(active.id)} isn't over a place.`,
          onDragEnd: ({ active, over }) =>
            over
              ? `Dropped ${nameOf(active.id)} at place ${placeOf(over.id)} of ${ids.length}.`
              : `Dropped ${nameOf(active.id)} where it was.`,
          onDragCancel: ({ active }) =>
            `Put ${nameOf(active.id)} back where it was.`,
        },
      }}
    >
      <SortableContext items={ids} strategy={strategy} disabled={disabled}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

interface Handle {
  ref: (el: HTMLElement | null) => void;
  props: Record<string, unknown>;
  dragging: boolean;
}

const HandleContext = createContext<Handle | null>(null);

/**
 * One draggable module. `as` is the element it renders (a grid cell's div or
 * a list's li); its pointer drag starts anywhere on it, its keyboard drag
 * only on the grip inside, so Enter on the card still opens it.
 */
export function SortableModule({
  id,
  as: Tag = "div",
  className,
  children,
}: {
  id: ModuleId;
  as?: "div" | "li";
  className?: string;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return (
    <HandleContext.Provider
      value={{
        ref: setActivatorNodeRef,
        props: { ...attributes, onKeyDown: listeners?.onKeyDown },
        dragging: isDragging,
      }}
    >
      <Tag
        ref={setNodeRef}
        onPointerDown={listeners?.onPointerDown as PointerEventHandler | undefined}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn(
          className,
          isDragging && "relative z-20 opacity-90 shadow-lg"
        )}
      >
        {children}
      </Tag>
    </HandleContext.Provider>
  );
}

/** The grip: the keyboard's way to move a module, and a sign that it moves. */
export function DragGrip({ label, className }: { label: string; className?: string }) {
  const handle = useContext(HandleContext);
  if (!handle) return null;
  return (
    <button
      type="button"
      ref={handle.ref}
      {...handle.props}
      aria-label={`Move ${label}`}
      title="Drag to reorder"
      className={cn(
        "flex h-7 w-6 flex-none touch-none items-center justify-center rounded text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--er-accent)]",
        handle.dragging ? "cursor-grabbing" : "cursor-grab",
        className
      )}
    >
      <MdDragIndicator className="h-4 w-4" aria-hidden />
    </button>
  );
}
