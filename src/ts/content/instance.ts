// Gmail's loading page calls document.open(), and Chrome can then inject the content script a second time while the
// first copy's listeners live on. Each copy stamps <html> with its own token; a copy that finds another token there is
// the older one and stops.
const INSTANCE_ATTR = 'data-inbox-instance';
const token = Math.random().toString(36).slice(2);
let retired = false;

export const claimInstance = () => {
  const html = document.documentElement;
  if (html && !html.hasAttribute(INSTANCE_ATTR)) {
    html.setAttribute(INSTANCE_ATTR, token);
  }
};

export const isActiveInstance = () => {
  if (!retired) {
    const stamp = document.documentElement?.getAttribute(INSTANCE_ATTR);
    retired = !!stamp && stamp !== token;
  }
  return !retired;
};
