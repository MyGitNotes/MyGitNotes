import { closestCenter, type CollisionDetection, pointerWithin } from '@dnd-kit/core';
import { type CompilationItem, isFileItem } from '@mygitnotes/core/compilation';

/** The derived folder headings are separators, not drop targets. Members can only drop within their own chapter. */
export function dragChapters(items: readonly CompilationItem[], grouped: boolean): Map<string, string> {
  const chapters = new Map<string, string>();
  if (!grouped) return chapters;
  let chapter = '';
  for (const item of items) {
    if (item.kind === 'heading') chapter = item.id;
    else chapters.set(item.id, chapter);
  }
  return chapters;
}

/** Move relative to the target in the complete order, not the (possibly paged) list visible during the drag. */
export function dynamicOrderAfterDrop(items: readonly CompilationItem[], grouped: boolean, active: string, over: string): string[] | undefined {
  const members = items.filter(isFileItem);
  const from = members.findIndex(item => item.id === active), to = members.findIndex(item => item.id === over);
  if (from < 0 || to < 0 || from === to) return;
  const chapters = dragChapters(items, grouped);
  if (chapters.get(active) !== chapters.get(over)) return;
  const [moved] = members.splice(from, 1);
  members.splice(to, 0, moved);
  return members.map(item => item.path);
}

export const screenCollision: CollisionDetection = args => {
  const candidates = { ...args, droppableContainers: args.droppableContainers.filter(container => container.data.current?.chapterId === args.active.data.current?.chapterId) };
  if (!args.pointerCoordinates) return closestCenter({ ...candidates, droppableContainers: candidates.droppableContainers.filter(container => !String(container.id).startsWith('lane:') || container.data.current?.empty) });
  const hits = pointerWithin(candidates);
  const cards = hits.filter(hit => !String(hit.id).startsWith('lane:'));
  return cards.length ? cards : hits;
};
