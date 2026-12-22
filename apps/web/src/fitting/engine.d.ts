export type Layer = {
  wrap?: number;
  key?: string;
  size: number;
  x: number;
  y: number;
  angle: number;
};
export type Layout = {
  paint: string;
  accent: string;
  number: string;
  art: Record<string, Layer>;
  under: Record<string, Layer>;
};
export type Slot = {
  id: string;
  name: string;
  part: string;
  view: string;
  other?: string;
};
export type Sheet = {
  id: string;
  title: string;
  src: string;
  w: number;
  h: number;
};
export const titles: string[],
  wraps: number[],
  ids: string[],
  slots: Record<string, Slot>,
  palette: Record<string, string>;
export function label(id: string, n: number): string;
export function clean(v: unknown): Layout;
export function preset(n: number, paint?: string): Layout;
export function hydrate(c: Layout): Layout;
export function swatch(id: string, n: number, paint: string): string;
export function coded(id: string, n?: number): boolean;
export interface Viewer {
  view(name: string, id?: string | null, instant?: boolean): void;
  update(state: Layout, zone?: string): void;
  compare(value: boolean, state: Layout): string;
  cover(): string;
  bounds?: { max: number; size: number };
}
export function createViewer(
  container: HTMLElement,
  signal: AbortSignal,
  readOnly?: boolean,
): Promise<Viewer>;
export function makePrint(state: Layout, viewer: Viewer): Promise<Blob>;
export function sheets(viewer: Viewer, c: Layout): Sheet[];
