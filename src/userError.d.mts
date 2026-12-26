
declare class UserError extends Error {
	details?: any;

	static isUserError(err: Error): boolean;
	constructor(message:string, details?:any, cause?:Error);
}

export default UserError;
