const MAX_DELAY_MS = 2 ** 31 - 1;

export const createDueTimer = (refresh: () => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scheduled = Infinity;
  return {
    schedule: (due: Date, now = Date.now()) => {
      if (due.getTime() >= scheduled) {
        return;
      }
      clearTimeout(timer);
      scheduled = due.getTime();
      timer = setTimeout(
        () => {
          scheduled = Infinity;
          refresh();
        },
        Math.min(Math.max(scheduled - now, 0) + 1, MAX_DELAY_MS)
      );
    },
  };
};
