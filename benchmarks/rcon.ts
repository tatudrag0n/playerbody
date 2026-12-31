import net from 'node:net';

export interface RconOptions {
  host?: string;
  port?: number;
  password: string;
  timeoutMs?: number;
}

export class RconError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RconError';
  }
}

interface Pending {
  resolve: (value: string) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

/** Minimal Source RCON client used only by the benchmark harness. */
export class RconClient {
  #socket: net.Socket;
  #buffer: Buffer = Buffer.alloc(0);
  #nextId = 2;
  #pending = new Map<number, Pending>();
  #timeoutMs: number;
  #closed = false;

  private constructor(socket: net.Socket, timeoutMs: number) {
    this.#socket = socket;
    this.#timeoutMs = timeoutMs;
    socket.on('data', (chunk) => this.#onData(typeof chunk === 'string' ? Buffer.from(chunk) : chunk));
    socket.on('error', (error) => this.#fail(new RconError(`RCON socket error: ${error.message}`)));
    socket.on('close', () => {
      this.#closed = true;
      this.#fail(new RconError('RCON connection closed'));
    });
  }

  static async connect(options: RconOptions): Promise<RconClient> {
    const host = options.host ?? '127.0.0.1';
    const port = options.port ?? 25575;
    const timeoutMs = options.timeoutMs ?? 5000;

    const socket = await new Promise<net.Socket>((resolve, reject) => {
      const candidate = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        candidate.destroy();
        reject(new RconError(`RCON connection timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      candidate.once('connect', () => {
        clearTimeout(timer);
        resolve(candidate);
      });
      candidate.once('error', (error) => {
        clearTimeout(timer);
        reject(new RconError(`Could not connect to RCON at ${host}:${port}: ${error.message}`));
      });
    });

    const client = new RconClient(socket, timeoutMs);
    try {
      await client.#request(1, 3, options.password);
    } catch (error) {
      client.close();
      throw new RconError('RCON authentication failed');
    }
    return client;
  }

  async command(command: string): Promise<string> {
    if (this.#closed) {
      throw new RconError('RCON connection is closed');
    }
    return this.#request(this.#nextId++, 2, command);
  }

  close(): void {
    this.#closed = true;
    this.#socket.destroy();
    this.#fail(new RconError('RCON connection closed'));
  }

  #request(id: number, type: number, payload: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new RconError(`RCON request timed out after ${this.#timeoutMs} ms`));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#socket.write(encodePacket(id, type, payload));
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(new RconError(`Could not write RCON request: ${String(error)}`));
      }
    });
  }

  #onData(chunk: Buffer): void {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    while (this.#buffer.length >= 4) {
      const length = this.#buffer.readInt32LE(0);
      if (length < 10 || length > 1024 * 1024) {
        this.#fail(new RconError(`Invalid RCON packet length: ${length}`));
        return;
      }
      if (this.#buffer.length < 4 + length) {
        return;
      }
      const id = this.#buffer.readInt32LE(4);
      const type = this.#buffer.readInt32LE(8);
      const payload = this.#buffer.subarray(12, 4 + length - 2).toString('utf8');
      this.#buffer = this.#buffer.subarray(4 + length);

      if (id === -1) {
        this.#fail(new RconError('RCON authentication failed'));
        return;
      }
      const pending = this.#pending.get(id);
      if (pending !== undefined) {
        clearTimeout(pending.timer);
        this.#pending.delete(id);
        // Source RCON answers auth with type 2 and commands with type 0. Both
        // carry the payload this client needs, so accept either matching id.
        void type;
        pending.resolve(payload);
      }
    }
  }

  #fail(error: Error): void {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pending.clear();
  }
}

function encodePacket(id: number, type: number, payload: string): Buffer {
  const body = Buffer.from(payload, 'utf8');
  const packet = Buffer.alloc(4 + 4 + 4 + body.length + 2);
  packet.writeInt32LE(packet.length - 4, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  body.copy(packet, 12);
  packet[12 + body.length] = 0;
  packet[13 + body.length] = 0;
  return packet;
}
