/**
 * Minimal clamd client over TCP (INSTREAM). Scans every upload that does not come from the central
 * team (CLAUDE.md §3). Files are streamed as-is: archives are never extracted here.
 */
import { connect } from 'node:net';

export type ScanResult = { infected: false } | { infected: true; signature: string };

function talk(host: string, port: number, send: (w: (b: Buffer) => void) => void, timeoutMs: number) {
  return new Promise<string>((resolve, reject) => {
    const sock = connect({ host, port });
    const chunks: Buffer[] = [];
    sock.setTimeout(timeoutMs, () => sock.destroy(new Error('clamd timeout')));
    sock.on('connect', () => send((b) => sock.write(b)));
    sock.on('data', (d) => chunks.push(d));
    sock.on('error', reject);
    sock.on('close', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim()));
  });
}

export class ClamAV {
  readonly host: string;
  readonly port: number;
  constructor(host: string, port: number) {
    this.host = host;
    this.port = port;
  }

  async scan(buf: Buffer, timeoutMs = 60_000): Promise<ScanResult> {
    const reply = await talk(
      this.host,
      this.port,
      (write) => {
        write(Buffer.from('zINSTREAM\0'));
        for (let i = 0; i < buf.length; i += 64 * 1024) {
          const chunk = buf.subarray(i, i + 64 * 1024);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.length);
          write(len);
          write(chunk);
        }
        write(Buffer.alloc(4)); // zero-length chunk ends the stream
      },
      timeoutMs,
    );
    if (/^stream: OK$/.test(reply)) return { infected: false };
    const found = /^stream: (.+) FOUND$/.exec(reply);
    if (found?.[1]) return { infected: true, signature: found[1] };
    throw new Error(`clamd: unexpected reply "${reply.slice(0, 120)}"`);
  }

  async ping(): Promise<void> {
    const reply = await talk(this.host, this.port, (w) => w(Buffer.from('zPING\0')), 5000);
    if (reply !== 'PONG') throw new Error('clamd did not answer PONG');
  }
}
