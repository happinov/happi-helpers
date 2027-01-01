
/** In bytes. Space reserved for the system is counted as used. */
export interface DiskUsage {
	used:number,
	available:number,
	total:number,
}

/** Usage of the disk containing the folder. Fails if the folder doesn't exist. */
export default function getDiskUsage(folder:string):Promise<DiskUsage>
