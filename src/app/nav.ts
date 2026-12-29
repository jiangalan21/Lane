/** The three swipeable tabs, left to right. + sits between Collection and Profile but isn't a page you swipe to. */
export const TAB_PATHS = ['/', '/collection', '/profile'] as const;

export const tabIndex = (pathname: string) => TAB_PATHS.indexOf(pathname as (typeof TAB_PATHS)[number]);

/**
 * Set just before an in-app Back button goes back. A "back" without it came
 * from the phone itself (the iPhone edge swipe or Android's back gesture),
 * which already animated the old page away: animating it again in the app is
 * what made the exhibit flash before Tonight came back.
 */
let backFromButton = false;
export const markButtonBack = () => {
  backFromButton = true;
};
export const takeButtonBack = () => {
  const was = backFromButton;
  backFromButton = false;
  return was;
};

/** Where each page was scrolled to, so going back lands where you left off. */
export const scrollMemory = new Map<string, number>();
