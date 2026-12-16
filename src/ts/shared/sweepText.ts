export type SweepWords = { count: number; stays: number; stayLabel: string; marksRead: boolean };

const staysPart = ({ stays, stayLabel }: SweepWords, past: boolean) => (stays ? ` · ${stays} ${stayLabel} ${past ? 'stayed' : stays === 1 ? 'stays' : 'stay'}` : '');

export const sweepTooltip = (words: SweepWords, canDelete = true) =>
  `${words.count ? `Archive ${words.count}` : 'Nothing to archive'}${staysPart(words, false)}${words.count && words.marksRead ? ' · marks read' : ''}${words.count && canDelete ? ' · Shift-click to delete' : ''}`;

export const sweepResult = (words: SweepWords, deleted = false) =>
  `${words.count ? `${deleted ? 'Deleted' : 'Archived'} ${words.count}` : `Nothing to ${deleted ? 'delete' : 'archive'}`}${staysPart(words, true)}${words.count && words.marksRead ? ' · marked read' : ''}`;
