/**
 * Repeating tasks on their way to Completed, from wherever on the page they were sent.
 *
 * Every arrival there is one occurrence done, so until the server has rolled them on
 * they are not to arrive again. Not in a component: a card is drawn anew in every view.
 */
export const rolling = new Set<string>()
