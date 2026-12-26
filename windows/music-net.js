/* Worker thread: takes the music out of one piece at a time (music-job.js runs several of these side by side). */
const { parentPort, workerData } = require("worker_threads");
const ort = require("onnxruntime-node");
const { separatePiece } = require("./music-separator");

// one thread each: whole pieces side by side use the processor better than one piece spread over it
const session = ort.InferenceSession.create(workerData.model, { intraOpNumThreads: 1, enableCpuMemArena: false });
session.catch(() => {}); // each request below reports it

async function infer(feeds) {
    const tensors = {}, masks = {};
    for (const [k, v] of Object.entries(feeds)) tensors[k] = new ort.Tensor("float32", v.data, v.dims);
    const res = await (await session).run(tensors);
    for (const k of Object.keys(res)) masks[k] = res[k].data;
    return masks;
}

parentPort.on("message", async (piece) => {
    try {
        const out = await separatePiece(infer, piece);
        parentPort.postMessage({ out }, out.map((c) => c.buffer));
    } catch (e) { parentPort.postMessage({ error: String((e && e.message) || e) }); }
});
