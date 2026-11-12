import dns2 from 'dns2';
import { HOST, PORTS } from './env.ts';

const { Packet } = dns2;

const KNOWN = 'example.com';
const TXT_RECORD = 'v=spf1 -all';

/**
 * Answers for example.com only; every other name is NXDOMAIN. The tooly server is pointed here through DNS_SERVERS,
 * so no lookup in the suite can leave the machine. Listens on UDP and on TCP (the TCP socket doubles as the
 * readiness probe for Playwright's webServer).
 */
const server = dns2.createServer({
  udp: true,
  tcp: true,
  handle: (request, send) => {
    const response = Packet.createResponseFromRequest(request);
    const question = request.questions[0];
    if (!question || question.name.toLowerCase() !== KNOWN) {
      response.header.rcode = Packet.RCODE.NXDOMAIN;
      void send(response);
      return;
    }
    const answer = (record: Parameters<typeof Packet.createResourceFromQuestion>[1]): void => {
      response.answers.push(
        Packet.createResourceFromQuestion(question, { class: Packet.CLASS.IN, ttl: 300, ...record }),
      );
    };
    switch (question.type) {
      case Packet.TYPE.A:
        answer({ type: Packet.TYPE.A, address: '93.184.216.34' });
        break;
      case Packet.TYPE.AAAA:
        answer({ type: Packet.TYPE.AAAA, address: '2606:2800:220:1:248:1893:25c8:1946' });
        break;
      case Packet.TYPE.MX:
        answer({ type: Packet.TYPE.MX, priority: 10, exchange: 'mail.example.com' });
        break;
      case Packet.TYPE.TXT:
        answer({ type: Packet.TYPE.TXT, data: TXT_RECORD });
        break;
      default:
        // NOERROR with no answers: the name exists but has no record of this type.
        break;
    }
    void send(response);
  },
});

server.on('requestError', (error: Error) => {
  console.error(`[dns-stub] ${new Date().toISOString()} request error: ${error.message}`);
});

await server.listen({ udp: { port: PORTS.dns, address: HOST }, tcp: { port: PORTS.dns, address: HOST } });
console.log(`[dns-stub] ${new Date().toISOString()} listening on ${HOST}:${String(PORTS.dns)}`);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void server.close().finally(() => process.exit(0));
  });
}
