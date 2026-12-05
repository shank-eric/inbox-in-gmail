// the navigation api isn't in typescript's dom lib yet; chrome has it (102+), and its events reach content scripts
declare global {
  interface Window {
    navigation?: EventTarget;
  }
}

// outlook is one page app: switching mail, calendar or a folder changes the path without a page load
export const onRouteChange = (callback: (pathname: string) => void) => {
  let lastPathname = document.location.pathname;
  const check = () => {
    const { pathname } = document.location;
    if (pathname !== lastPathname) {
      lastPathname = pathname;
      callback(pathname);
    }
  };
  window.navigation?.addEventListener('currententrychange', check);
  window.addEventListener('popstate', check);
};
