
export interface Logger {
	warn(...args: any[]): any;
	error(...args: any[]): any;
}

/** The returned value (or thrown error) is sent to the client's callback. */
export type ServiceCallback = (...args: any[]) => any;

/** Methods added to the socket by the middleware. */
export interface ServiceSocket {
	registerService(eventName: string, callback: ServiceCallback): void;
	registerMultipleServices(mapping: { [eventName: string]: ServiceCallback }): void;
}

declare const _default: {
	/** Returns a socket.io middleware adding the ServiceSocket methods to the sockets. */
	enableRegisterService(log: Logger): (socket: any, next?: () => void) => void;
}

export default _default;
