import { redirect } from "next/navigation";

/** Tasks folded into Focus on 2026-12-13: the list is Focus › All. Old links
 *  (bookmarks, ⌘K history, `?task=` deep links) land there. */
export default async function TasksRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const task = (await searchParams).task;
  const id = Array.isArray(task) ? task[0] : task;
  redirect(
    id ? `/focus?view=all&task=${encodeURIComponent(id)}` : "/focus?view=all"
  );
}
