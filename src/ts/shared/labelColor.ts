export const rgbOf = (color: string) => {
  const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return rgb ? `${rgb[1]} ${rgb[2]} ${rgb[3]}` : '';
};

const FALLBACK_COLOR = '95 99 104';

export const labelLook = (color: string | undefined, dark: boolean) => {
  const rawBGColors = (color ?? FALLBACK_COLOR).split(' ').map(Number);
  const white = (rawBGColors[0] * 299 + rawBGColors[1] * 587 + rawBGColors[2] * 114) / 1000 < 150;
  return { rawBGColors, textColor: white ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)', darkerBg: dark ? !white : white };
};
