export type SweepWords = { count: number; stays: number; stayLabel: string; marksRead: boolean };

const stayVerb = (stays: number, past: boolean) => {
  if (past) return 'stayed';
  return stays === 1 ? 'stays' : 'stay';
};

const staysPart = ({ stays, stayLabel }: SweepWords, past: boolean) => (stays ? ` · ${stays} ${stayLabel} ${stayVerb(stays, past)}` : '');

export const sweepTooltip = (words: SweepWords) =>
  `${words.count ? `Archive ${words.count}` : 'Nothing to archive'}${staysPart(words, false)}${words.count && words.marksRead ? ' · marks read' : ''}${words.count ? ' · Shift-click to delete' : ''}`;

export const sweepResult = (words: SweepWords, deleted = false) =>
  `${words.count ? `${deleted ? 'Deleted' : 'Archived'} ${words.count}` : `Nothing to ${deleted ? 'delete' : 'archive'}`}${staysPart(words, true)}${words.count && words.marksRead ? ' · marked read' : ''}`;
