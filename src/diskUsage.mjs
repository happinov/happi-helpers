
import { statfs } from 'node:fs/promises'

// Asks the system directly: starting a process such as df blocks the server longer, and this is often called every second.
async function getDiskUsage(folder) {
	const { bsize: blockSize, blocks: totalBlocks, bavail: availableBlocks } = await statfs(folder)

	return {
		used: (totalBlocks - availableBlocks)*blockSize,
		available: availableBlocks*blockSize,
		total: totalBlocks*blockSize,
	}
}

export default getDiskUsage
