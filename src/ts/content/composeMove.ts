// navigation.ts moves gmail's compose container into the main layout row. Remember where it was
// so the stale-tab cleanup (lifecycle.ts) can put it back.

let moved: { container: Element; parent: Node; nextSibling: Node | null } | undefined;

export const moveCompose = (container: Element, target: Element) => {
  if (!moved && container.parentNode && container.parentNode !== target) {
    moved = { container, parent: container.parentNode, nextSibling: container.nextSibling };
  }
  target.appendChild(container);
};

export const restoreCompose = () => {
  if (!moved) {
    return;
  }
  const { container, parent, nextSibling } = moved;
  moved = undefined;
  if (parent.isConnected) {
    // the old neighbour may have gone since, then the container goes last
    parent.insertBefore(container, nextSibling?.parentNode === parent ? nextSibling : null);
  }
};
