import { CSSVariableGenerator } from '@/lib/theme/cssGenerator';
import { requireTheme } from '@/lib/theme/definition';
import darkTheme from '@/lib/theme/themes/openchamber-dark.json';
import lightTheme from '@/lib/theme/themes/openchamber-light.json';

const dark = requireTheme(darkTheme);
const light = requireTheme(lightTheme);
const generator = new CSSVariableGenerator();
export const primaryColor = (useLight: boolean) => (useLight ? light : dark).colors.primary.base;

export function applyTheme(useLight: boolean, accent: string) {
  const theme = useLight ? light : dark;
  const primary = /^#[a-f0-9]{6}$/i.test(accent) ? { ...theme.colors.primary, base:accent } : theme.colors.primary;
  generator.apply({ ...theme, colors: { ...theme.colors, primary } });
  document.documentElement.style.colorScheme = theme.metadata.variant;
}
