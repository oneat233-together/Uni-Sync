declare module "ws" {
  export interface WebSocket {
    readyState: number;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    on(event: string, listener: (...args: any[]) => void): void;
  }
}
