import { connect, createServer, type Server, type Socket } from "node:net";

export type ProxyMode = "pass" | "down" | "drop-responses";

/**
 * A TCP proxy between the attendance service and the web server, used to cut the "internet"
 * without touching loopback traffic from the browser to the attendance service.
 * - pass: forward everything
 * - down: refuse new connections and reset open ones
 * - drop-responses: deliver requests to the server but discard its replies, so the client sees
 *   an ambiguous failure after the server has already acted
 */
export class NetProxy {
	private server: Server | null = null;
	private readonly sockets = new Set<Socket>();
	mode: ProxyMode = "pass";

	constructor(
		readonly listenPort: number,
		readonly targetPort: number,
	) {}

	async start() {
		this.server = createServer((client) => {
			if (this.mode === "down") {
				client.destroy();
				return;
			}
			const mode = this.mode;
			const upstream = connect(this.targetPort, "127.0.0.1");
			this.sockets.add(client);
			this.sockets.add(upstream);
			client.on("data", (chunk) => upstream.write(chunk));
			upstream.on("data", (chunk) => {
				if (mode === "drop-responses" || this.mode === "drop-responses") {
					setTimeout(() => client.destroy(), 50);
					return;
				}
				client.write(chunk);
			});
			const close = () => {
				client.destroy();
				upstream.destroy();
				this.sockets.delete(client);
				this.sockets.delete(upstream);
			};
			client.on("close", close);
			upstream.on("close", close);
			client.on("error", close);
			upstream.on("error", close);
		});
		await new Promise<void>((resolve) => this.server?.listen(this.listenPort, "127.0.0.1", resolve));
	}

	setMode(mode: ProxyMode) {
		this.mode = mode;
		if (mode === "down") for (const socket of this.sockets) socket.destroy();
	}

	async stop() {
		for (const socket of this.sockets) socket.destroy();
		await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
		this.server = null;
	}
}
