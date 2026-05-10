declare module "react-native-tcp-socket" {
  type SocketEvent = "connect" | "data" | "error" | "close" | "timeout";

  type Socket = {
    write: (data: string) => void;
    destroy: () => void;
    setTimeout: (timeout: number) => void;
    on: (event: SocketEvent, listener: (...args: any[]) => void) => Socket;
    once: (event: SocketEvent, listener: (...args: any[]) => void) => Socket;
  };

  type ConnectionOptions = {
    host: string;
    port: number;
    tls?: boolean;
    timeout?: number;
  };

  const TcpSocket: {
    createConnection: (options: ConnectionOptions, connectionListener?: () => void) => Socket;
  };

  export default TcpSocket;
}