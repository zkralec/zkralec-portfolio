import type { Page } from '../page';

export type Draw = (canvas: HTMLCanvasElement, page: Page) => Promise<void>;
