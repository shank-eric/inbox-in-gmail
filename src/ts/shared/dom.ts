type Child = Node | string | null | undefined | false;

// Builds an element from text nodes, never parsed HTML, so mail text (sender names, subjects, label titles) can't inject markup
export const el = (tag: string, attrs: Record<string, string> = {}, ...children: Child[]) => {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
  children.forEach(child => {
    if (child) {
      node.append(child);
    }
  });
  return node;
};

// Replaces an element's children only when its text changes, so the observers watching the row don't fire on every pass
export const replaceChildrenIfChanged = (parent: Element | null | undefined, children: Child[]) => {
  if (!parent) {
    return;
  }
  const next = el('div', {}, ...children);
  if (parent.innerHTML !== next.innerHTML) {
    parent.replaceChildren(...Array.from(next.childNodes));
  }
};
