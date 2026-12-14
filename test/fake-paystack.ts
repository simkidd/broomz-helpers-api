import { createServer, type Server } from 'node:http';
import { createHmac } from 'node:crypto';

export interface FakeTxn { reference: string; amount: number; email: string; status: string; id: number; reportedAmount?: number }

/** Minimal stand-in for the Paystack REST API so the whole payment path runs offline. */
export class FakePaystack {
  txns = new Map<string, FakeTxn>();
  refunds: { transaction: string; amount: number }[] = [];
  private seq = 1000;
  private server!: Server;
  readonly secret = 'sk_test_e2e_secret';

  async start(port = 4010) {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const send = (status: number, json: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };
        if (req.headers.authorization !== `Bearer ${this.secret}`) return send(401, { status: false, message: 'Invalid key' });
        const url = new URL(req.url!, 'http://x');
        if (req.method === 'POST' && url.pathname === '/transaction/initialize') {
          const b = JSON.parse(body);
          this.txns.set(b.reference, { reference: b.reference, amount: b.amount, email: b.email, status: 'abandoned', id: ++this.seq });
          return send(200, { status: true, message: 'ok', data: { authorization_url: `https://checkout.paystack.test/${b.reference}`, access_code: `ac_${b.reference}`, reference: b.reference } });
        }
        const m = url.pathname.match(/^\/transaction\/verify\/(.+)$/);
        if (req.method === 'GET' && m) {
          const t = this.txns.get(decodeURIComponent(m[1]));
          if (!t) return send(404, { status: false, message: 'Transaction reference not found' });
          return send(200, { status: true, message: 'Verification successful', data: { id: t.id, status: t.status, reference: t.reference, amount: t.reportedAmount ?? t.amount, currency: 'NGN', paid_at: new Date().toISOString(), channel: 'card', gateway_response: t.status === 'success' ? 'Successful' : 'Pending' } });
        }
        if (req.method === 'POST' && url.pathname === '/refund') {
          const b = JSON.parse(body);
          this.refunds.push({ transaction: b.transaction, amount: b.amount });
          return send(200, { status: true, message: 'Refund has been queued for processing', data: { id: 777, status: 'pending', transaction: { reference: b.transaction } } });
        }
        send(404, { status: false, message: 'not found' });
      });
    });
    await new Promise<void>((r) => this.server.listen(port, '127.0.0.1', r));
  }

  stop() { return new Promise<void>((r) => this.server.close(() => r())); }
  pay(reference: string, opts: Partial<FakeTxn> = {}) { Object.assign(this.txns.get(reference)!, { status: 'success' }, opts); }
  sign(raw: string) { return createHmac('sha512', this.secret).update(raw).digest('hex'); }
}
