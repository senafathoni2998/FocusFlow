import type { Translator } from "@/lib/i18n"

type Dragged = { active: { id: string | number }; over?: { id: string | number } | null }

/** What a screen reader is told while a task is dragged. The library only says it in English. */
export const dragWords = (t: Translator) => ({
  screenReaderInstructions: {
    draggable: t(
      "To pick up a draggable item, press the space bar. While dragging, use the arrow keys to move the item. Press space again to drop the item in its new position, or press escape to cancel.",
    ),
  },
  announcements: {
    onDragStart: ({ active }: Dragged) => t("Picked up draggable item {id}.", { id: active.id }),
    onDragOver: ({ active, over }: Dragged) =>
      over
        ? t("Draggable item {id} was moved over droppable area {over}.", { id: active.id, over: over.id })
        : t("Draggable item {id} is no longer over a droppable area.", { id: active.id }),
    onDragEnd: ({ active, over }: Dragged) =>
      over
        ? t("Draggable item {id} was dropped over droppable area {over}", { id: active.id, over: over.id })
        : t("Draggable item {id} was dropped.", { id: active.id }),
    onDragCancel: ({ active }: Dragged) => t("Dragging was cancelled. Draggable item {id} was dropped.", { id: active.id }),
  },
})
