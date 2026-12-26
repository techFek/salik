/* Worker thread that runs the music-removal network, so the signal processing goes on beside it. */
const { parentPort, workerData } = require("worker_threads");
const ort = require("onnxruntime-node");

const session = ort.InferenceSession.create(workerData.model, { intraOpNumThreads: workerData.threads, enableCpuMemArena: false });
session.catch(() => {}); // each request below reports it

parentPort.on("message", async ({ id, feeds }) => {
    try {
        const s = await session, tensors = {};
        for (const [k, v] of Object.entries(feeds)) tensors[k] = new ort.Tensor("float32", v.data, v.dims);
        const res = await s.run(tensors), masks = {};
        for (const k of Object.keys(res)) masks[k] = Float32Array.from(res[k].data);
        parentPort.postMessage({ id, masks }, Object.values(masks).map((m) => m.buffer));
    } catch (e) { parentPort.postMessage({ id, error: String((e && e.message) || e) }); }
});
