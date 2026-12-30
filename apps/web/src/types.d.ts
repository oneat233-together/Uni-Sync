declare module "yjs" {
  export class Doc {
    getText(name?: string): unknown;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getMap<T = any>(name?: string): any;
    destroy(): void;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const Text: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const Map: any;
}
declare module "y-websocket" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const WebsocketProvider: any;
}
declare module "y-monaco" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const MonacoBinding: any;
}
declare module "jspdf" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const jsPDF: any;
}
